/**
 * Tests du moteur de belote (handover §4.4). Pur, sans framework.
 *   pnpm test:engine            (racine)   ou   pnpm --filter @rebelote/engine test
 *   DEALS=20000 pnpm test:engine          pour un passage plus court
 * Sort en code 1 au premier échec d'assertion (avec le détail).
 */
import {
  DEFAULT_RULES, EngineError, _internal, apply, cardId, dealSeed, initialState, legalActions, legalCards, nextDeal,
  nextSeat, parseCardId, replay, sameCard, score, sha256, sortHand, teamOf, toHex, viewFor, xoshiro128ss, fullDeck,
  type Action, type Card, type Rules, type Seat, type State, type Suit, type Trick, type Rng,
} from '../src/index'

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
function throws(fn: () => unknown, code: string, msg: string) {
  try {
    fn()
  } catch (e) {
    ok(e instanceof EngineError ? e.code === code : String((e as Error).message).includes(code), `${msg} — code attendu ${code}, obtenu ${(e as EngineError).code ?? (e as Error).message}`)
    return
  }
  ok(false, `${msg} — aucune erreur levée`)
}
function section(name: string) {
  console.log(`\n▸ ${name}`)
}

const C = (ids: string): Card[] => (ids.trim() ? ids.trim().split(/\s+/).map(parseCardId) : [])
const ids = (cards: Card[]) => cards.map(cardId).sort().join(' ')
const bytes = (s: string) => new TextEncoder().encode(s)

/** État de jeu construit à la main (phase PLAYING). */
function playing(opts: {
  hands: [string, string, string, string]
  trump: Suit
  taker?: Seat
  dealer?: Seat
  turn: Seat
  trick?: { leader: Seat; cards: string[] }
  tricks?: Trick[]
  rules?: Partial<Rules>
  score?: [number, number]
  reserve?: number
  belote?: State['belote']
}): State {
  const trickCards = opts.trick
    ? opts.trick.cards.map((id, i) => ({ seat: ((opts.trick!.leader + i) % 4) as Seat, card: parseCardId(id) }))
    : null
  return {
    rules: { ...DEFAULT_RULES, ...opts.rules },
    dealNumber: 1,
    dealer: opts.dealer ?? 3,
    phase: 'PLAYING',
    turn: opts.turn,
    hands: opts.hands.map(C) as State['hands'],
    turnedCard: null,
    stock: [],
    taker: opts.taker ?? 0,
    trump: opts.trump,
    bids: [],
    currentTrick: trickCards ? { leader: opts.trick!.leader, cards: trickCards } : null,
    tricks: opts.tricks ?? [],
    belote: opts.belote ?? [],
    score: opts.score ?? [0, 0],
    reserve: opts.reserve ?? 0,
    lastDeal: null,
    history: [],
    winner: null,
    redeals: 0,
  }
}
const legalIds = (s: State) => ids(legalActions(s, s.turn!).map((a) => (a as { card: Card }).card))

// ─────────────────────────────────────────────────────────────────────────────
section('SHA-256, graines, PRNG')
{
  eq(toHex(sha256(new Uint8Array())), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'sha256("")')
  eq(toHex(sha256(bytes('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'sha256("abc")')
  eq(
    toHex(sha256(bytes('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    'sha256 (2 blocs)',
  )
  eq(toHex(sha256(new Uint8Array(1000).fill(0x61))), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3', 'sha256 (1000 × a)')
  const g = bytes('partie-42')
  eq(toHex(dealSeed(g, 3)), toHex(dealSeed(g, 3)), 'dealSeed déterministe')
  ok(toHex(dealSeed(g, 3)) !== toHex(dealSeed(g, 4)), 'dealSeed dépend de n')
  const manual = new Uint8Array([...g, 0, 0, 0, 3])
  eq(toHex(dealSeed(g, 3)), toHex(sha256(manual)), 'dealSeed = sha256(seed || uint32be(n))')
  const r = xoshiro128ss(bytes('x'))
  const counts = new Array(8).fill(0)
  for (let i = 0; i < 80000; i++) counts[r.int(8)]++
  ok(counts.every((c) => Math.abs(c - 10000) < 500), 'PRNG à peu près uniforme', counts)
}

section('Distribution 3 + 2, retourne, complément')
{
  const deck = fullDeck()
  const d = _internal.dealFromDeck(deck, 0)
  eq(ids(d.hands[1]), ids([...deck.slice(0, 3), ...deck.slice(12, 14)]), 'siège 1 (après le donneur) reçoit 3 puis 2 en premier')
  eq(ids(d.hands[2]), ids([...deck.slice(3, 6), ...deck.slice(14, 16)]), 'siège 2')
  eq(ids(d.hands[0]), ids([...deck.slice(9, 12), ...deck.slice(18, 20)]), 'le donneur reçoit en dernier')
  eq(cardId(d.turnedCard), cardId(deck[20]), '21e carte retournée')
  eq(d.stock.length, 11, 'stock de 11 cartes')

  const s = initialState(DEFAULT_RULES, bytes('g1'), 2)
  eq(s.phase, 'BIDDING_1', 'phase initiale')
  eq(s.turn, 3, 'le joueur après le donneur parle en premier')
  eq(s.hands.map((h) => h.length), [5, 5, 5, 5], '5 cartes chacun')
  const all = [...s.hands.flat(), s.turnedCard!, ...s.stock].map(cardId)
  eq(new Set(all).size, 32, '32 cartes distinctes')
  eq(JSON.stringify(initialState(DEFAULT_RULES, bytes('g1'), 2)), JSON.stringify(s), 'initialState déterministe')
  ok(JSON.stringify(initialState(DEFAULT_RULES, bytes('g2'), 2).hands) !== JSON.stringify(s.hands), 'graine différente → donne différente')
  throws(() => initialState({ ...DEFAULT_RULES, announcements: true }, bytes('g'), 0), 'NOT_IMPLEMENTED', 'annonces non gérées')

  // Complément : preneur siège 2, donneur 0 → ordre 1,2,3,0 ; 3 / 2(+retourne) / 3 / 3
  let b = initialState(DEFAULT_RULES, bytes('g3'), 0)
  const stock = b.stock, turned = b.turnedCard!
  const before = b.hands
  b = apply(b, { type: 'PASS', seat: 1 })
  b = apply(b, { type: 'TAKE', seat: 2, suit: turned.suit })
  eq(ids(b.hands[1]), ids([...before[1], ...stock.slice(0, 3)]), 'complément siège 1 : 3 cartes')
  eq(ids(b.hands[2]), ids([...before[2], turned, ...stock.slice(3, 5)]), 'preneur : retourne + 2')
  eq(ids(b.hands[3]), ids([...before[3], ...stock.slice(5, 8)]), 'complément siège 3')
  eq(ids(b.hands[0]), ids([...before[0], ...stock.slice(8, 11)]), 'complément donneur')
  eq(b.hands.map((h) => h.length), [8, 8, 8, 8], '8 cartes chacun')
  eq([b.phase, b.turn, b.taker, b.trump, b.turnedCard, b.stock.length], ['PLAYING', 1, 2, turned.suit, null, 0], 'état après la prise : entame par le siège après le donneur')
}

section('Enchères')
{
  let s = initialState(DEFAULT_RULES, bytes('bid'), 0)
  const t = s.turnedCard!.suit
  eq(legalActions(s, 1), [{ type: 'PASS', seat: 1 }, { type: 'TAKE', seat: 1, suit: t }], '1er tour : passer ou prendre la retourne')
  eq(legalActions(s, 2), [], 'pas son tour → aucune action')
  const other = (['S', 'H', 'D', 'C'] as Suit[]).find((x) => x !== t)!
  throws(() => apply(s, { type: 'TAKE', seat: 1, suit: other }), 'ILLEGAL', '1er tour : autre couleur interdite')
  throws(() => apply(s, { type: 'PASS', seat: 2 }), 'NOT_YOUR_TURN', 'parler hors tour')
  throws(() => apply(s, { type: 'PLAY', seat: 1, card: s.hands[1][0] }), 'WRONG_PHASE', 'jouer pendant les enchères')
  for (const seat of [1, 2, 3, 0] as Seat[]) s = apply(s, { type: 'PASS', seat })
  eq([s.phase, s.turn], ['BIDDING_2', 1], 'tous passent → 2e tour, même premier parleur')
  eq(legalActions(s, 1).length, 4, '2e tour : passer ou 3 couleurs')
  throws(() => apply(s, { type: 'TAKE', seat: 1, suit: t }), 'ILLEGAL', '2e tour : couleur de la retourne interdite')
  const s2 = apply(apply(s, { type: 'PASS', seat: 1 }), { type: 'TAKE', seat: 2, suit: other })
  eq([s2.taker, s2.trump, s2.phase], [2, other, 'PLAYING'], 'prise « à deux »')
  eq(s2.bids.map((b) => `${b.seat}${b.action}${b.round}`).join(','), '1PASS1,2PASS1,3PASS1,0PASS1,1PASS2,2TAKE2', 'historique des enchères')

  // Redistribution
  let r = s
  for (const seat of [1, 2, 3, 0] as Seat[]) r = apply(r, { type: 'PASS', seat })
  eq([r.phase, r.dealer, r.turn, r.redeals, r.dealNumber, r.bids.length], ['BIDDING_1', 1, 2, 1, 1, 0], 'tous passent deux fois → redistribution, donneur suivant')
  ok(JSON.stringify(r.hands) !== JSON.stringify(s.hands), 'nouvelles mains après redistribution')
  eq(new Set([...r.hands.flat(), r.turnedCard!, ...r.stock].map(cardId)).size, 32, 'redistribution : 32 cartes')
  let r2 = s
  for (const seat of [1, 2, 3, 0] as Seat[]) r2 = apply(r2, { type: 'PASS', seat })
  eq(JSON.stringify(r2), JSON.stringify(r), 'redistribution déterministe')
}

section('Fournir, couper, monter, surcouper, partenaire maître, défausse')
{
  // Atout S. Siège 2 doit jouer.
  const H2 = 'AH 7H 9S JS 8D QC'
  eq(legalIds(playing({ hands: ['', '', H2, ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['KH', 'QH'] } })), ids(C('AH 7H')), 'fournir la couleur demandée')
  // Ne peut pas fournir, adversaire (1) maître → couper
  eq(legalIds(playing({ hands: ['', '', '9S JS 8D QC', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['7H', 'AH'] } })), ids(C('9S JS')), 'couper quand l’adversaire est maître')
  // Partenaire (0) maître → libre
  const pm = playing({ hands: ['', '', '9S JS 8D QC', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['AH', '7H'] } })
  eq(legalIds(pm), ids(C('9S JS 8D QC')), 'partenaire maître : on peut défausser')
  eq(legalIds({ ...pm, rules: { ...pm.rules, partnerMasterExempt: false } }), ids(C('9S JS')), 'partnerMasterExempt=false : obligé de couper')
  // Défausse : ni la couleur ni atout
  eq(legalIds(playing({ hands: ['', '', '8D QC 7C', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['7H', 'AH'] } })), ids(C('8D QC 7C')), 'défausse libre')
  // Atout demandé : monter
  const up = playing({ hands: ['', '', '7S JS AS 8D', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['9S', 'QS'] } }) // 9S maître
  eq(legalIds(up), ids(C('JS')), 'atout demandé : monter au-dessus du 9')
  eq(legalIds({ ...up, rules: { ...up.rules, mustOvertrump: false } }), ids(C('7S JS AS')), 'mustOvertrump=false : n’importe quel atout')
  eq(legalIds(playing({ hands: ['', '', '7S AS 8D', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['9S', 'QS'] } })), ids(C('7S AS')), 'atout demandé sans pouvoir monter : n’importe quel atout')
  eq(legalIds(playing({ hands: ['', '', '7S AS 8D', ''], trump: 'S', turn: 2, trick: { leader: 1, cards: ['KS'] } })), ids(C('AS')), 'atout entamé par l’adversaire : monter')
  eq(legalIds(playing({ hands: ['', '', '7S AS 8D', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['KS', '8S'] } })), ids(C('AS')), 'à l’atout, monter même si le partenaire est maître')
  eq(legalIds(playing({ hands: ['', '', '8D 7C', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['KS', '8S'] } })), ids(C('8D 7C')), 'atout demandé sans atout : défausse')
  // Surcouper par-dessus une coupe adverse
  const over = playing({ hands: ['', '', '7S AS 8D', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['7H', '10S'] } })
  eq(legalIds(over), ids(C('AS')), 'surcouper l’adversaire qui a coupé')
  eq(legalIds(playing({ hands: ['', '', '7S 8S 8D', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['7H', '10S'] } })), ids(C('7S 8S')), 'ne peut pas surcouper : sous-couper (jouer atout)')
  eq(legalIds(playing({ hands: ['', '', '', '7S AS 8D'], trump: 'S', turn: 3, trick: { leader: 0, cards: ['7H', 'KS', 'AH'] } })), ids(C('7S AS 8D')), 'partenaire (1) a coupé et reste maître : libre')
  eq(legalIds(playing({ hands: ['', '', '', '7S AS 8D'], trump: 'S', turn: 3, trick: { leader: 0, cards: ['7H', 'KS', 'JS'] } })), ids(C('7S AS')), 'partenaire coupé puis surcoupé : couper quand même (sous-coupe)')
  eq(legalIds(playing({ hands: ['', '', '', '7S 9S 8D'], trump: 'S', turn: 3, trick: { leader: 0, cards: ['7H', 'KS', 'AS'] } })), ids(C('9S')), 'partenaire coupé puis surcoupé : surcouper si possible')
  eq(legalIds(playing({ hands: ['', '', '', '7S 8D'], trump: 'S', turn: 3, trick: { leader: 0, cards: ['7H', 'KS', 'AS'] } })), ids(C('7S')), 'seul atout plus faible : sous-couper')
  eq(legalIds(playing({ hands: ['', '', '', '7S 8D'], trump: 'S', turn: 3, trick: { leader: 0, cards: ['7H', 'KS', 'QS'] } })), ids(C('7S 8D')), 'partenaire a coupé plus haut que la sous-coupe adverse : libre')
  eq(legalIds(playing({ hands: ['', '', '', 'KH 7S'], trump: 'S', turn: 3, trick: { leader: 0, cards: ['7H', 'JS', 'QS'] } })), ids(C('KH')), 'pli coupé : on fournit quand même la couleur demandée')
  eq(legalIds(playing({ hands: ['AH 9S', '', '', ''], trump: 'S', turn: 0 })), ids(C('AH 9S')), 'entame libre')
  eq(legalCards(C('AH 9S'), null, 'S', DEFAULT_RULES, 0).length, 2, 'legalCards exportée')

  // Jeu illégal refusé, état d'entrée intact
  const st = playing({ hands: ['', '', 'AH 7H 9S', ''], trump: 'S', turn: 2, trick: { leader: 0, cards: ['KH', 'QH'] } })
  const snap = JSON.stringify(st)
  throws(() => apply(st, { type: 'PLAY', seat: 2, card: parseCardId('9S') }), 'ILLEGAL', 'renonce refusée')
  throws(() => apply(st, { type: 'PLAY', seat: 2, card: parseCardId('KS') }), 'ILLEGAL', 'carte absente de la main')
  throws(() => apply(st, { type: 'PLAY', seat: 1, card: parseCardId('AH') }), 'NOT_YOUR_TURN', 'jouer hors tour')
  throws(() => apply(st, { type: 'PASS', seat: 2 }), 'WRONG_PHASE', 'passer pendant le jeu')
  const after = apply(st, { type: 'PLAY', seat: 2, card: parseCardId('AH') })
  eq(JSON.stringify(st), snap, 'apply ne modifie pas l’état d’entrée')
  eq([after.turn, after.currentTrick!.cards.length, after.hands[2].length], [3, 3, 2], 'carte posée, tour suivant')
}

section('Gagnant du pli, dix de der')
{
  const s = playing({ hands: ['8H', 'AC', 'JD', '7H'], trump: 'S', turn: 0, trick: undefined })
  let x = apply(s, { type: 'PLAY', seat: 0, card: parseCardId('8H') })
  x = apply(x, { type: 'PLAY', seat: 1, card: parseCardId('AC') })
  x = apply(x, { type: 'PLAY', seat: 2, card: parseCardId('JD') })
  x = apply(x, { type: 'PLAY', seat: 3, card: parseCardId('7H') })
  eq([x.tricks[0].winner, x.tricks[0].points, x.turn, x.currentTrick], [0, 13, 0, null], 'la plus forte de la couleur demandée gagne, les défausses perdent')
  const cut = playing({ hands: ['AH', '7S', 'JH', '9H'], trump: 'S', turn: 0 })
  let y = cut
  for (const [seat, id] of [[0, 'AH'], [1, '7S'], [2, 'JH'], [3, '9H']] as const) y = apply(y, { type: 'PLAY', seat, card: parseCardId(id) })
  eq([y.tricks[0].winner, y.turn], [1, 1], 'le 7 d’atout coupe l’as ; le gagnant entame')
}

// Fin de donne construite : 7 plis « fictifs » (seuls winner/points comptent) + le dernier pli réel.
// Dernier pli : 0:7H 1:8H 2:AH 3:9H → siège 2 (équipe 0), 11 + 10 de der = 21 points.
function endDeal(opts: { team0Fake: number; fakeWinners?: Seat[]; lastWinnerTeam?: 0 | 1; belote?: Seat | null; rules?: Partial<Rules>; score?: [number, number]; reserve?: number; taker?: Seat }) {
  const lastHands: [string, string, string, string] = opts.lastWinnerTeam === 1 ? ['7H', 'AH', '8H', '9H'] : ['7H', '8H', 'AH', '9H']
  const lastTeam = opts.lastWinnerTeam ?? 0
  const winners = opts.fakeWinners ?? [0, 1, 0, 1, 0, 1, 0]
  const t0 = winners.filter((w) => teamOf(w) === 0).length
  const t1 = 7 - t0
  const fake0 = opts.team0Fake, fake1 = 141 - opts.team0Fake
  let r0 = fake0, r1 = fake1, n0 = t0, n1 = t1
  const tricks: Trick[] = winners.map((w) => {
    let pts: number
    if (teamOf(w) === 0) { pts = n0 === 1 ? r0 : Math.floor(r0 / n0); r0 -= pts; n0-- } else { pts = n1 === 1 ? r1 : Math.floor(r1 / n1); r1 -= pts; n1-- }
    return { leader: 0, cards: [], winner: w, points: pts }
  })
  ok((t0 === 0 ? fake0 === 0 : true) && (t1 === 0 ? fake1 === 0 : true), 'scénario cohérent')
  const belote: State['belote'] = opts.belote == null ? [] : [{ seat: opts.belote, kind: 'BELOTE' }, { seat: opts.belote, kind: 'REBELOTE' }]
  let s = playing({ hands: lastHands, trump: 'S', taker: opts.taker ?? 0, turn: 0, tricks, rules: opts.rules, score: opts.score, reserve: opts.reserve, belote })
  for (const seat of [0, 1, 2, 3] as Seat[]) s = apply(s, { type: 'PLAY', seat, card: s.hands[seat][0] })
  ok(s.phase === 'DEAL_OVER' || s.phase === 'GAME_OVER', 'donne terminée')
  ok(s.lastDeal!.cardPoints[lastTeam] >= 21, 'dernier pli : 11 + 10 de der')
  return s
}

section('Marque')
{
  let s = endDeal({ team0Fake: 70 })
  eq(s.tricks[7].points, 21, 'dix de der ajouté au dernier pli')
  eq([s.lastDeal!.outcome, s.lastDeal!.cardPoints, s.lastDeal!.scored, s.score], ['MADE', [91, 71], [91, 71], [91, 71]], 'faite : chacun marque ses points')
  eq(score(s), s.lastDeal, 'score() = lastDeal')
  eq(s.history.length, 1, 'history')
  throws(() => score(playing({ hands: ['7H', '', '', ''], trump: 'S', turn: 0 })), 'WRONG_PHASE', 'score() avant la fin')
  s = endDeal({ team0Fake: 61 }) // 82 - 80
  eq([s.lastDeal!.outcome, s.lastDeal!.scored], ['MADE', [82, 80]], '82 contre 80 : faite')
  s = endDeal({ team0Fake: 50 })
  eq([s.lastDeal!.outcome, s.lastDeal!.scored], ['DEDANS', [0, 162]], 'dedans : 162 à la défense')
  s = endDeal({ team0Fake: 60 })
  eq([s.lastDeal!.outcome, s.lastDeal!.scored, s.lastDeal!.reserve, s.reserve, s.score], ['LITIGE', [0, 81], 81, 81, [0, 81]], 'litige 81-81 : 81 à la défense, 81 en réserve')
  // Réserve : au gagnant de la donne suivante
  s = endDeal({ team0Fake: 70, reserve: 81 })
  eq([s.lastDeal!.scored, s.reserve, s.lastDeal!.reserve], [[172, 71], 0, 0], 'réserve au preneur qui fait sa donne')
  s = endDeal({ team0Fake: 50, reserve: 81 })
  eq([s.lastDeal!.scored, s.reserve], [[0, 243], 0], 'réserve à la défense si le preneur chute')
  s = endDeal({ team0Fake: 60, reserve: 81 })
  eq([s.lastDeal!.scored, s.reserve], [[0, 81], 162], 'deuxième litige : la réserve s’accumule')
  // Belote
  s = endDeal({ team0Fake: 51, belote: 0 }) // 72 + 20 = 92 contre 90
  eq([s.lastDeal!.outcome, s.lastDeal!.beloteTeam, s.lastDeal!.scored], ['MADE', 0, [92, 90]], 'la belote compte pour la réussite du contrat')
  s = endDeal({ team0Fake: 40, belote: 0 }) // 61+20 = 81 contre 101
  eq([s.lastDeal!.outcome, s.lastDeal!.scored], ['DEDANS', [20, 162]], 'dedans avec belote inviolable : 20 restent au preneur')
  s = endDeal({ team0Fake: 40, belote: 0, rules: { beloteInviolable: false } })
  eq([s.lastDeal!.outcome, s.lastDeal!.scored], ['DEDANS', [0, 182]], 'dedans, belote non inviolable : tout à la défense')
  s = endDeal({ team0Fake: 64, belote: 1 }) // 85 contre 77+20
  eq([s.lastDeal!.outcome, s.lastDeal!.beloteTeam, s.lastDeal!.scored], ['DEDANS', 1, [0, 182]], 'belote de la défense : dedans à 162 + 20')
  s = endDeal({ team0Fake: 70, belote: 1 }) // 91 contre 71+20 → litige
  eq([s.lastDeal!.outcome, s.lastDeal!.scored, s.reserve], ['LITIGE', [0, 91], 91], 'litige 91-91 avec belote de la défense')
  s = endDeal({ team0Fake: 50, belote: 0 }) // 71+20 = 91 contre 91 → litige, belote gardée
  eq([s.lastDeal!.outcome, s.lastDeal!.scored, s.reserve], ['LITIGE', [20, 91], 71], 'litige avec belote du preneur : 20 gardés, 71 en réserve')
  // Capot
  s = endDeal({ team0Fake: 141, fakeWinners: [0, 2, 0, 2, 0, 2, 0] })
  eq([s.lastDeal!.outcome, s.lastDeal!.cardPoints, s.lastDeal!.scored], ['CAPOT', [162, 0], [250, 0]], 'capot : 250')
  s = endDeal({ team0Fake: 141, fakeWinners: [0, 2, 0, 2, 0, 2, 0], belote: 2 })
  eq(s.lastDeal!.scored, [270, 0], 'capot + belote')
  s = endDeal({ team0Fake: 141, fakeWinners: [0, 2, 0, 2, 0, 2, 0], belote: 3 })
  eq(s.lastDeal!.scored, [250, 20], 'capot, belote de la défense')
  s = endDeal({ team0Fake: 141, fakeWinners: [0, 2, 0, 2, 0, 2, 0], rules: { capotValue: 252 } })
  eq(s.lastDeal!.scored, [252, 0], 'capotValue configurable')
  s = endDeal({ team0Fake: 0, fakeWinners: [1, 3, 1, 3, 1, 3, 1], lastWinnerTeam: 1 })
  eq([s.lastDeal!.outcome, s.lastDeal!.scored], ['DEDANS', [0, 250]], 'capot de la défense : dedans à 250')
  // Fin de partie
  s = endDeal({ team0Fake: 70, score: [990, 500] })
  eq([s.phase, s.winner, s.turn, s.score], ['GAME_OVER', 0, null, [1081, 571]], 'premier à 1001')
  s = endDeal({ team0Fake: 70, score: [950, 980] })
  eq([s.phase, s.winner, s.score], ['GAME_OVER', 1, [1041, 1051]], 'les deux passent 1001 : le plus haut gagne')
  s = endDeal({ team0Fake: 70, score: [940, 960] })
  eq([s.phase, s.winner, s.score], ['DEAL_OVER', null, [1031, 1031]], 'égalité au-delà de 1001 : une donne de plus')
  const n = nextDeal(s, bytes('suite'))
  eq([n.phase, n.dealNumber, n.dealer, n.turn, n.score, n.tricks.length, n.belote.length], ['BIDDING_1', 2, 0, 1, [1031, 1031], 0, 0], 'nextDeal : donneur suivant, score conservé')
  s = endDeal({ team0Fake: 70, score: [0, 0], rules: { targetScore: 91 } })
  eq([s.phase, s.winner], ['GAME_OVER', 0], 'targetScore configurable (501, …)')
  throws(() => apply(s, { type: 'PASS', seat: 0 }), 'WRONG_PHASE', 'plus rien après GAME_OVER')
  throws(() => nextDeal(s, bytes('x')), 'WRONG_PHASE', 'pas de nextDeal après GAME_OVER')
}

section('Belote / rebelote')
{
  let s = playing({ hands: ['KS QS 7H', '8H 9H 10H', 'JH AH 7C', '8C 9C 10C'], trump: 'S', turn: 0 })
  s = apply(s, { type: 'PLAY', seat: 0, card: parseCardId('KS') })
  eq(s.belote, [{ seat: 0, kind: 'BELOTE' }], 'roi d’atout avec la dame en main : BELOTE')
  s = apply(s, { type: 'PLAY', seat: 1, card: parseCardId('8H') })
  s = apply(s, { type: 'PLAY', seat: 2, card: parseCardId('JH') })
  s = apply(s, { type: 'PLAY', seat: 3, card: parseCardId('8C') })
  s = apply(s, { type: 'PLAY', seat: 0, card: parseCardId('QS') })
  eq(s.belote, [{ seat: 0, kind: 'BELOTE' }, { seat: 0, kind: 'REBELOTE' }], 'dame ensuite : REBELOTE')
  let t = playing({ hands: ['KS 7H', 'QS 9H', '', ''], trump: 'S', turn: 0 })
  t = apply(apply(t, { type: 'PLAY', seat: 0, card: parseCardId('KS') }), { type: 'PLAY', seat: 1, card: parseCardId('QS') })
  eq(t.belote, [], 'roi et dame dans deux mains : pas de belote')
  let u = playing({ hands: ['KH QH', '', '', ''], trump: 'S', turn: 0 })
  u = apply(u, { type: 'PLAY', seat: 0, card: parseCardId('KH') })
  eq(u.belote, [], 'roi et dame hors atout : rien')
}

section('Vue joueur')
{
  const s = playing({ hands: ['7H JS AH 8C 9D KC 10S QD', '', '', ''], trump: 'S', turn: 0 })
  const v = viewFor(s, 0)
  eq(v.hand.map(cardId), sortHand(C('7H JS AH 8C 9D KC 10S QD'), 'S').map(cardId), 'viewFor trie la main')
  const sorted = v.hand.map(cardId)
  eq(sorted.slice(-2), ['JS', '10S'], 'atout à droite, du plus fort au plus faible (ordre atout)')
  const suits = [...new Set(v.hand.map((c) => c.suit))]
  const red = (x: string) => x === 'H' || x === 'D'
  ok(suits.every((x, i) => i === 0 || red(x) !== red(suits[i - 1])), 'couleurs alternées rouge/noir', suits)
  eq(sortHand(C('7H AH KH 10H'), null).map(cardId), ['AH', '10H', 'KH', '7H'], 'ordre de force hors atout')
  eq(sortHand(C('9H JH AH 7H'), 'H').map(cardId), ['JH', '9H', 'AH', '7H'], 'ordre de force à l’atout')
  const two = sortHand(C('7H 7D 7S'), null).map((c) => c.suit)
  ok(two.length === 3 && red(two[0]) !== red(two[1]) && red(two[1]) !== red(two[2]), 'deux rouges et un noir : rouge noir rouge', two)
  eq(viewFor(s, 1).legal, [], 'pas de legal hors de son tour')
  eq(viewFor(s, 0).legal.length, 8, 'legal à son tour')
  eq(viewFor(s, 'spectator').hand, [], 'spectateur : pas de main')
  const b = initialState(DEFAULT_RULES, bytes('view'), 0)
  const vb = viewFor(b, 2)
  ok(!('stock' in vb) && !('hands' in vb), 'ni stock ni mains dans la vue')
  eq(vb.handCounts, [5, 5, 5, 5], 'handCounts')
  eq(cardId(vb.turnedCard!), cardId(b.turnedCard!), 'retourne visible pendant les enchères')
}

// ─────────────────────────────────────────────────────────────────────────────
// Propriétés sur des donnes aléatoires jouées par des joueurs aléatoires légaux.
const DEALS = Number(process.env.DEALS ?? 100_000)
section(`Propriétés : ${DEALS} donnes aléatoires, parties complètes jusqu’à 1001`)
{
  const rng: Rng = xoshiro128ss(bytes('proprietes'))
  const t0 = performance.now()
  let deals = 0, games = 0, steps = 0, views = 0, redeals = 0, capots = 0, litiges = 0, dedans = 0, belotes = 0, frozen = 0
  let applyMs = 0
  const deepFreeze = <T>(o: T): T => {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
      Object.freeze(o)
      for (const k of Object.keys(o)) deepFreeze((o as Record<string, unknown>)[k])
    }
    return o
  }
  const key = (c: Card) => c.suit + c.rank
  function collectCards(x: unknown, out: string[]) {
    if (!x || typeof x !== 'object') return
    if (Array.isArray(x)) { for (const y of x) collectCards(y, out); return }
    const o = x as Record<string, unknown>
    if (typeof o.suit === 'string' && typeof o.rank === 'string') out.push(o.suit + o.rank)
    for (const k of Object.keys(o)) collectCards(o[k], out)
  }

  while (deals < DEALS) {
    const gameSeed = new Uint8Array(16).map(() => rng.int(256))
    const dealer = rng.int(4) as Seat
    const rules: Rules = rng.int(4) === 0 ? { ...DEFAULT_RULES, partnerMasterExempt: rng.int(2) === 0, mustOvertrump: rng.int(2) === 0, beloteInviolable: rng.int(2) === 0, capotValue: 252 } : DEFAULT_RULES
    let s = initialState(rules, gameSeed, dealer)
    const actions: Action[] = []
    games++
    while (s.phase !== 'GAME_OVER') {
      if (s.phase === 'DEAL_OVER') {
        s = nextDeal(s, dealSeed(gameSeed, s.dealNumber + 1))
        continue
      }
      const seat = s.turn!
      const legal = legalActions(s, seat)
      ok(legal.length > 0, 'legalActions jamais vide à son tour', { phase: s.phase, seat })
      ok(legalActions(s, nextSeat(seat)).length === 0, 'aucune action hors de son tour')
      // conservation des cartes
      const all = [...s.hands.flat(), ...s.stock, ...(s.turnedCard ? [s.turnedCard] : []), ...s.tricks.flatMap((t) => t.cards.map((x) => x.card)), ...(s.currentTrick?.cards.map((x) => x.card) ?? [])]
      ok(all.length === 32 && new Set(all.map(key)).size === 32, '32 cartes distinctes à tout moment')
      // vue : jamais une carte d'une autre main ni du stock (un siège tiré au hasard à chaque action, spectateur de temps en temps)
      for (const vs of [steps % 16 === 0 ? ('spectator' as const) : (rng.int(4) as Seat)]) {
        const v = viewFor(s, vs)
        const seen: string[] = []
        collectCards(v, seen)
        const hidden = new Set([...s.stock, ...s.hands.flatMap((h, i) => (i === vs ? [] : h))].map(key))
        ok(seen.every((c) => !hidden.has(c)), 'viewFor ne divulgue aucune carte cachée', { vs, phase: s.phase })
        if (vs !== 'spectator') ok(v.hand.length === s.hands[vs].length, 'vue : sa main complète')
        if (vs === seat) ok(v.legal.length === legal.length, 'vue : legal')
        views++
      }
      // Enchères : passer 3 fois sur 4 (pour rencontrer des redistributions), sinon uniforme.
      const a = s.phase !== 'PLAYING' && rng.int(4) !== 0 ? legal[0] : legal[rng.int(legal.length)]
      const before = steps % 64 === 0 ? JSON.stringify(s) : null
      if (before) { deepFreeze(s); frozen++ }
      const ta = performance.now()
      let next: State
      try {
        next = apply(s, a)
      } catch (e) {
        ok(false, 'apply(legal) ne throw jamais', { action: a, err: String(e) })
      }
      applyMs += performance.now() - ta
      if (before) ok(JSON.stringify(s) === before, 'apply ne mute pas l’état (gelé)')
      if (a.type === 'PASS' && next.redeals > s.redeals) redeals++
      actions.push(a)
      steps++
      s = next
      if (s.phase === 'DEAL_OVER' || s.phase === 'GAME_OVER') {
        deals++
        const r = s.lastDeal!
        ok(r.cardPoints[0] + r.cardPoints[1] === 162, 'total des points de cartes = 162', r)
        ok(s.tricks.length === 8 && s.tricks.reduce((x, t) => x + t.points!, 0) === 162, '8 plis, 162 points')
        ok(s.hands.every((h) => h.length === 0), 'mains vides en fin de donne')
        ok(s.belote.length === 0 || s.belote.length === 2, 'belote puis rebelote (ou rien)', s.belote)
        const kq = r.beloteTeam
        if (kq !== null) belotes++
        if (r.outcome === 'CAPOT') capots++
        if (r.outcome === 'LITIGE') litiges++
        if (r.outcome === 'DEDANS') dedans++
        const total = s.history.reduce((acc, h) => [acc[0] + h.scored[0], acc[1] + h.scored[1]], [0, 0])
        ok(total[0] === s.score[0] && total[1] === s.score[1], 'score = somme des donnes')
        if (deals >= DEALS && s.phase !== 'GAME_OVER') break
      }
    }
    if (s.phase === 'GAME_OVER') {
      ok(s.score[s.winner!] >= rules.targetScore && s.score[s.winner!] > s.score[1 - s.winner!], 'vainqueur au-dessus de 1001 et devant')
    }
    const re = replay(rules, gameSeed, dealer, actions)
    ok(JSON.stringify(re) === JSON.stringify(s), 'replay reproduit exactement l’état', { game: games })
  }
  const ms = performance.now() - t0
  ok(capots > 0 && litiges > 0 && dedans > 0 && belotes > 0 && redeals > 0, 'tous les cas rencontrés', { capots, litiges, dedans, belotes, redeals })
  console.log(`  ${deals} donnes, ${games} parties, ${steps} actions, ${views} vues vérifiées, ${frozen} états gelés`)
  console.log(`  capots ${capots}, litiges ${litiges}, dedans ${dedans}, belotes ${belotes}, redistributions ${redeals}`)
  console.log(`  ${(ms / 1000).toFixed(1)} s au total (vérifications et replay compris) ; apply seul ≈ ${((applyMs * 1000) / steps).toFixed(1)} µs/action`)
}

console.log(`
✓ ${passed} assertions OK`)
