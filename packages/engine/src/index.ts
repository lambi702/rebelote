/**
 * Surface publique du moteur (handover v2 §4.1). Signatures FIGÉES.
 *
 * CONVENTIONS (le serveur de jeu doit faire exactement pareil, sinon replay diverge) :
 *  - `initialState(rules, gameSeed, dealer)` reçoit la graine de PARTIE ; la 1re donne est
 *    mélangée avec `dealSeed(gameSeed, 1)`.
 *  - Quand une donne est finie (phase DEAL_OVER), la suivante s'obtient par
 *    `nextDeal(state, dealSeed(gameSeed, state.dealNumber + 1))` : nextDeal reçoit la graine de DONNE.
 *  - `replay(rules, gameSeed, dealer, actions)` part de initialState puis, avant chaque action,
 *    enchaîne nextDeal automatiquement si l'état est en DEAL_OVER. Il ne le fait PAS après la
 *    dernière action : si la dernière action termine une donne, l'état rendu est DEAL_OVER.
 *  - `dealSeed(gameSeed, n)` = sha256(gameSeed || n en uint32 big-endian), en TS pur.
 *  - Redistribution (tout le monde passe deux fois) : gérée dans `apply`, sans graine externe.
 *    Donneur suivant, `redeals++`, même `dealNumber` ; le nouveau mélange est dérivé de
 *    sha256(disposition des cartes de la donne annulée || redeals), donc déterministe.
 *  - Mélange : Fisher-Yates avec xoshiro128** seedé par la graine de donne.
 *  - Distribution à partir du siège après le donneur : 3 cartes chacun, puis 2, la 21e est
 *    retournée, les 11 restantes forment `stock`. Après la prise, toujours à partir du siège
 *    après le donneur : 2 cartes au preneur (+ la retourne), 3 aux autres.
 *  - Réserve de litige : ajoutée à `scored` de l'équipe qui gagne la donne suivante
 *    (preneur si MADE/CAPOT, défense si DEDANS) ; un 2e litige l'accumule.
 *
 * Le moteur est PUR : aucune I/O, aucun Math.random, aucune date, aucun import Node.
 */
import type { Action, Card, CardId, DealResult, PlayerView, Rules, Seat, State, Suit, Team, Trick, EngineErrorCode } from './types'
import { SUITS, RED, cardIndex, cardPoints, cardStrength, fullDeck, trickPoints, trickWinner } from './cards'
import { sha256 } from './sha256'
import { shuffle, xoshiro128ss } from './rng'

export * from './types'
export { SUITS, RANKS, cardPoints, cardStrength, fullDeck, trickWinner, trickPoints } from './cards'
export { sha256, toHex } from './sha256'
export { xoshiro128ss, shuffle, type Rng } from './rng'

export class EngineError extends Error {
  constructor(public code: EngineErrorCode, message: string) {
    super(message)
  }
}

export const teamOf = (seat: Seat): Team => (seat % 2) as Team
export const nextSeat = (seat: Seat): Seat => ((seat + 1) % 4) as Seat
export const cardId = (c: Card): CardId => `${c.rank}${c.suit}`
export const parseCardId = (id: CardId): Card => ({ rank: id.slice(0, -1) as Card['rank'], suit: id.slice(-1) as Card['suit'] })
export const sameCard = (a: Card, b: Card) => a.rank === b.rank && a.suit === b.suit

// ─── Distribution ────────────────────────────────────────────────────────────

type Hands = State['hands']

function dealFromDeck(deck: Card[], dealer: Seat): { hands: Hands; turnedCard: Card; stock: Card[] } {
  const hands: Hands = [[], [], [], []]
  let k = 0
  for (const n of [3, 2]) {
    let s = nextSeat(dealer)
    for (let i = 0; i < 4; i++, s = nextSeat(s)) for (let j = 0; j < n; j++) hands[s].push(deck[k++])
  }
  return { hands, turnedCard: deck[20], stock: deck.slice(21) }
}

function freshDeal(
  rules: Rules,
  deck: Card[],
  dealer: Seat,
  carry: Pick<State, 'dealNumber' | 'score' | 'reserve' | 'lastDeal' | 'history' | 'redeals'>,
): State {
  const { hands, turnedCard, stock } = dealFromDeck(deck, dealer)
  return {
    rules,
    dealNumber: carry.dealNumber,
    dealer,
    phase: 'BIDDING_1',
    turn: nextSeat(dealer),
    hands,
    turnedCard,
    stock,
    taker: null,
    trump: null,
    bids: [],
    currentTrick: null,
    tricks: [],
    belote: [],
    score: carry.score,
    reserve: carry.reserve,
    lastDeal: carry.lastDeal,
    history: carry.history,
    winner: null,
    redeals: carry.redeals,
  }
}

const shuffledDeck = (seed: Uint8Array): Card[] => shuffle(fullDeck(), xoshiro128ss(seed))

function checkRules(rules: Rules) {
  if (rules.variant !== 'classique') throw new Error(`variante non supportée : ${rules.variant}`)
  if (rules.announcements) throw new Error('NOT_IMPLEMENTED: annonces (rules.announcements = true)')
}

/** Nouvelle partie : distribue la 1re donne (3 + 2, retourne) avec dealSeed(seed, 1). `seed` = graine de PARTIE. */
export function initialState(rules: Rules, seed: Uint8Array, dealer: Seat): State {
  checkRules(rules)
  return freshDeal(rules, shuffledDeck(dealSeed(seed, 1)), dealer, {
    dealNumber: 1,
    score: [0, 0],
    reserve: 0,
    lastDeal: null,
    history: [],
    redeals: 0,
  })
}

/** Passe à la donne suivante (DEAL_OVER → BIDDING_1), donneur suivant. `seed` = graine de DONNE (dealSeed(gameSeed, n)). */
export function nextDeal(state: State, seed: Uint8Array): State {
  if (state.phase !== 'DEAL_OVER') throw new EngineError('WRONG_PHASE', `nextDeal en phase ${state.phase}`)
  return freshDeal(state.rules, shuffledDeck(seed), nextSeat(state.dealer), {
    dealNumber: state.dealNumber + 1,
    score: state.score,
    reserve: state.reserve,
    lastDeal: state.lastDeal,
    history: state.history,
    redeals: state.redeals,
  })
}

/** Dérive la graine de la donne n : sha256(gameSeed || uint32be(n)). */
export function dealSeed(gameSeed: Uint8Array, dealNumber: number): Uint8Array {
  const buf = new Uint8Array(gameSeed.length + 4)
  buf.set(gameSeed)
  new DataView(buf.buffer).setUint32(gameSeed.length, dealNumber >>> 0)
  return sha256(buf)
}

// ─── Règles du jeu de la carte ───────────────────────────────────────────────

/**
 * Cartes jouables par `seat` (fournir, couper, monter, surcouper, partenaire maître, défausse).
 * Exportée pour les bots et l'UI (rétrocompatible).
 */
export function legalCards(hand: readonly Card[], trick: Pick<Trick, 'cards'> | null, trump: Suit, rules: Rules, seat: Seat): Card[] {
  if (!trick || trick.cards.length === 0) return hand.slice()
  const led = trick.cards[0].card.suit
  let highestTrump = 0
  for (const x of trick.cards) if (x.card.suit === trump) highestTrump = Math.max(highestTrump, cardStrength(x.card, trump))
  const follow = hand.filter((c) => c.suit === led)
  if (led === trump) {
    if (follow.length === 0) return hand.slice() // pas d'atout : défausse
    if (rules.mustOvertrump) {
      const over = follow.filter((c) => cardStrength(c, trump) > highestTrump)
      if (over.length) return over
    }
    return follow
  }
  if (follow.length) return follow
  const trumps = hand.filter((c) => c.suit === trump)
  if (trumps.length === 0) return hand.slice() // défausse
  if (rules.partnerMasterExempt && teamOf(trickWinner(trick, trump)) === teamOf(seat)) return hand.slice()
  if (rules.mustOvertrump && highestTrump > 0) {
    const over = trumps.filter((c) => cardStrength(c, trump) > highestTrump)
    if (over.length) return over
  }
  return trumps // couper (ou sous-couper si on ne peut pas surcouper)
}

export function legalActions(state: State, seat: Seat): Action[] {
  if (state.turn !== seat) return []
  switch (state.phase) {
    case 'BIDDING_1':
      return [
        { type: 'PASS', seat },
        { type: 'TAKE', seat, suit: state.turnedCard!.suit },
      ]
    case 'BIDDING_2': {
      const out: Action[] = [{ type: 'PASS', seat }]
      for (const suit of SUITS) if (suit !== state.turnedCard!.suit) out.push({ type: 'TAKE', seat, suit })
      return out
    }
    case 'PLAYING':
      return legalCards(state.hands[seat], state.currentTrick, state.trump!, state.rules, seat).map((card) => ({ type: 'PLAY', seat, card }))
    default:
      return []
  }
}

// ─── apply ───────────────────────────────────────────────────────────────────

const setHand = (hands: Hands, seat: Seat, hand: Card[]): Hands => {
  const h = hands.slice() as Hands
  h[seat] = hand
  return h
}

/** Applique une action. Lève EngineError si illégale. Ne modifie jamais `state` (retourne un nouvel objet). */
export function apply(state: State, action: Action): State {
  if (state.phase === 'DEAL_OVER' || state.phase === 'GAME_OVER') throw new EngineError('WRONG_PHASE', `aucune action en phase ${state.phase}`)
  if (!action || action.seat !== state.turn) throw new EngineError('NOT_YOUR_TURN', `c'est au siège ${state.turn}`)
  const seat = action.seat
  if (state.phase === 'PLAYING') {
    if (action.type !== 'PLAY') throw new EngineError('WRONG_PHASE', `${action.type} pendant le jeu de la carte`)
    return applyPlay(state, seat, action.card)
  }
  if (action.type === 'PLAY') throw new EngineError('WRONG_PHASE', 'PLAY pendant les enchères')
  return applyBid(state, action)
}

function applyBid(state: State, action: Extract<Action, { type: 'PASS' | 'TAKE' }>): State {
  const round: 1 | 2 = state.phase === 'BIDDING_1' ? 1 : 2
  const seat = action.seat
  const turned = state.turnedCard!
  if (action.type === 'TAKE') {
    if (!SUITS.includes(action.suit)) throw new EngineError('ILLEGAL', `couleur inconnue ${action.suit}`)
    if (round === 1 && action.suit !== turned.suit) throw new EngineError('ILLEGAL', 'au 1er tour on prend dans la couleur de la retourne')
    if (round === 2 && action.suit === turned.suit) throw new EngineError('ILLEGAL', 'au 2e tour on prend dans une autre couleur')
    // Complément : à partir du siège après le donneur, 2 au preneur (+ retourne), 3 aux autres.
    const hands = state.hands.map((h) => h.slice()) as Hands
    hands[seat].push(turned)
    let k = 0
    let s = nextSeat(state.dealer)
    for (let i = 0; i < 4; i++, s = nextSeat(s)) {
      const n = s === seat ? 2 : 3
      for (let j = 0; j < n; j++) hands[s].push(state.stock[k++])
    }
    return {
      ...state,
      phase: 'PLAYING',
      turn: nextSeat(state.dealer),
      hands,
      turnedCard: null,
      stock: [],
      taker: seat,
      trump: action.suit,
      bids: [...state.bids, { seat, action: 'TAKE', suit: action.suit, round }],
    }
  }
  if (action.type !== 'PASS') throw new EngineError('ILLEGAL', 'action inconnue')
  const bids = [...state.bids, { seat, action: 'PASS' as const, round }]
  const passesThisRound = bids.filter((b) => b.round === round).length
  if (passesThisRound < 4) return { ...state, bids, turn: nextSeat(seat) }
  if (round === 1) return { ...state, bids, phase: 'BIDDING_2', turn: nextSeat(state.dealer) }
  // Tout le monde a passé deux fois : redistribution par le donneur suivant.
  const redeals = state.redeals + 1
  const arrangement = [...state.hands.flat(), turned, ...state.stock].map(cardIndex)
  const seedBytes = new Uint8Array([...arrangement, 0xff, ...[24, 16, 8, 0].map((sh) => (redeals >>> sh) & 0xff)])
  return freshDeal(state.rules, shuffledDeck(sha256(seedBytes)), nextSeat(state.dealer), {
    dealNumber: state.dealNumber,
    score: state.score,
    reserve: state.reserve,
    lastDeal: state.lastDeal,
    history: state.history,
    redeals,
  })
}

function applyPlay(state: State, seat: Seat, card: Card): State {
  const trump = state.trump!
  const hand = state.hands[seat]
  if (!card || !hand.some((c) => sameCard(c, card))) throw new EngineError('ILLEGAL', `carte absente de la main`)
  const legal = legalCards(hand, state.currentTrick, trump, state.rules, seat)
  if (!legal.some((c) => sameCard(c, card))) throw new EngineError('ILLEGAL', `${cardId(card)} : il faut fournir, couper ou monter`)
  const played = hand.find((c) => sameCard(c, card))!
  const newHand = hand.filter((c) => !sameCard(c, card))
  const hands = setHand(state.hands, seat, newHand)

  // Belote / rebelote : détectée automatiquement.
  let belote = state.belote
  if (played.suit === trump && (played.rank === 'K' || played.rank === 'Q')) {
    const other = played.rank === 'K' ? 'Q' : 'K'
    if (belote.some((b) => b.seat === seat && b.kind === 'BELOTE')) belote = [...belote, { seat, kind: 'REBELOTE' }]
    else if (newHand.some((c) => c.suit === trump && c.rank === other)) belote = [...belote, { seat, kind: 'BELOTE' }]
  }

  const trick: Trick = {
    leader: state.currentTrick ? state.currentTrick.leader : seat,
    cards: [...(state.currentTrick ? state.currentTrick.cards : []), { seat, card: played }],
  }
  if (trick.cards.length < 4) return { ...state, hands, belote, currentTrick: trick, turn: nextSeat(seat) }

  const winner = trickWinner(trick, trump)
  const isLast = state.tricks.length === 7
  const done: Trick = { ...trick, winner, points: trickPoints(trick, trump) + (isLast ? 10 : 0) }
  const tricks = [...state.tricks, done]
  const next: State = { ...state, hands, belote, currentTrick: null, tricks, turn: winner }
  return isLast ? finishDeal(next) : next
}

// ─── Marque ──────────────────────────────────────────────────────────────────

/** Calcule le résultat d'une donne dont les 8 plis sont joués (ne touche pas au score cumulé). */
function computeResult(state: State): DealResult {
  const trump = state.trump!
  const taker = state.taker!
  const t = teamOf(taker)
  const d = (1 - t) as Team
  const cardPts: [number, number] = [0, 0]
  const tricksBy: [number, number] = [0, 0]
  for (const tr of state.tricks) {
    cardPts[teamOf(tr.winner!)] += tr.points!
    tricksBy[teamOf(tr.winner!)]++
  }
  const holder = state.belote.find((b) => b.kind === 'BELOTE')
  const beloteTeam: Team | null = holder ? teamOf(holder.seat) : null
  const bel = (team: Team) => (beloteTeam === team ? 20 : 0)
  const R = state.rules
  const scored: [number, number] = [0, 0]
  let outcome: DealResult['outcome']
  let reserve = state.reserve
  let dealWinner: Team | null

  const takerTotal = cardPts[t] + bel(t)
  const defTotal = cardPts[d] + bel(d)
  if (tricksBy[t] === 8) {
    outcome = 'CAPOT'
    scored[t] = R.capotValue + bel(t)
    scored[d] = bel(d)
    dealWinner = t
  } else if (tricksBy[d] === 8 || takerTotal < defTotal) {
    outcome = 'DEDANS'
    const base = tricksBy[d] === 8 ? R.capotValue : 162
    const keep = beloteTeam === t && R.beloteInviolable
    scored[d] = base + bel(d) + (beloteTeam === t && !keep ? 20 : 0)
    scored[t] = keep ? 20 : 0
    dealWinner = d
  } else if (takerTotal > defTotal) {
    outcome = 'MADE'
    scored[t] = takerTotal
    scored[d] = defTotal
    dealWinner = t
  } else {
    outcome = 'LITIGE'
    scored[d] = defTotal
    const keep = beloteTeam === t && R.beloteInviolable
    scored[t] = keep ? 20 : 0
    reserve += keep ? cardPts[t] : takerTotal
    dealWinner = null
  }
  if (dealWinner !== null && reserve > 0) {
    scored[dealWinner] += reserve
    reserve = 0
  }
  return { taker, trump, cardPoints: cardPts, beloteTeam, scored, outcome, reserve }
}

function finishDeal(state: State): State {
  const result = computeResult(state)
  const total: [number, number] = [state.score[0] + result.scored[0], state.score[1] + result.scored[1]]
  const target = state.rules.targetScore
  let winner: Team | null = null
  if ((total[0] >= target || total[1] >= target) && total[0] !== total[1]) winner = total[0] > total[1] ? 0 : 1
  return {
    ...state,
    phase: winner === null ? 'DEAL_OVER' : 'GAME_OVER',
    turn: null,
    score: total,
    reserve: result.reserve,
    lastDeal: result,
    history: [...state.history, result],
    winner,
  }
}

/** Score d'une donne terminée (déjà présent dans state.lastDeal après le dernier pli). */
export function score(state: State): DealResult {
  if ((state.phase !== 'DEAL_OVER' && state.phase !== 'GAME_OVER') || !state.lastDeal) throw new EngineError('WRONG_PHASE', 'la donne n’est pas terminée')
  return state.lastDeal
}

// ─── Vue joueur ──────────────────────────────────────────────────────────────

const BASE_SUIT_ORDER: Suit[] = ['S', 'H', 'C', 'D']

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs]
  const out: T[][] = []
  xs.forEach((x, i) => {
    for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) out.push([x, ...p])
  })
  return out
}

/**
 * Trie une main pour l'affichage : couleurs alternées rouge/noir autant que possible,
 * atout à droite une fois connu, du plus fort au plus faible dans chaque couleur.
 */
const suitOrderCache = new Map<string, Suit[]>()
function displaySuitOrder(present: Suit[], trump: Suit | null): Suit[] {
  const key = present.join('') + (trump ?? '-')
  const hit = suitOrderCache.get(key)
  if (hit) return hit
  const others = present.filter((s) => s !== trump)
  const tail = trump && present.includes(trump) ? [trump] : []
  let best: Suit[] = [...others, ...tail]
  let bestCost = Infinity
  for (const p of permutations(others)) {
    const order = [...p, ...tail]
    let cost = 0
    for (let i = 1; i < order.length; i++) if (RED[order[i]] === RED[order[i - 1]]) cost++
    if (cost < bestCost) {
      bestCost = cost
      best = order
    }
  }
  suitOrderCache.set(key, best)
  return best
}

export function sortHand(hand: readonly Card[], trump: Suit | null): Card[] {
  const present = BASE_SUIT_ORDER.filter((s) => hand.some((c) => c.suit === s))
  const best = displaySuitOrder(present, trump)
  return hand
    .slice()
    .sort((a, b) => best.indexOf(a.suit) - best.indexOf(b.suit) || cardStrength(b, trump) - cardStrength(a, trump))
}

export function viewFor(state: State, seat: Seat | 'spectator'): PlayerView {
  const tricksWon: [number, number] = [0, 0]
  for (const tr of state.tricks) tricksWon[teamOf(tr.winner!)]++
  return {
    seat,
    rules: state.rules,
    dealNumber: state.dealNumber,
    dealer: state.dealer,
    phase: state.phase,
    turn: state.turn,
    hand: seat === 'spectator' ? [] : sortHand(state.hands[seat], state.trump),
    handCounts: state.hands.map((h) => h.length) as PlayerView['handCounts'],
    turnedCard: state.turnedCard,
    taker: state.taker,
    trump: state.trump,
    bids: state.bids,
    currentTrick: state.currentTrick,
    lastTrick: state.tricks.length ? state.tricks[state.tricks.length - 1] : null,
    tricksWon,
    belote: state.belote,
    score: state.score,
    reserve: state.reserve,
    lastDeal: state.lastDeal,
    winner: state.winner,
    legal: seat === 'spectator' ? [] : legalActions(state, seat),
    tricks: state.tricks,
  }
}

// ─── Relecture ───────────────────────────────────────────────────────────────

/** Rejoue une partie depuis sa graine de partie et ses actions (voir conventions en tête de fichier). */
export function replay(rules: Rules, seed: Uint8Array, dealer: Seat, actions: Action[]): State {
  let state = initialState(rules, seed, dealer)
  for (const a of actions) {
    if (state.phase === 'DEAL_OVER') state = nextDeal(state, dealSeed(seed, state.dealNumber + 1))
    state = apply(state, a)
  }
  return state
}

/** Internes exposés pour les tests (non contractuels). */
export const _internal = { dealFromDeck, computeResult }
