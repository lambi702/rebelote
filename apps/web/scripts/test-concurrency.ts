/**
 * Tests AVEC base (handover §11) : flux à deux clés sous concurrence,
 * idempotence, droits, puis un tournoi complet Mêlée → tableaux → résultats.
 * v2 : tout est scopé par concours ; s'y ajoutent les comptes (Better Auth),
 * deux concours en parallèle sans fuite, les droits par rôle, la duplication,
 * la visibilité privée et l'inscription en ligne (routes API appelées en direct).
 *
 *   npm run test:db
 *
 * Tourne sur une base DÉDIÉE (<base>_test, recréée à chaque fois) : jamais
 * sur la base de dev ou de prod. TEST_DATABASE_URL pour la forcer.
 */
import { execSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'

if (!process.env.DATABASE_URL && existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL?.replace(/\/([^/?]+)(\?|$)/, '/$1_test$2')
if (!url || !/_test(\?|$)/.test(url)) {
  console.error('Base de test introuvable (TEST_DATABASE_URL doit finir par _test).')
  process.exit(1)
}

let passed = 0
function ok(cond: unknown, msg: string, detail?: unknown): asserts cond {
  if (!cond) {
    console.error(`✗ ${msg}`)
    if (detail !== undefined) console.error(detail)
    process.exit(1)
  }
  passed++
}

async function main() {
  console.log('▸ Base de test recréée')
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { env: { ...process.env, DATABASE_URL: url }, stdio: 'ignore' })
  process.env.DATABASE_URL = url

  const E = await import('../src/lib/engine')
  const { prisma } = await import('../src/lib/prisma')
  const { getLiveState, invalidateLive } = await import('../src/lib/live')
  type Actor = import('../src/lib/engine').Actor
  const H = await import('./test-helpers')

  // Un organisateur (compte) et son concours de test.
  const owner = await H.signUp('orga@test.local', 'orga-test', 'Orga Test')
  const main = await H.newConcours(owner, { name: 'Concours principal' })
  const TID = main.id

  const team = (id: string | null): Actor => ({ kind: 'team', teamId: id! })
  const staff: Actor = { kind: 'staff', name: 'Test' }
  const status = async (id: string) => (await prisma.match.findUniqueOrThrow({ where: { id } })).status

  async function freshRound(n: number, tid = TID) {
    await E.resetTournament(tid, 'all')
    for (let i = 0; i < n; i++) await E.createTeam(tid, { name: `Doublette ${i + 1}` })
    const rid = await E.generateSwissRound(tid)
    await E.publishSwissRound(tid, rid, 'test')
    return prisma.match.findMany({ where: { roundId: rid, isBye: false }, orderBy: { table: 'asc' } })
  }

  // ── 32 soumissions simultanées sur 16 tables ────────────────────────────────
  console.log('▸ 32 soumissions simultanées (16 identiques deux à deux, 16 contradictoires)')
  for (let rep = 0; rep < 5; rep++) {
    const ms = await freshRound(32)
    ok(ms.length === 16, '16 parties au tour 1')
    const calls = ms.flatMap((m, i) => {
      const agree = i % 2 === 0
      return [
        E.applyScore(TID, m.id, team(m.teamAId), { action: 'SUBMIT', us: 1100, them: 844, clientRequestId: `a-${rep}-${m.id}` }),
        E.applyScore(TID, m.id, team(m.teamBId), { action: 'SUBMIT', us: agree ? 844 : 1000, them: agree ? 1100 : 944, clientRequestId: `b-${rep}-${m.id}` }),
      ]
    })
    const results = await Promise.allSettled(calls)
    ok(results.every((r) => r.status === 'fulfilled'), 'aucune soumission perdue', results.filter((r) => r.status === 'rejected'))
    for (const [i, m] of ms.entries()) {
      const row = await prisma.match.findUniqueOrThrow({ where: { id: m.id } })
      if (i % 2 === 0) ok(row.status === 'VALIDATED' && row.scoreA === 1100 && row.scoreB === 844, `identiques → VALIDATED (table ${m.table})`, row)
      else ok(row.status === 'DISPUTED', `contradictoires → DISPUTED (table ${m.table})`, row)
    }
  }

  // ── Idempotence ────────────────────────────────────────────────────────────────
  console.log('▸ Idempotence (renvois du même clientRequestId)')
  {
    const [m] = await freshRound(4)
    const rid = 'retry-123'
    const res = await Promise.all(Array.from({ length: 6 }, () =>
      E.applyScore(TID, m.id, team(m.teamAId), { action: 'SUBMIT', us: 1000, them: 944, clientRequestId: rid })))
    ok(res.filter((r) => !r.duplicate).length === 1, 'une seule soumission effective', res)
    ok((await prisma.scoreSubmission.count({ where: { matchId: m.id } })) === 1, 'pas de doublon en base')
    ok((await status(m.id)) === 'SUBMITTED', 'SUBMITTED après renvois')
    const c1 = await E.applyScore(TID, m.id, team(m.teamBId), { action: 'CONFIRM', clientRequestId: 'conf-1' })
    const c2 = await E.applyScore(TID, m.id, team(m.teamBId), { action: 'CONFIRM', clientRequestId: 'conf-1' })
    ok(c1.status === 'VALIDATED' && c2.duplicate && c2.status === 'VALIDATED', 'confirmation renvoyée : pas d’erreur, déjà validée')
  }

  // ── Droits et règles ─────────────────────────────────────────────────────────────
  console.log('▸ Droits et règles')
  {
    const [m1, m2] = await freshRound(4)
    const err = await E.applyScore(TID, m1.id, team(m2.teamAId), { action: 'SUBMIT', us: 1, them: 2 }).catch((e) => e)
    ok(err instanceof E.EngineError && err.status === 403, 'une doublette ne peut pas encoder la partie d’une autre')
    await E.applyScore(TID, m1.id, team(m1.teamAId), { action: 'SUBMIT', us: 1100, them: 844 })
    const self = await E.applyScore(TID, m1.id, team(m1.teamAId), { action: 'CONFIRM' }).catch((e) => e)
    ok(self instanceof E.EngineError, 'pas d’auto-confirmation')
    const neg = await E.applyScore(TID, m2.id, team(m2.teamAId), { action: 'SUBMIT', us: -4, them: 2 }).catch((e) => e)
    ok(neg instanceof E.EngineError, 'score négatif refusé')
    await E.applyScore(TID, m1.id, team(m1.teamBId), { action: 'SUBMIT', us: 1100, them: 844 }) // inverse → litige
    ok((await status(m1.id)) === 'DISPUTED', 'litige')
    await E.applyScore(TID, m1.id, staff, { action: 'STAFF_SET', scoreA: 1100, scoreB: 844 })
    ok((await status(m1.id)) === 'VALIDATED', 'le staff tranche')
    const locked = await E.applyScore(TID, m1.id, team(m1.teamBId), { action: 'SUBMIT', us: 2000, them: 0 }).catch((e) => e)
    ok(locked instanceof E.EngineError, 'partie validée : verrouillée pour les doublettes')
    await E.applyScore(TID, m1.id, staff, { action: 'REOPEN' })
    ok((await status(m1.id)) === 'PENDING', 'le staff rouvre')
    ok((await prisma.scoreSubmission.count({ where: { matchId: m1.id, cancelledAt: null } })) === 0, 'rouvrir = soft delete des soumissions')
    ok((await prisma.scoreSubmission.count({ where: { matchId: m1.id } })) >= 4, 'historique conservé (audit)')
    const gen = await E.generateSwissRound(TID).catch((e) => e)
    ok(gen instanceof E.EngineError, 'verrou : pas de tour suivant tant que le tour n’est pas validé')
    await E.applyScore(TID, m1.id, staff, { action: 'FORFEIT', winner: 'B' })
    const f = await prisma.match.findUniqueOrThrow({ where: { id: m1.id } })
    ok(f.isForfeit && f.scoreB! > f.scoreA!, 'forfait : victoire à l’adversaire')
  }

  // ── Fin de tour : les dernières confirmations arrivent ensemble ───────────────────
  console.log('▸ Fin de tour simultanée : une seule annonce')
  for (let rep = 0; rep < 3; rep++) {
    const ms = await freshRound(16)
    for (const m of ms) await E.applyScore(TID, m.id, team(m.teamAId), { action: 'SUBMIT', us: 1100, them: 844 })
    await Promise.all(ms.map((m) => E.applyScore(TID, m.id, team(m.teamBId), { action: 'CONFIRM' })))
    const t = await E.getTournament(TID)
    const ann = await prisma.activity.findMany({ where: { tournamentId: t.id, kind: { in: ['LEADER', 'INFO'] } } })
    ok(ann.length === 1 && ann[0].kind === 'LEADER', `une seule annonce de fin de tour (essai ${rep + 1})`, ann.map((a) => a.title))
  }

  // ── Tournoi complet ──────────────────────────────────────────────────────────────
  for (const n of [6, 13, 24]) {
    console.log(`▸ Tournoi complet simulé : ${n} doublettes`)
    await E.resetTournament(TID, 'all')
    for (let i = 0; i < n; i++) await E.createTeam(TID, { name: `Équipe ${i + 1}` })
    const t = await E.getTournament(TID)
    await prisma.tournament.update({
      where: { id: t.id },
      data: { config: { ...(t.config as object), losersBracketSize: n === 13 ? 'ALL' : null } },
    })
    let rounds = 0
    for (;;) {
      const rid = await E.generateSwissRound(TID).catch((e) => e)
      if (rid instanceof Error) {
        ok(/compte \d+ tours/.test(rid.message), `fin de Mêlée attendue, pas « ${rid.message} »`)
        break
      }
      await E.publishSwissRound(TID, rid, 'test')
      await E.simulatePending(TID)
      rounds++
    }
    invalidateLive(TID)
    let live = await getLiveState(TID)
    ok(rounds === live.rules.swissRounds, `${rounds} tours joués = R conseillé (${live.rules.swissRounds})`)
    const rematches = await prisma.match.count({ where: { isRematch: true, round: { tournamentId: t.id } } })
    if (n >= 8) ok(rematches === 0, `aucune revanche avec ${n} doublettes`)
    await E.draftBrackets(TID, live.rules.mainSize, live.rules.losersSize)
    await E.publishBrackets(TID, 'test')
    for (let w = 0; w < 10; w++) {
      await E.simulatePending(TID)
      const ph = (await prisma.tournament.findUniqueOrThrow({ where: { id: t.id } })).phase
      if (ph === 'FINISHED') break
      await E.publishNextWave(TID, 'test')
    }
    invalidateLive(TID)
    live = await getLiveState(TID)
    ok(live.tournament.phase === 'FINISHED', 'tournoi terminé automatiquement après la dernière Belle')
    ok(live.brackets.every((b) => b.complete && b.championId), 'tableaux complets')
    ok(live.finalRanking.length === n && live.finalRanking.every((r, i) => r.place === i + 1), 'classement final 1..n')
    ok(live.finalRanking[0].teamId === live.brackets.find((b) => b.kind === 'MAIN')!.championId, '1er = vainqueur de la Belle')
    const losers = live.brackets.find((b) => b.kind === 'LOSERS')
    if (losers) ok(live.finalRanking[live.rules.mainSize].teamId === losers.championId, '1er de la Rebelote juste après le Tableau d’Atout')
    const paid = live.finalRanking.reduce((s, r) => s + (r.prize?.amount ?? 0), 0)
    ok(paid === live.prizes.pot, `cagnotte entièrement distribuée (${paid} € / ${live.prizes.pot} €)`)
    ok(live.activity.some((a) => a.kind === 'WINNER'), 'annonce du vainqueur')
    const r1 = (b: string) => live.matches.filter((m) => m.bracket === b && m.round === 1 && !m.isBye).sort((x, y) => (x.slot ?? 0) - (y.slot ?? 0))
    const tables = r1('MAIN').map((m) => m.table)
    ok(tables.every((x, i) => x === i + 1), 'Atout sur les tables basses, dans l’ordre de l’arbre', tables)
    ok(r1('LOSERS').every((m) => (m.table ?? 0) > tables.length), 'Rebelote sur les tables suivantes')
  }

  // ── Rouvrir une partie de tableau dont la suite a commencé ─────────────────────────
  console.log('▸ Rouvrir en tableau')
  {
    const t = await E.getTournament(TID)
    const final = await prisma.match.findFirstOrThrow({ where: { round: { tournamentId: t.id, bracket: 'MAIN' }, nextMatchId: null, isThirdPlace: false } })
    const semi = await prisma.match.findFirstOrThrow({ where: { nextMatchId: final.id, isBye: false } })
    const err = await E.applyScore(TID, semi.id, staff, { action: 'REOPEN' }).catch((e) => e)
    ok(err instanceof E.EngineError && err.status === 409, 'refusé tant que la partie suivante a un score')
    await E.applyScore(TID, final.id, staff, { action: 'REOPEN' })
    const third = await prisma.match.findFirst({ where: { round: { tournamentId: t.id, bracket: 'MAIN' }, isThirdPlace: true } })
    if (third) await E.applyScore(TID, third.id, staff, { action: 'REOPEN' })
    await E.applyScore(TID, semi.id, staff, { action: 'REOPEN' })
    const f2 = await prisma.match.findUniqueOrThrow({ where: { id: final.id } })
    ok(f2.teamAId === null || f2.teamBId === null, 'le vainqueur retiré de la Belle')
    ok((await prisma.tournament.findUniqueOrThrow({ where: { id: t.id } })).phase === 'BRACKETS', 'rouvrir après la fin : le tournoi reprend')

    // Re-valider la demie, puis finale et petite finale en même temps : une seule fin.
    const doneBefore = await prisma.activity.count({ where: { tournamentId: t.id, title: 'Tournoi terminé' } })
    await E.applyScore(TID, semi.id, staff, { action: 'STAFF_SET', scoreA: 1001, scoreB: 700 })
    await Promise.all([final.id, ...(third ? [third.id] : [])].map((id) => E.applyScore(TID, id, staff, { action: 'STAFF_SET', scoreA: 1001, scoreB: 650 })))
    ok((await prisma.tournament.findUniqueOrThrow({ where: { id: t.id } })).phase === 'FINISHED', 'terminé à nouveau')
    const doneAfter = await prisma.activity.count({ where: { tournamentId: t.id, title: 'Tournoi terminé' } })
    ok(doneAfter - doneBefore === 1, 'finale et petite finale simultanées : une seule annonce de fin', { doneBefore, doneAfter })
  }

  await H.multiTenantSuite({ ok, E, prisma, getLiveState, invalidateLive, owner })

  await prisma.$disconnect()
  console.log(`\n✓ ${passed} assertions OK (base)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
