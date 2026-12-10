/**
 * Tests des bots : tournoi bots contre bots, aucune action illégale, hiérarchie Josiane > Dédé > Ginette.
 *   pnpm --filter @rebelote/bots test        (GAMES=600 pour un passage court)
 */
import { DEFAULT_RULES, apply, dealSeed, initialState, nextDeal, sameCard, viewFor, type Action, type Seat, type State } from '@rebelote/engine'
import { chooseAction, seededRng, handValue, type BotLevel } from '../src/index'

let passed = 0
function ok(cond: unknown, msg: string, detail?: unknown): asserts cond {
  if (!cond) {
    console.error(`✗ ${msg}`)
    if (detail !== undefined) console.error(JSON.stringify(detail, null, 2).slice(0, 4000))
    process.exit(1)
  }
  passed++
}
const sameAction = (a: Action, b: Action) => JSON.stringify(a) === JSON.stringify(b)

const GAMES = Number(process.env.GAMES ?? 2000)
const levels: BotLevel[] = ['ginette', 'dede', 'josiane']
const pairs: [BotLevel, BotLevel][] = [['josiane', 'dede'], ['dede', 'ginette'], ['josiane', 'ginette']]
const stats: Record<BotLevel, { games: number; wins: number; takes: number; made: number }> = {
  ginette: { games: 0, wins: 0, takes: 0, made: 0 },
  dede: { games: 0, wins: 0, takes: 0, made: 0 },
  josiane: { games: 0, wins: 0, takes: 0, made: 0 },
}
const h2h = new Map<string, [number, number]>()

console.log('\n▸ Unitaires')
{
  ok(handValue([{ suit: 'H', rank: 'J' }, { suit: 'H', rank: '9' }, { suit: 'S', rank: 'A' }], 'H') > 6, 'valet + 9 + as : main forte')
  // Un bot ne joue que s'il a des actions légales.
  const s = initialState(DEFAULT_RULES, new Uint8Array([1, 2, 3]), 0)
  let threw = false
  try { chooseAction(viewFor(s, 0), 'dede') } catch { threw = true }
  ok(threw, 'pas son tour → erreur explicite')
  for (const lvl of levels) ok(viewFor(s, 1).legal.some((a) => sameAction(a, chooseAction(viewFor(s, 1), lvl, seededRng(1)))), `${lvl} : action légale aux enchères`)
}

console.log(`\n▸ Tournoi : ${GAMES} parties jusqu’à 1001`)
const t0 = performance.now()
let decisions = 0
const rng = seededRng(2026)
for (let g = 0; g < GAMES; g++) {
  const [a, b] = pairs[g % 3]
  const swap = Math.floor(g / 3) % 2 === 1
  const team: [BotLevel, BotLevel] = swap ? [b, a] : [a, b] // équipe 0 = sièges 0 et 2
  const gameSeed = new Uint8Array([g & 255, (g >> 8) & 255, 7, 7])
  let s: State = initialState(DEFAULT_RULES, gameSeed, (g % 4) as Seat)
  const botRng = seededRng(g * 7919 + 1)
  while (s.phase !== 'GAME_OVER') {
    if (s.phase === 'DEAL_OVER') {
      s = nextDeal(s, dealSeed(gameSeed, s.dealNumber + 1))
      continue
    }
    const seat = s.turn!
    const lvl = team[seat % 2]
    const view = viewFor(s, seat)
    const act = chooseAction(view, lvl, botRng)
    decisions++
    ok(view.legal.some((l) => sameAction(l, act)), `${lvl} renvoie une action légale`, { act, legal: view.legal })
    if (act.type === 'TAKE') stats[lvl].takes++
    try {
      s = apply(s, act)
    } catch (e) {
      ok(false, `${lvl} : apply ne doit pas lever`, { act, err: String(e) })
    }
    if ((s.phase === 'DEAL_OVER' || s.phase === 'GAME_OVER') && s.lastDeal) {
      const r = s.lastDeal
      const takerLvl = team[r.taker % 2]
      if (r.outcome === 'MADE' || r.outcome === 'CAPOT') stats[takerLvl].made++
    }
  }
  stats[team[0]].games++
  stats[team[1]].games++
  stats[team[s.winner!]].wins++
  const k = `${a}-${b}`
  const cur = h2h.get(k) ?? [0, 0]
  cur[team[s.winner!] === a ? 0 : 1]++
  h2h.set(k, cur)
  void rng
}
const ms = performance.now() - t0
const rate = (l: BotLevel) => stats[l].wins / stats[l].games
for (const l of levels) {
  const st = stats[l]
  console.log(`  ${l.padEnd(8)} ${(rate(l) * 100).toFixed(1).padStart(5)} % de victoires (${st.wins}/${st.games}), ${st.takes} prises, ${((st.made / Math.max(1, st.takes)) * 100).toFixed(0)} % réussies`)
}
for (const [k, [wa, wb]] of h2h) console.log(`  ${k.padEnd(16)} ${wa} – ${wb}`)
console.log(`  ${decisions} décisions en ${(ms / 1000).toFixed(1)} s (${((ms * 1000) / decisions).toFixed(0)} µs par décision, moteur compris)`)
ok(rate('josiane') > rate('dede'), 'Josiane > Dédé')
ok(rate('dede') > rate('ginette'), 'Dédé > Ginette')
for (const [k, [wa, wb]] of h2h) ok(wa > wb, `face à face ${k} : le plus fort gagne`, { wa, wb })
console.log(`\n✓ ${passed} assertions OK`)
