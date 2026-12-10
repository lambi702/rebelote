/**
 * Test de charge HTTP, contre un serveur qui tourne (dev ou prod de test) :
 * 80 téléphones en SSE + les scores d'un tour entier encodés en même temps
 * (toutes les doublettes A en même temps, puis toutes les B confirment).
 *
 *   SEED_TEAMS=32 pnpm --filter @rebelote/web seed   # concours « demo », JAMAIS en prod
 *   pnpm --filter @rebelote/web exec next dev -H 127.0.0.1 -p 3123 &
 *   BASE_URL=http://127.0.0.1:3123 pnpm test:load
 *
 * Variables : BASE_URL, SLUG (demo), SSE_CLIENTS (80), ADMIN_EMAIL / ADMIN_PASSWORD
 * (compte de démo du seed par défaut). Le script publie le tour 1 si besoin.
 */
import { randomUUID } from 'node:crypto'

const BASE = (process.env.BASE_URL ?? 'http://localhost:3123').replace(/\/$/, '')
const SLUG = process.env.SLUG ?? 'demo'
const API = `/api/concours/${SLUG}`
const SSE_CLIENTS = Number(process.env.SSE_CLIENTS ?? 80)
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'orga@rebelote.local'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'rebelote-demo'

type Json = Record<string, any>
let failures = 0
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? '✓' : '✗'} ${label}`)
  if (!ok) failures++
}
const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))])
}

async function call(path: string, method = 'GET', body?: unknown, cookie?: string) {
  const t0 = performance.now()
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const ms = performance.now() - t0
  const data = (await res.json().catch(() => ({}))) as Json
  const setCookie = res.headers.getSetCookie?.() ?? []
  return { status: res.status, data, ms, cookie: setCookie.map((c) => c.split(';')[0]).join('; ') }
}

/** Client SSE minimal : compte les messages `data:` reçus. */
function openSse(i: number, stats: { messages: number[]; errors: number }) {
  const ctrl = new AbortController()
  stats.messages[i] = 0
  const done = (async () => {
    try {
      const res = await fetch(`${BASE}${API}/live/stream`, { signal: ctrl.signal, headers: { Accept: 'text/event-stream' } })
      if (!res.ok || !res.body) { stats.errors++; return }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let k
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, k)
          buf = buf.slice(k + 2)
          if (chunk.startsWith('data:')) stats.messages[i]++
        }
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') stats.errors++
    }
  })()
  return { close: () => ctrl.abort(), done }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function main() {
  console.log(`Cible : ${BASE} · ${SSE_CLIENTS} clients SSE`)
  const login = await call('/api/auth/sign-in/email', 'POST', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
  if (login.status !== 200) throw new Error(`Connexion organisateur impossible (${login.status}) : lancez le seed ou passez ADMIN_EMAIL/ADMIN_PASSWORD.`)
  const admin = login.cookie

  // Un tour publié avec des parties à jouer.
  let live = (await call(`${API}/live`)).data
  const pendingSwiss = () => (live.matches as Json[]).filter((m) => m.playable && !m.isBye && m.status === 'PENDING')
  if (!pendingSwiss().length) {
    const gen = await call(`${API}/actions`, 'POST', { action: 'generate' }, admin)
    if (gen.status !== 200) throw new Error(`Génération impossible : ${gen.data.error}`)
    const pub = await call(`${API}/rounds/${gen.data.roundId}`, 'POST', { action: 'publish' }, admin)
    if (pub.status !== 200) throw new Error(`Publication impossible : ${pub.data.error}`)
    await sleep(1600)
    live = (await call(`${API}/live`)).data
  }
  const matches = pendingSwiss()
  const teams = (await call(`${API}/teams`, 'GET', undefined, admin)).data as unknown as Json[]
  const pinOf = new Map(teams.map((t) => [t.id, t.pin]))
  console.log(`${matches.length} parties à encoder (${matches.length * 2} envois)`)

  // 80 téléphones branchés sur le live.
  const stats = { messages: [] as number[], errors: 0 }
  const clients = Array.from({ length: SSE_CLIENTS }, (_, i) => openSse(i, stats))
  await sleep(2500)
  check(stats.errors === 0, `${SSE_CLIENTS} connexions SSE ouvertes sans erreur`)
  check(stats.messages.every((n) => n >= 1), 'chaque client a reçu l’état initial')
  const before = [...stats.messages]

  // Chaque doublette déverrouille sa page (PIN) — en parallèle.
  const sessions = new Map<string, string>()
  await Promise.all(matches.flatMap((m) => [m.teamAId, m.teamBId]).map(async (id: string) => {
    const r = await call(`${API}/team/unlock`, 'POST', { pin: pinOf.get(id) })
    if (r.status === 200) sessions.set(id, r.cookie)
  }))
  check(sessions.size === matches.length * 2, `${sessions.size} doublettes déverrouillées par PIN`)

  // Toutes les A encodent en même temps, pendant que le public lit /api/live.
  const readers = Array.from({ length: 40 }, () => call(`${API}/live`))
  const t0 = performance.now()
  const submits = await Promise.all(matches.map((m, i) => {
    const us = 900 + (i % 7) * 20
    return call(`${API}/matches/${m.id}/score`, 'POST', { action: 'SUBMIT', us, them: 1900 - us, clientRequestId: randomUUID() }, sessions.get(m.teamAId))
  }))
  const submitWall = performance.now() - t0
  const reads = await Promise.all(readers)
  check(submits.every((r) => r.status === 200 && r.data.status === 'SUBMITTED'), `${submits.length} propositions simultanées acceptées (${Math.round(submitWall)} ms au total)`)

  // Toutes les B confirment en même temps — et la moitié renvoie sa requête (coupure réseau simulée).
  const confirmIds = matches.map(() => randomUUID())
  const t1 = performance.now()
  const confirms = await Promise.all(matches.flatMap((m, i) => {
    const once = call(`${API}/matches/${m.id}/score`, 'POST', { action: 'CONFIRM', clientRequestId: confirmIds[i] }, sessions.get(m.teamBId))
    return i % 2 ? [once, call(`${API}/matches/${m.id}/score`, 'POST', { action: 'CONFIRM', clientRequestId: confirmIds[i] }, sessions.get(m.teamBId))] : [once]
  }))
  const confirmWall = performance.now() - t1
  check(confirms.every((r) => r.status === 200 && r.data.status === 'VALIDATED'), `${confirms.length} confirmations (dont ${confirms.length - matches.length} en double) sans erreur (${Math.round(confirmWall)} ms)`)
  check(confirms.filter((r) => r.data.duplicate).length === confirms.length - matches.length, 'les renvois sont reconnus comme doublons, rien n’est compté deux fois')

  await sleep(4500)
  const after = (await call(`${API}/live`)).data
  const validated = (after.matches as Json[]).filter((m) => matches.some((x) => x.id === m.id) && m.status === 'VALIDATED').length
  check(validated === matches.length, `les ${matches.length} parties sont validées dans le live`)
  check(stats.messages.every((n, i) => n > before[i]), 'chaque client SSE a reçu la mise à jour')
  check(stats.errors === 0, 'aucune connexion SSE perdue')

  const writeMs = [...submits, ...confirms].map((r) => r.ms)
  const readMs = reads.map((r) => r.ms)
  console.log(`\nEncodage : médiane ${pct(writeMs, 50)} ms · p95 ${pct(writeMs, 95)} ms · max ${pct(writeMs, 100)} ms`)
  console.log(`/api/live sous charge : médiane ${pct(readMs, 50)} ms · p95 ${pct(readMs, 95)} ms`)
  console.log(`Messages SSE reçus par client : ${Math.min(...stats.messages)}–${Math.max(...stats.messages)}`)

  clients.forEach((c) => c.close())
  await Promise.all(clients.map((c) => c.done))
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert.')
  process.exit(failures ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
