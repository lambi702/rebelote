// Réglage : duel entre deux niveaux (non lancé par les tests).
//   npx tsx scripts/duel.ts josiane,dede 1000      ou   dede/josiane,dede/dede (enchères/jeu)
import { DEFAULT_RULES, apply, dealSeed, initialState, nextDeal, viewFor, type Seat, type State } from '@rebelote/engine'
import { chooseActionWith, seededRng, type BotLevel } from '../src/index'
// argument : bidA/playA,bidB/playB   ex. dede/josiane,dede/dede
const [a, b] = (process.argv[2] ?? 'josiane/josiane,dede/dede').split(',')
const lv = (x: string) => (x.includes('/') ? x.split('/') : [x, x]) as [BotLevel, BotLevel]
const N = Number(process.argv[3] ?? 400)
let wa = 0, pa = 0, pb = 0
for (let g = 0; g < N; g++) {
  const team: [string, string] = g % 2 ? [b, a] : [a, b]
  const seed = new Uint8Array([g & 255, g >> 8, 9])
  let s: State = initialState(DEFAULT_RULES, seed, (g % 4) as Seat)
  const r = seededRng(g + 1)
  while (s.phase !== 'GAME_OVER') {
    if (s.phase === 'DEAL_OVER') { s = nextDeal(s, dealSeed(seed, s.dealNumber + 1)); continue }
    s = apply(s, chooseActionWith(viewFor(s, s.turn!), ...lv(team[s.turn! % 2]), r))
  }
  const ia = team[0] === a ? 0 : 1
  if (s.winner === ia) wa++
  pa += s.score[ia]; pb += s.score[1 - ia]
}
console.log(`${a} ${wa}/${N} = ${(100 * wa / N).toFixed(1)} %  points moyens ${(pa / N).toFixed(0)} vs ${(pb / N).toFixed(0)}`)
