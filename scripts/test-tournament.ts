/**
 * Tests des fonctions pures du tournoi (handover §11). Sans base de données.
 *   npm test
 * Sort en code 1 au premier échec d'assertion (avec le détail).
 */
import { computeStandings, pairKey, type RankMatch, type RankTeam } from '../src/lib/tournament/ranking'
import { pairRound, seededRandom, shuffle, chooseBye } from '../src/lib/tournament/pairing'
import { buildBracket, seedPositions, nextPow2, winnerLoser, bracketPlacements, THIRD_PLACE_KEY, type BracketMatchSpec } from '../src/lib/tournament/bracket'
import { computePrizes } from '../src/lib/tournament/prizes'
import { checkScore, forfeitScore } from '../src/lib/tournament/validate-score'
import { applyFlow, toAB, fromAB, type FlowState } from '../src/lib/tournament/score-flow'
import { DEFAULT_PRIZE_GRID, parseConfig, suggestedMainBracketSize, suggestedSwissRounds, effectiveLosersBracketSize, type Tiebreaker } from '../src/lib/tournament/config'

let passed = 0
function ok(cond: unknown, msg: string, detail?: unknown): asserts cond {
  if (!cond) {
    console.error(`✗ ${msg}`)
    if (detail !== undefined) console.error(JSON.stringify(detail, null, 2).slice(0, 4000))
    process.exit(1)
  }
  passed++
}
function eq<T>(actual: T, expected: T, msg: string) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), `${msg} — attendu ${JSON.stringify(expected)}, obtenu ${JSON.stringify(actual)}`)
}
function section(name: string) {
  console.log(`\n▸ ${name}`)
}

const TB: Tiebreaker[] = ['WINS', 'DIFF', 'POINTS_FOR', 'BUCHHOLZ']

// ─────────────────────────────────────────────────────────────────────────────
section('Config')
{
  const cfg = parseConfig({})
  eq(cfg.window, 3, 'W par défaut')
  eq(cfg.prizeGrid.reduce((s, l) => s + (l.pct ?? 0), 0), 100, 'grille par défaut = 100 %')
  eq(parseConfig({ window: 'n’importe quoi', matchMode: 'X' }).window, 3, 'valeur invalide → défaut')
  eq([16, 24, 40, 6, 64].map(suggestedSwissRounds), [5, 6, 7, 4, 7], 'R conseillé')
  eq([16, 24, 40, 6, 7, 3].map(suggestedMainBracketSize), [8, 8, 16, 2, 2, 0], 'Q conseillé')
  eq(effectiveLosersBracketSize(parseConfig({ losersBracketSize: 'ALL' }), 20), 12, 'Rebelote ALL = toutes les autres')
  eq(effectiveLosersBracketSize(parseConfig({}), 12), 4, 'Rebelote plafonnée par le nombre restant')
  eq(parseConfig({ tiebreakers: ['DIFF', 'DIFF', 'WINS'] }).tiebreakers, ['DIFF', 'WINS'], 'départages dédoublonnés')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Classement')
{
  const teams: RankTeam[] = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, seedOrder: i + 1 }))
  // Tour 1 : a bat b 900-700, c et d font nul 800-800 ; tour 2 : a bat c 1000-500, d bat b 820-780
  const ms: RankMatch[] = [
    { round: 1, teamAId: 'a', teamBId: 'b', scoreA: 900, scoreB: 700 },
    { round: 1, teamAId: 'c', teamBId: 'd', scoreA: 800, scoreB: 800 },
    { round: 2, teamAId: 'a', teamBId: 'c', scoreA: 1000, scoreB: 500 },
    { round: 2, teamAId: 'd', teamBId: 'b', scoreA: 820, scoreB: 780 },
  ]
  const s = computeStandings(teams, ms, { tiebreakers: TB })
  eq(s.map((x) => x.teamId), ['a', 'd', 'c', 'b'], 'ordre victoires puis diff')
  const d = s.find((x) => x.teamId === 'd')!
  eq([d.wins, d.draws, d.losses, d.diff], [1.5, 1, 0, 40], 'nul = 0,5 victoire')
  eq(s.find((x) => x.teamId === 'a')!.buchholz, 0.5, 'Buchholz = victoires des adversaires (b 0 + c 0,5)')
  const capped = computeStandings(teams, ms, { tiebreakers: TB, marginCap: 300 })
  eq(capped.find((x) => x.teamId === 'a')!.diff, 200 + 300, 'marginCap plafonne l’écart par partie')
  eq(capped.find((x) => x.teamId === 'a')!.pointsFor, 1900, 'marginCap ne touche pas aux points bruts')

  // Départages dans chaque ordre configuré : 3 équipes à 1 victoire, profils opposés.
  const t3: RankTeam[] = ['x', 'y', 'z', 'o1', 'o2', 'o3', 'o4'].map((id, i) => ({ id, seedOrder: i + 1 }))
  const m3: RankMatch[] = [
    { round: 1, teamAId: 'x', teamBId: 'o1', scoreA: 2000, scoreB: 100 }, // x : grosse diff, adversaire faible
    { round: 1, teamAId: 'y', teamBId: 'o2', scoreA: 2600, scoreB: 2500 }, // y : beaucoup de points marqués
    { round: 1, teamAId: 'z', teamBId: 'o3', scoreA: 1000, scoreB: 990 }, // z : adversaire fort
    { round: 2, teamAId: 'o3', teamBId: 'o4', scoreA: 900, scoreB: 100 },
  ]
  const order = (tb: Tiebreaker[]) => computeStandings(t3, m3, { tiebreakers: tb }).filter((r) => ['x', 'y', 'z'].includes(r.teamId)).map((r) => r.teamId)
  eq(order(['WINS', 'DIFF']), ['x', 'y', 'z'], 'départage diff')
  eq(order(['WINS', 'POINTS_FOR']), ['y', 'x', 'z'], 'départage points marqués')
  eq(order(['WINS', 'BUCHHOLZ', 'DIFF']), ['z', 'x', 'y'], 'départage Buchholz')
  eq(order(['WINS']), ['x', 'y', 'z'], 'égalité parfaite → seedOrder')
  const again = computeStandings(t3, m3, { tiebreakers: ['WINS'] }).map((r) => r.teamId)
  eq(again, computeStandings(t3, [...m3].reverse(), { tiebreakers: ['WINS'] }).map((r) => r.teamId), 'déterministe (ordre des parties indifférent)')

  // Exempt
  const tb: RankTeam[] = ['a', 'b', 'c'].map((id, i) => ({ id, seedOrder: i + 1 }))
  const mb: RankMatch[] = [
    { round: 1, teamAId: 'a', teamBId: 'b', scoreA: 1100, scoreB: 900 },
    { round: 1, teamAId: 'c', teamBId: null, scoreA: null, scoreB: null, isBye: true },
  ]
  const zero = computeStandings(tb, mb, { tiebreakers: TB, byeScoring: 'WIN_ZERO_DIFF' }).find((r) => r.teamId === 'c')!
  eq([zero.wins, zero.pointsFor, zero.pointsAgainst, zero.byes], [1, 0, 0, 1], 'exempt WIN_ZERO_DIFF')
  const avg = computeStandings(tb, mb, { tiebreakers: TB, byeScoring: 'WIN_AVG' }).find((r) => r.teamId === 'c')!
  eq([avg.wins, avg.pointsFor, avg.pointsAgainst], [1, 1100, 900], 'exempt WIN_AVG = moyenne du tour')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Appariement — cas simples')
{
  const ids = Array.from({ length: 8 }, (_, i) => `t${i + 1}`)
  const r = pairRound({ order: ids, played: new Set(), window: 3 })
  eq(r.pairs.map((p) => `${p.a}-${p.b}`), ['t1-t2', 't3-t4', 't5-t6', 't7-t8'], 'sans historique : voisins directs')
  const played = new Set([pairKey('t1', 't2'), pairKey('t3', 't4'), pairKey('t5', 't6'), pairKey('t7', 't8')])
  const r2 = pairRound({ order: ids, played, window: 3 })
  eq(r2.pairs.map((p) => `${p.a}-${p.b}`), ['t1-t3', 't2-t4', 't5-t7', 't6-t8'], 'évite les revanches au plus près')
  eq(chooseBye(['a', 'b', 'c'], new Map([['c', 1]])), 'b', 'exempt : plus basse sans exempt')
  eq(chooseBye(['a', 'b', 'c'], new Map([['a', 1], ['b', 1], ['c', 1]])), 'c', 'tout le monde exempté → la plus basse')
  // Backtracking : sans lui, les 2 dernières se retrouveraient face à face alors qu'elles ont déjà joué.
  const bt = pairRound({ order: ['a', 'b', 'c', 'd'], played: new Set([pairKey('a', 'b'), pairKey('c', 'd')]), window: 1 })
  eq(bt.rematches, 0, 'backtracking + élargissement de W évitent la revanche')
  ok(bt.windowUsed >= 2, 'fenêtre élargie quand W=1 ne suffit pas')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Appariement — simulation (1 000 tournois, N de 4 à 64)')

/** Nombre minimal de revanches pour apparier `pool` (force brute). */
function bruteMinRematches(pool: string[], played: Set<string>): number {
  if (pool.length === 0) return 0
  const [t, ...rest] = pool
  let best = Infinity
  for (const u of rest) {
    const sub = bruteMinRematches(rest.filter((x) => x !== u), played)
    best = Math.min(best, sub + (played.has(pairKey(t, u)) ? 1 : 0))
    if (best === 0) break
  }
  return best
}

{
  const rnd = seededRandom(20261209)
  let pairsTotal = 0
  let pairsInWindow = 0
  let widened = 0
  let roundsTotal = 0
  let rematchRounds = 0
  let maxMs = 0
  let bruteChecks = 0
  const TRIALS = 1000

  for (let trial = 0; trial < TRIALS; trial++) {
    const n = 4 + (trial % 61)
    const R = Math.min(1 + (trial % 7), n - 1)
    const W = trial % 5 === 0 ? 2 : 3
    const strength = new Map<string, number>()
    let teams: RankTeam[] = shuffle(Array.from({ length: n }, (_, i) => `T${i}`), rnd).map((id, i) => ({ id, seedOrder: i + 1 }))
    for (const t of teams) strength.set(t.id, rnd())
    const matches: RankMatch[] = []
    const played = new Set<string>()
    const byeCounts = new Map<string, number>()

    for (let round = 1; round <= R; round++) {
      // Un abandon de temps en temps (handover §5.7).
      if (round > 1 && trial % 11 === 0 && rnd() < 0.3 && teams.filter((t) => !t.withdrawn).length > 4) {
        const active = teams.filter((t) => !t.withdrawn)
        const quit = active[Math.floor(rnd() * active.length)].id
        teams = teams.map((t) => (t.id === quit ? { ...t, withdrawn: true } : t))
      }
      const standings = computeStandings(teams, matches, { tiebreakers: TB })
      const order = standings.filter((s) => !s.withdrawn).map((s) => s.teamId)
      const input = { order, played, byeCounts, window: W }
      const t0 = performance.now()
      const res = pairRound(input)
      maxMs = Math.max(maxMs, performance.now() - t0)
      roundsTotal++

      // Chaque doublette active joue exactement une fois (ou est exempte).
      const seen = [...res.pairs.flatMap((p) => [p.a, p.b]), ...(res.bye ? [res.bye] : [])]
      ok(seen.length === order.length && new Set(seen).size === order.length && order.every((id) => seen.includes(id)),
        `N=${n} tour ${round} : chaque doublette une fois`, { order, res })
      ok((res.bye !== null) === (order.length % 2 === 1), 'exempt ssi nombre impair')

      // Exempt jamais deux fois à la même tant qu'une autre ne l'a pas été.
      if (res.bye) {
        const min = Math.min(...order.map((id) => byeCounts.get(id) ?? 0))
        ok((byeCounts.get(res.bye) ?? 0) === min, `N=${n} : exempt donné à une doublette déjà exemptée plus que les autres`)
      }

      // Revanches : seulement si aucune solution sans revanche (force brute N ≤ 10), et en nombre minimal.
      if (res.rematches > 0) rematchRounds++
      if (order.length <= 10) {
        const pool = order.filter((id) => id !== res.bye)
        const min = bruteMinRematches(pool, played)
        bruteChecks++
        ok(res.rematches === min, `N=${order.length} tour ${round} : ${res.rematches} revanche(s) alors que le minimum est ${min}`, { order, played: [...played], res })
      }

      // Déterminisme
      eq(JSON.stringify(pairRound(input)), JSON.stringify(res), 'même entrée → même sortie')

      if (round >= 2) {
        for (const p of res.pairs) {
          pairsTotal++
          if (p.rankGap <= W) pairsInWindow++
        }
        if (res.windowUsed > W) widened++
      }

      // Scores plausibles (12 donnes), le plus fort gagne plus souvent.
      for (const p of res.pairs) {
        const total = 162 * 12 + Math.floor(rnd() * 200)
        const share = 0.5 + (strength.get(p.a)! - strength.get(p.b)!) * 0.25 + (rnd() - 0.5) * 0.3
        const a = Math.round(total * Math.min(0.9, Math.max(0.1, share)))
        matches.push({ round, teamAId: p.a, teamBId: p.b, scoreA: a, scoreB: total - a })
        played.add(pairKey(p.a, p.b))
      }
      if (res.bye) {
        matches.push({ round, teamAId: res.bye, teamBId: null, scoreA: null, scoreB: null, isBye: true })
        byeCounts.set(res.bye, (byeCounts.get(res.bye) ?? 0) + 1)
      }
    }
  }
  const pct = (100 * pairsInWindow) / Math.max(1, pairsTotal)
  console.log(`  ${roundsTotal} tours appariés · ${bruteChecks} vérifiés par force brute · pire temps ${maxMs.toFixed(1)} ms`)
  console.log(`  écart ≤ W : ${pct.toFixed(1)} % des paires (tours 2+) · fenêtre élargie dans ${((100 * widened) / roundsTotal).toFixed(1)} % des tours · tours avec revanche : ${rematchRounds}`)
  ok(pct >= 95, `écart ≤ W dans au moins 95 % des paires (obtenu ${pct.toFixed(1)} %)`)
  ok(maxMs < 2000, `appariement en moins de 2 s (pire ${maxMs.toFixed(0)} ms)`)
}

{
  // Le cas connu sans solution : N = 6 au tour 4 → revanche minimale, signalée.
  const order = ['a', 'b', 'c', 'd', 'e', 'f']
  const played = new Set([
    ['a', 'b'], ['c', 'd'], ['e', 'f'],
    ['a', 'c'], ['b', 'e'], ['d', 'f'],
    ['a', 'd'], ['b', 'f'], ['c', 'e'],
  ].map(([x, y]) => pairKey(x, y)))
  const res = pairRound({ order, played, window: 3 })
  eq(res.rematches, bruteMinRematches(order, played), 'N=6 tour 4 : revanches minimales')
  ok(res.pairs.filter((p) => p.isRematch).length === res.rematches, 'revanches marquées isRematch')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Tableaux')
{
  eq(seedPositions(8), [1, 8, 4, 5, 2, 7, 3, 6], 'têtes de série 8 : 1-8, 4-5, 2-7, 3-6')
  eq(seedPositions(4), [1, 4, 2, 3], 'têtes de série 4')
  const rnd = seededRandom(42)

  for (let n = 2; n <= 64; n++) {
    for (const thirdPlace of [true, false]) {
      const ids = Array.from({ length: n }, (_, i) => `s${i + 1}`)
      const ms = buildBracket(ids, { thirdPlace })
      const size = nextPow2(n)
      const r1 = ms.filter((m) => m.round === 1 && !m.isThirdPlace)
      const placed = r1.flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean)
      ok(placed.length === n && new Set(placed).size === n, `n=${n} : toutes les têtes de série placées une fois`)
      const byes = r1.filter((m) => m.isBye)
      eq(byes.length, size - n, `n=${n} : P − n exempts`)
      const byeSeeds = byes.map((m) => m.seedA ?? m.seedB).sort((a, b) => a! - b!)
      eq(byeSeeds, Array.from({ length: size - n }, (_, i) => i + 1), `n=${n} : exempts aux meilleures`)
      ok(r1.every((m) => m.teamAId || m.teamBId), `n=${n} : jamais de partie vide`)
      if (n >= 2) {
        const half = (id: string) => Math.floor(r1.findIndex((m) => m.teamAId === id || m.teamBId === id) / (r1.length / 2))
        if (n > 2) ok(half('s1') !== half('s2'), `n=${n} : 1 et 2 dans des moitiés opposées (croisement en finale seulement)`)
      }
      if (thirdPlace && size >= 4 && n !== 3) ok(ms.some((m) => m.key === THIRD_PLACE_KEY), `n=${n} : petite finale créée`)

      // Simulation complète avec propagation, résultats aléatoires.
      const byKey = new Map(ms.map((m) => [m.key, { ...m, scoreA: null as number | null, scoreB: null as number | null, validated: m.isBye }]))
      const place = (key: string | null, slot: 'A' | 'B' | null, team: string) => {
        if (!key || !slot) return
        const target = byKey.get(key)!
        if (slot === 'A') { ok(!target.teamAId || target.teamAId === team, 'slot A libre'); target.teamAId = team }
        else { ok(!target.teamBId || target.teamBId === team, 'slot B libre'); target.teamBId = team }
      }
      const depth = Math.log2(size)
      let met12 = -1
      for (let round = 1; round <= depth; round++) {
        for (const m of [...byKey.values()].filter((x) => x.round === round && !x.isThirdPlace && !x.isBye)) {
          ok(m.teamAId && m.teamBId, `n=${n} tour ${round} : les deux participants connus`, m)
          if ([m.teamAId, m.teamBId].includes('s1') && [m.teamAId, m.teamBId].includes('s2')) met12 = round
          const a = 500 + Math.floor(rnd() * 600)
          let b = 500 + Math.floor(rnd() * 600)
          if (b === a) b++
          m.scoreA = a; m.scoreB = b; m.validated = true
          const res = winnerLoser(m)!
          place(m.nextKey, m.nextSlot, res.winner)
          if (res.loser) place(m.loserNextKey, m.loserNextSlot, res.loser)
        }
      }
      ok(met12 === -1 || met12 === depth || n === 2, `n=${n} : 1 et 2 se croisent avant la finale (tour ${met12})`)
      const third = byKey.get(THIRD_PLACE_KEY)
      if (third) {
        ok(third.teamAId && third.teamBId, `n=${n} : petite finale remplie par les perdants des demies`)
        third.scoreA = 700; third.scoreB = 600; third.validated = true
      }
      const swissRank = new Map(ids.map((id, i) => [id, i + 1]))
      const { placements, complete } = bracketPlacements([...byKey.values()], swissRank)
      ok(complete, `n=${n} : tableau terminé`)
      eq(placements.map((p) => p.place), Array.from({ length: n }, (_, i) => i + 1), `n=${n} : places 1..n`)
      const final = [...byKey.values()].find((m) => m.round === depth && !m.isThirdPlace)!
      eq(placements[0].teamId, winnerLoser(final)!.winner, `n=${n} : 1er = vainqueur de la Belle`)
      if (third) eq(placements[2].teamId, third.teamAId, `n=${n} : 3e = vainqueur petite finale`)
    }
  }
  // Ex-aequo de tour : 8 équipes, quarts perdus → « 5–8 », départagés par la Mêlée.
  const ids = Array.from({ length: 8 }, (_, i) => `s${i + 1}`)
  const state = buildBracket(ids, { thirdPlace: false }).map((m) => ({ ...m, scoreA: null as number | null, scoreB: null as number | null, validated: false }))
  for (const m of state.filter((x) => x.round === 1)) { m.scoreA = 900; m.scoreB = 100; m.validated = true }
  const { placements, complete } = bracketPlacements(state, new Map(ids.map((id, i) => [id, i + 1])))
  ok(!complete, 'tableau en cours = provisoire')
  eq(placements.slice(4).map((p) => p.placeLabel), ['5–8', '5–8', '5–8', '5–8'], 'perdants des quarts ex-aequo 5–8')
  eq(placements.slice(4).map((p) => p.teamId), ['s5', 's6', 's7', 's8'], 'ex-aequo départagés par la Mêlée')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Cagnotte')
{
  const p = computePrizes({ teamCount: 16, entryFeePerTeam: 10, redistributionPct: 65, grid: DEFAULT_PRIZE_GRID })
  eq(p.pot, 104, '16 × 10 € × 65 % = 104 €')
  eq(p.lines.map((l) => l.amount), [36, 21, 15, 12, 5, 5, 5, 5], 'arrondi à l’euro inférieur, reliquat au 1er')
  eq(p.lines.reduce((s, l) => s + l.amount, 0), 104, 'tout est distribué')
  eq(p.warnings.length, 0, 'grille par défaut = 100 %')
  eq(computePrizes({ teamCount: 13, entryFeePerTeam: 10, redistributionPct: 65, grid: DEFAULT_PRIZE_GRID }).pot, 84, 'cagnotte arrondie à l’euro inférieur')
  const bad = computePrizes({ teamCount: 10, entryFeePerTeam: 10, redistributionPct: 100, grid: [{ place: 1, pct: 50, label: '' }, { place: 2, pct: 30, label: '' }] })
  ok(bad.warnings.some((w) => w.includes('80')), 'grille ≠ 100 % → avertissement', bad.warnings)
  eq(bad.lines.map((l) => l.amount), [50, 30], 'grille incomplète : le reste n’est pas inventé')
  const over = computePrizes({ teamCount: 10, entryFeePerTeam: 10, redistributionPct: 100, grid: [{ place: 1, pct: 80, label: '' }, { place: 2, pct: 30, label: '' }] })
  ok(over.warnings.some((w) => w.includes('plus que')), 'grille > 100 % → avertissement')
  const six = computePrizes({ teamCount: 6, entryFeePerTeam: 10, redistributionPct: 65, grid: DEFAULT_PRIZE_GRID })
  eq(six.lines.length, 6, 'moins de doublettes que de places : places inexistantes retirées')
  eq(six.lines.reduce((s, l) => s + l.amount, 0), six.pot, 'et leur part redistribuée (prorata)')
  ok(six.lines.every((l, i) => i === 0 || l.amount <= six.lines[i - 1].amount), 'ordre des montants préservé')
  const lots = computePrizes({ teamCount: 10, entryFeePerTeam: 5, redistributionPct: 60, grid: [{ place: 1, pct: 100, label: 'Jambon' }], rebeloteWinnerPrize: { pct: null, label: 'Tournée générale' } })
  eq([lots.lines[0].amount, lots.lines[0].label, lots.rebelote?.label], [30, 'Jambon', 'Tournée générale'], 'lots en nature')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Vraisemblance des scores')
{
  const donnes = { mode: 'DONNES' as const, donnes: 12, target: 1001, knockout: false }
  eq(checkScore(1100, 844, donnes), { errors: [], warnings: [] }, '12 donnes, 1944 pts : OK')
  eq(checkScore(1000, 920, donnes).warnings.length, 0, 'scores arrondis à la dizaine tolérés (160/donne)')
  ok(checkScore(900, 900, donnes).errors.length === 0, 'nul accepté en Mêlée (donnes)')
  ok(checkScore(800, 700, donnes).warnings.length === 1, 'total trop bas → avertissement')
  ok(checkScore(2000, 1300, donnes).warnings.length === 1, 'total > 272 × donnes → avertissement')
  ok(checkScore(-5, 100, donnes).errors.length === 1, 'négatif refusé')
  ok(checkScore(1000, 1000, { ...donnes, knockout: true }).errors.length === 1, 'nul refusé en tableau')
  const target = { mode: 'TARGET' as const, donnes: 12, target: 1001, knockout: true }
  eq(checkScore(1012, 640, target), { errors: [], warnings: [] }, 'cible atteinte : OK')
  ok(checkScore(900, 640, target).warnings.length === 1, 'gagnant sous la cible → avertissement')
  eq(checkScore(1080, 1020, target).warnings.length, 1, 'dépassement simultané : accepté avec avertissement')
  ok(checkScore(1001, 1001, { ...target, knockout: false }).errors.length === 1, 'cible : il faut un gagnant')
  eq(forfeitScore(target, null), [1001, 0], 'forfait en points')
  eq(forfeitScore(donnes, 500), [500, 0], 'forfait en donnes plafonné par marginCap')
}

// ─────────────────────────────────────────────────────────────────────────────
section('Encodage à deux clés')
{
  const empty: FlowState = { status: 'PENDING', lastA: null, lastB: null }
  const s1 = applyFlow(empty, { kind: 'SUBMIT', side: 'A', scoreA: 900, scoreB: 700 })
  ok(s1.ok && s1.status === 'SUBMITTED', 'A encode → SUBMITTED')
  const afterA: FlowState = { status: 'SUBMITTED', lastA: { scoreA: 900, scoreB: 700 }, lastB: null }
  const conf = applyFlow(afterA, { kind: 'CONFIRM', side: 'B' })
  ok(conf.ok && conf.status === 'VALIDATED' && conf.score?.scoreA === 900, 'B confirme → VALIDATED')
  const same = applyFlow(afterA, { kind: 'SUBMIT', side: 'B', scoreA: 900, scoreB: 700 })
  ok(same.ok && same.status === 'VALIDATED' && same.record.kind === 'CONFIRM', 'B encode le même score → VALIDATED')
  const diff = applyFlow(afterA, { kind: 'SUBMIT', side: 'B', scoreA: 700, scoreB: 900 })
  ok(diff.ok && diff.status === 'DISPUTED' && diff.record.kind === 'CONTEST', 'B encode un autre score → DISPUTED')
  const selfConfirm = applyFlow(afterA, { kind: 'CONFIRM', side: 'A' })
  ok(!selfConfirm.ok, 'A ne peut pas confirmer sa propre soumission')
  const redo = applyFlow(afterA, { kind: 'SUBMIT', side: 'A', scoreA: 950, scoreB: 650 })
  ok(redo.ok && redo.status === 'SUBMITTED', 'A corrige avant confirmation → reste SUBMITTED')
  const disputed: FlowState = { status: 'DISPUTED', lastA: { scoreA: 900, scoreB: 700 }, lastB: { scoreA: 700, scoreB: 900 } }
  const align = applyFlow(disputed, { kind: 'SUBMIT', side: 'B', scoreA: 900, scoreB: 700 })
  ok(align.ok && align.status === 'VALIDATED', 'litige : B se range au score de A → VALIDATED')
  const locked = applyFlow({ status: 'VALIDATED', lastA: null, lastB: null }, { kind: 'SUBMIT', side: 'A', scoreA: 1, scoreB: 2 })
  ok(!locked.ok, 'partie validée : plus de soumission équipe')
  const staff = applyFlow(disputed, { kind: 'STAFF_SET', scoreA: 800, scoreB: 750 })
  ok(staff.ok && staff.status === 'VALIDATED', 'staff tranche → VALIDATED')
  eq(toAB('B', 812, 540), { scoreA: 540, scoreB: 812 }, 'Nous/Eux → A/B (côté B)')
  eq(fromAB('B', { scoreA: 540, scoreB: 812 }), { us: 812, them: 540 }, 'A/B → Nous/Eux (côté B)')
}

console.log(`\n✓ ${passed} assertions OK`)
