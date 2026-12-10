/**
 * Test d'intégration du serveur de jeu (vrai process `tsx src/main.ts`, vraie base).
 *
 *   TEST_DATABASE_URL=postgresql://…/rebelote_test pnpm --filter @rebelote/game test:game
 *
 * A. 4 clients WS scriptés jouent une partie complète jusqu'à 1001 :
 *    - aucun client ne reçoit jamais les cartes d'un autre (vues disjointes, pas de `hands`/`stock`) ;
 *    - doublon d'action (même actionSeq) rejeté, rien n'est rejoué ;
 *    - un client se déconnecte 30 s puis revient : pas de bot, pas de désynchro ;
 *    - kill -9 du process en pleine donne, redémarrage : reprise identique par replay ;
 *    - à la fin, replay(GameEvent) == score final vu par les 4 clients.
 * B. 1 humain scripté + 3 bots jusqu'au bout.
 * C. Grâce courte : un joueur absent est remplacé par Ginette, puis reprend la main à son retour.
 */
import { spawn, execSync, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SignJWT } from 'jose'
import WebSocket from 'ws'
import { PrismaClient } from '@prisma/client'
import { DEFAULT_RULES, apply as engineApply, initialState, nextDeal, dealSeed, cardId, type Action, type PlayerView, type Seat, type State } from '@rebelote/engine'
import type { ServerMsg, TableInfo } from '@rebelote/shared'

const here = path.dirname(fileURLToPath(import.meta.url))
const gameDir = path.resolve(here, '..')
const webDir = path.resolve(here, '../../web')

const url = process.env.TEST_DATABASE_URL
if (!url || !/_test(\?|$)/.test(url)) {
  console.error('TEST_DATABASE_URL doit pointer sur une base dont le nom finit par _test.')
  process.exit(1)
}
const SECRET = 'test-ticket-secret'
const PORT = 3391

let passed = 0
function ok(cond: unknown, msg: string, detail?: unknown): asserts cond {
  if (!cond) {
    console.error(`✗ ${msg}`)
    if (detail !== undefined) console.error(detail)
    cleanup()
    process.exit(1)
  }
  passed++
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let proc: ChildProcess | null = null
function startServer(extraEnv: Record<string, string> = {}) {
  return new Promise<void>((resolve, reject) => {
    proc = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
      cwd: gameDir,
      env: {
        ...process.env,
        DATABASE_URL: url,
        GAME_PORT: String(PORT),
        GAME_HOST: '127.0.0.1',
        GAME_TICKET_SECRET: SECRET,
        GAME_BOT_MIN_MS: '0',
        GAME_BOT_MAX_MS: '5',
        GAME_TRICK_PAUSE_MS: '0',
        GAME_CONTINUE_MS: '3000',
        GAME_NUDGE_MS: '600000',
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    const onData = (d: Buffer) => {
      out += d.toString()
      if (out.includes('WebSocket prêt')) resolve()
    }
    proc.stdout!.on('data', onData)
    proc.stderr!.on('data', (d) => process.env.VERBOSE && process.stderr.write(d))
    proc.on('exit', (code) => code && code !== 0 && reject(new Error(`serveur arrêté (${code}) : ${out}`)))
    setTimeout(() => reject(new Error('serveur trop lent à démarrer')), 30_000)
  })
}
async function portFree() {
  const net = await import('node:net')
  for (let i = 0; i < 100; i++) {
    const busy = await new Promise<boolean>((res) => {
      const s = net.connect(PORT, '127.0.0.1')
      s.once('connect', () => (s.destroy(), res(true)))
      s.once('error', () => res(false))
    })
    if (!busy) return
    await sleep(100)
  }
}
async function killServer(signal: NodeJS.Signals = 'SIGKILL') {
  await killProc(signal)
  await portFree()
}
function killProc(signal: NodeJS.Signals) {
  return new Promise<void>((resolve) => {
    if (!proc) return resolve()
    proc.once('exit', () => resolve())
    proc.kill(signal)
    proc = null
  })
}
function cleanup() {
  proc?.kill('SIGKILL')
}

const ticket = (sub: string, name: string) =>
  new SignJWT({ name }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience('rebelote-game').setIssuer('rebelote-web').setExpirationTime('120s').sign(new TextEncoder().encode(SECRET))

/** Client scripté : joue une action légale au hasard dès que c'est son tour. */
class Client {
  ws: WebSocket | null = null
  seq = -1
  view: PlayerView | null = null
  table: TableInfo | null = null
  mySeat: Seat | null = null
  errors: string[] = []
  raw: string[] = []
  autoplay = true
  paused = false
  lastSent: string | null = null
  seenAway = false
  actedSeq = -1
  closedByServer: number[] = []
  stateCount = 0
  listeners: (() => void)[] = []
  constructor(public id: string, public name: string, public code: string) {}

  async connect() {
    this.table = null
    this.seq = -1
    const t = await ticket(this.id, this.name)
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?ticket=${t}`)
    this.ws = ws
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res())
      ws.once('error', rej)
    })
    ws.on('message', (d) => this.onMsg(String(d)))
    ws.on('close', (code) => code !== 1005 && code !== 1006 && this.closedByServer.push(code))
    ws.send(JSON.stringify({ t: 'join', code: this.code }))
    await this.until(() => this.table !== null && this.seq >= 0, 'état initial')
  }
  close() {
    this.ws?.close()
    this.ws = null
  }
  send(o: unknown) {
    const s = JSON.stringify(o)
    this.lastSent = s
    this.ws?.send(s)
  }
  onMsg(s: string) {
    this.raw.push(s)
    if (this.raw.length > 50) this.raw.shift()
    const m = JSON.parse(s) as ServerMsg
    if (m.t === 'state') {
      this.stateCount++
      this.seq = m.seq
      this.view = m.view
      this.table = m.table
      this.mySeat = m.mySeat
    } else if (m.t === 'event') {
      if (m.seq !== this.seq + 1) {
        this.send({ t: 'resync' })
        return
      }
      this.seq = m.seq
      this.view = m.view
      this.table = m.table
      if (m.event.by === 'away' && m.event.seat === this.mySeat) this.seenAway = true
    } else if (m.t === 'table') {
      this.table = m.table
      this.mySeat = m.mySeat
    } else if (m.t === 'error') {
      this.errors.push(m.code)
      if (m.code === 'STALE') this.actedSeq = -1
    }
    for (const l of this.listeners) l()
    this.maybePlay()
  }
  maybePlay() {
    if (!this.autoplay || this.paused || !this.view || !this.ws) return
    const v = this.view
    if (v.phase === 'DEAL_OVER' && this.table?.continue && !this.table.continue.ready.includes(this.mySeat!)) {
      this.send({ t: 'continue', dealNumber: v.dealNumber })
      return
    }
    if (v.turn !== this.mySeat || !v.legal.length) return
    if (this.actedSeq === this.seq) return // déjà envoyé pour ce seq : on attend la réponse
    this.actedSeq = this.seq
    const a = v.legal[Math.floor(Math.random() * v.legal.length)] as Action
    const seq = this.seq
    if (a.type === 'PLAY') this.send({ t: 'play', actionSeq: seq, card: a.card })
    else this.send({ t: 'bid', actionSeq: seq, bid: a.type === 'PASS' ? { type: 'PASS' } : { type: 'TAKE', suit: a.suit } })
  }
  until(cond: () => boolean, what: string, ms = 120_000) {
    return new Promise<void>((resolve, reject) => {
      if (cond()) return resolve()
      const t = setTimeout(() => {
        this.listeners = this.listeners.filter((l) => l !== check)
        reject(new Error(`timeout : ${what} (${this.name}, seq ${this.seq}, phase ${this.view?.phase}, tour ${this.view?.turn}, fermé ${this.closedByServer}, ws ${this.ws?.readyState})`))
      }, ms)
      const check = () => {
        if (cond()) {
          clearTimeout(t)
          this.listeners = this.listeners.filter((l) => l !== check)
          resolve()
        }
      }
      this.listeners.push(check)
    })
  }
}

const prisma = new PrismaClient({ datasources: { db: { url } } })

async function createGame(seats: ({ guest: string; name: string } | { bot: string })[], rules = DEFAULT_RULES) {
  const code = Array.from({ length: 6 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join('')
  const g = await prisma.game.create({
    data: {
      code,
      seed: randomBytes(32).toString('hex'),
      rules: rules as object,
      hostId: 'g:' + ('guest' in seats[0] ? seats[0].guest : 'nobody0'),
      dealer: 1,
      seats: {
        create: seats.map((s, seat) => ('bot' in s ? { seat, botLevel: s.bot } : { seat, guestId: s.guest, guestName: s.name })),
      },
    },
  })
  return g
}

/** Contrôle d'isolement : aucune fuite de main, vues disjointes et cohérentes. */
function checkIsolation(clients: Client[]) {
  for (const c of clients) {
    for (const s of c.raw) ok(!s.includes('"hands"') && !s.includes('"stock"'), `${c.name} ne reçoit ni hands ni stock`)
    if (c.view && c.mySeat !== null) ok(c.view.hand.length === c.view.handCounts[c.mySeat], `${c.name} : sa main = son nombre de cartes`)
  }
  const sameSeq = clients.every((c) => c.seq === clients[0].seq)
  if (!sameSeq) return
  const all = clients.flatMap((c) => (c.view?.hand ?? []).map(cardId))
  ok(new Set(all).size === all.length, 'les mains vues par les 4 clients sont disjointes')
}

async function replayFromDb(gameId: string): Promise<State> {
  const g = await prisma.game.findUniqueOrThrow({ where: { id: gameId }, include: { events: { orderBy: { seq: 'asc' } } } })
  const seed = new Uint8Array(Buffer.from(g.seed, 'hex'))
  let s = initialState(g.rules as never, seed, g.dealer as Seat)
  for (const e of g.events) {
    const a = e.action as { type: string; by?: string }
    if (a.type === 'NEXT_DEAL') s = nextDeal(s, dealSeed(seed, s.dealNumber + 1))
    else {
      const { by: _by, ...rest } = a
      s = engineApply(s, rest as Action)
    }
  }
  return s
}

async function main() {
  console.log('▸ Base de test recréée')
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { cwd: webDir, env: { ...process.env, DATABASE_URL: url }, stdio: 'ignore' })
  await startServer()
  const t0 = Date.now()

  // ── A. 4 humains jusqu'à 1001 ────────────────────────────────────────────
  console.log('▸ A. 4 clients scriptés, partie complète en 1001')
  const names = ['Romain', 'Nathan', 'Julie', 'Marc']
  const g = await createGame(names.map((n, i) => ({ guest: `guest${i}xyz`, name: n })))
  const clients = names.map((n, i) => new Client(`g:guest${i}xyz`, n, g.code))
  const spectator = new Client('g:spectat0r', 'Curieux', g.code)
  for (const c of clients) c.autoplay = false
  for (const c of clients) await c.connect()
  await spectator.connect()
  ok(clients.every((c, i) => c.mySeat === i), 'chacun retrouve son siège')
  ok(clients[0].table!.status === 'LOBBY', 'salle d’attente')
  clients[1].send({ t: 'start' })
  await clients[1].until(() => clients[1].errors.includes('NOT_HOST'), 'refus du lancement par un non-hôte')
  ok(true, 'seul l’hôte lance')
  clients[0].send({ t: 'start' })
  await Promise.all(clients.map((c) => c.until(() => c.view !== null && c.table?.status === 'PLAYING', 'début de partie')))
  ok(clients.every((c) => c.view!.hand.length === 5), '5 cartes chacun après la 1re distribution')
  await spectator.until(() => spectator.view !== null, 'vue spectateur')
  ok(spectator.view && spectator.view.hand.length === 0, 'le spectateur ne voit aucune main')
  ok(clients[0].table!.deal?.commitment && clients[0].table!.deal.seed === null, 'engagement publié, graine cachée')
  checkIsolation([...clients])

  // Doublon : le joueur dont c'est le tour envoie deux fois la même action.
  const turn = clients[0].view!.turn!
  const actor = clients[turn]
  const seqBefore = actor.seq
  actor.send({ t: 'bid', actionSeq: actor.seq, bid: { type: 'PASS' } })
  actor.ws!.send(actor.lastSent!)
  await actor.until(() => actor.errors.includes('STALE'), 'rejet du doublon')
  await sleep(200)
  ok(clients.every((c) => c.seq === seqBefore + 1), 'le doublon n’a produit qu’un seul événement')
  const evCount = await prisma.gameEvent.count({ where: { gameId: g.id } })
  ok(evCount === 1, 'un seul GameEvent en base après le doublon', evCount)
  // Action périmée : actionSeq ancien.
  const stale = clients[clients[0].view!.turn!]
  stale.send({ t: 'bid', actionSeq: 0, bid: { type: 'PASS' } })
  await stale.until(() => stale.errors.filter((e) => e === 'STALE').length >= (stale === actor ? 2 : 1), 'rejet de l’action périmée')
  ok(clients.every((c) => c.seq === seqBefore + 1), 'action périmée ignorée')
  // Joueur qui n'a pas la main.
  const notTurn = clients[(clients[0].view!.turn! + 1) % 4]
  notTurn.send({ t: 'bid', actionSeq: notTurn.seq, bid: { type: 'PASS' } })
  await notTurn.until(() => notTurn.errors.includes('NOT_YOUR_TURN'), 'refus hors tour')
  ok(true, 'action hors tour refusée')

  for (const c of clients) {
    c.autoplay = true
    c.maybePlay()
  }

  // Déconnexion 30 s pendant la 2e donne.
  await clients[0].until(() => clients[0].view!.dealNumber >= 2 && clients[0].view!.phase === 'PLAYING', 'donne 2', 300_000)
  const quitter = clients[2]
  quitter.close()
  const cut = Date.now()
  console.log('  … Julie coupe son réseau 30 s')
  await sleep(30_000)
  const others = clients.filter((c) => c !== quitter)
  ok(others.every((c) => c.table!.seats[2]?.kind === 'human' && !(c.table!.seats[2] as { away: boolean }).away), 'pendant la grâce, pas de bot à la place de Julie')
  ok(others.every((c) => c.table!.seats[2]?.kind === 'human' && (c.table!.seats[2] as { connected: boolean }).connected === false), 'les autres voient Julie déconnectée')
  await quitter.connect()
  console.log(`  … Julie revient après ${Math.round((Date.now() - cut) / 1000)} s`)
  await sleep(300)
  ok(!quitter.seenAway, 'aucune action jouée par un bot pour Julie')
  checkIsolation(clients)

  // Kill -9 en pleine donne, puis reprise.
  await clients[0].until(() => clients[0].view!.dealNumber >= 4 && clients[0].view!.phase === 'PLAYING' && (clients[0].view!.tricks?.length ?? 0) >= 3, 'milieu de la donne 4', 600_000)
  for (const c of clients) c.paused = true
  await sleep(300)
  const before = clients.map((c) => ({ seq: c.seq, hand: c.view!.hand.map(cardId).join(','), score: c.view!.score.join('-'), turn: c.view!.turn }))
  ok(before.every((b) => b.seq === before[0].seq), 'tout le monde au même seq avant le crash')
  console.log(`  … kill -9 du serveur au seq ${before[0].seq}`)
  await killServer('SIGKILL')
  for (const c of clients) c.close()
  await startServer()
  for (const c of clients) await c.connect()
  const after = clients.map((c) => ({ seq: c.seq, hand: c.view!.hand.map(cardId).join(','), score: c.view!.score.join('-'), turn: c.view!.turn }))
  ok(JSON.stringify(after) === JSON.stringify(before), 'reprise identique par replay (seq, mains, score, tour)', { before, after })
  for (const c of clients) {
    c.paused = false
    c.maybePlay()
  }

  await Promise.all(clients.map((c) => c.until(() => c.table?.status === 'FINISHED', 'fin de partie', 400_000)))
  const final = clients.map((c) => c.view!.score.join('-'))
  ok(final.every((f) => f === final[0]), 'les 4 clients voient le même score final', final)
  const [s0, s1] = clients[0].view!.score
  ok(Math.max(s0, s1) >= 1001, 'une équipe a atteint 1001', clients[0].view!.score)
  ok(clients.every((c) => c.seq === clients[0].seq), 'même seq final partout')
  const replayed = await replayFromDb(g.id)
  ok(replayed.phase === 'GAME_OVER' && replayed.score.join('-') === final[0], 'replay du journal = score final', replayed.score)
  const row = await prisma.game.findUniqueOrThrow({ where: { id: g.id } })
  ok(row.status === 'FINISHED' && row.winner === replayed.winner, 'partie marquée FINISHED avec le bon gagnant')
  checkIsolation(clients)
  ok(clients[0].table!.deal?.seed, 'graine de la dernière donne révélée')
  ok(clients.every((c) => c.errors.filter((e) => !['STALE', 'NOT_HOST', 'NOT_YOUR_TURN'].includes(e)).length === 0), 'aucune erreur inattendue', clients.map((c) => c.errors))
  console.log(`  ${replayed.history.length} donnes, score ${final[0]}, ${clients[0].seq} événements`)

  // Revanche
  clients[1].send({ t: 'rematch' })
  await Promise.all(clients.map((c) => c.until(() => Boolean(c.table?.rematchCode), 'code de revanche')))
  const rematch = await prisma.game.findUniqueOrThrow({ where: { code: clients[0].table!.rematchCode! }, include: { seats: true } })
  ok(rematch.seats.length === 4 && rematch.seats.every((s) => s.guestName === names[s.seat]), 'revanche : mêmes équipes, mêmes sièges')
  for (const c of [...clients, spectator]) c.close()

  // ── B. 1 humain + 3 bots ─────────────────────────────────────────────────
  console.log('▸ B. 1 humain scripté + 3 bots (Ginette, Dédé, Josiane), partie complète')
  const gb = await createGame([{ guest: 'solo0001', name: 'Romain' }, { bot: 'ginette' }, { bot: 'dede' }, { bot: 'josiane' }])
  const solo = new Client('g:solo0001', 'Romain', gb.code)
  await solo.connect()
  solo.send({ t: 'start' })
  await solo.until(() => solo.table?.status === 'FINISHED', 'fin de la partie contre les bots', 600_000)
  const rb = await replayFromDb(gb.id)
  ok(rb.phase === 'GAME_OVER' && rb.score.join('-') === solo.view!.score.join('-'), 'bots : replay = score final', rb.score)
  console.log(`  ${rb.history.length} donnes, score ${rb.score.join('-')}`)
  solo.close()
  await killServer('SIGTERM')

  // ── C. Grâce courte : Ginette remplace l'absent ──────────────────────────
  console.log('▸ C. Grâce de 1,5 s : un bot joue pour l’absent, puis il reprend la main')
  await startServer({ GAME_GRACE_MS: '1500' })
  const gc = await createGame([{ guest: 'awayp001', name: 'Romain' }, { bot: 'dede' }, { bot: 'josiane' }, { bot: 'ginette' }])
  const away = new Client('g:awayp001', 'Romain', gc.code)
  await away.connect()
  away.send({ t: 'start' })
  await away.until(() => away.table?.status === 'PLAYING', 'début')
  away.close()
  await sleep(4000)
  const evs = await prisma.gameEvent.findMany({ where: { gameId: gc.id } })
  ok(evs.some((e) => (e.action as { by?: string }).by === 'away'), 'un bot a joué pour le joueur absent')
  await away.connect()
  ok(away.table!.seats[0]?.kind === 'human' && !(away.table!.seats[0] as { away: boolean }).away, 'à son retour, il reprend son siège')
  const n0 = await prisma.gameEvent.count({ where: { gameId: gc.id } })
  await sleep(1500)
  const n1 = await prisma.gameEvent.count({ where: { gameId: gc.id, NOT: { action: { path: ['by'], equals: 'away' } } } })
  const awayAfter = (await prisma.gameEvent.findMany({ where: { gameId: gc.id, seq: { gt: n0 } } })).filter((e) => (e.action as { by?: string }).by === 'away')
  ok(awayAfter.length === 0, 'plus aucun coup joué à sa place après son retour', { n0, n1 })
  away.close()
  await killServer('SIGTERM')

  console.log(`\n✓ ${passed} assertions, ${Math.round((Date.now() - t0) / 1000)} s`)
  await prisma.$disconnect()
}

main().catch((e) => {
  console.error(e)
  cleanup()
  process.exit(1)
})
