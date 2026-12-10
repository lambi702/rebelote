/**
 * Bots heuristiques « Les Habitués du Café » (handover §7.1–7.2, niveau 1).
 *
 * PURS : `chooseAction` ne reçoit que la PlayerView du siège (aucune carte cachée, pas de triche)
 * et une source de hasard optionnelle. Aucune I/O.
 *
 *  - ginette : aléatoire légal + 2 règles (ne prend qu'avec valet ET 9 ; si le partenaire
 *    tient le pli, elle se défausse de sa plus petite carte).
 *  - dede    : heuristiques sans mémoire ; prend dès qu'il a le valet.
 *  - josiane : heuristiques + comptage des cartes tombées (plis de la donne via view.tricks),
 *    chicanes déduites, enchères prudentes.
 */
import {
  SUITS, cardPoints, cardStrength, fullDeck, sameCard, teamOf, trickWinner,
  type Action, type Card, type PlayerView, type Seat, type Suit, type Trick,
} from '@rebelote/engine'

export type BotLevel = 'ginette' | 'dede' | 'josiane'
export type BotRng = () => number

export const BOTS: Record<BotLevel, { name: string; style: string }> = {
  ginette: { name: 'Mémé Ginette', style: 'gentille, oublie l’atout' },
  dede: { name: 'Dédé du comptoir', style: 'prend trop souvent, « j’ai le valet, j’y vais »' },
  josiane: { name: 'Josiane', style: 'prudente, compte les cartes, défense solide' },
}

const key = (c: Card) => c.rank + c.suit
const pick = <T>(xs: readonly T[], rng: BotRng): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))]
const minBy = <T>(xs: readonly T[], f: (x: T) => number): T => xs.reduce((a, b) => (f(b) < f(a) ? b : a))
const maxBy = <T>(xs: readonly T[], f: (x: T) => number): T => xs.reduce((a, b) => (f(b) > f(a) ? b : a))

/** Choisit une action légale pour la vue donnée. Lève une erreur si ce n'est pas le tour du siège. */
export function chooseAction(view: PlayerView, level: BotLevel, rng: BotRng = Math.random): Action {
  return chooseActionWith(view, level, level, rng)
}

/** Variante : enchères d'un niveau, jeu de la carte d'un autre (expérimentation, réglage). */
export function chooseActionWith(view: PlayerView, bidLevel: BotLevel, playLevel: BotLevel, rng: BotRng = Math.random): Action {
  if (view.legal.length === 0) throw new Error('chooseAction : aucune action légale (pas le tour de ce siège ?)')
  if (view.legal.length === 1) return view.legal[0]
  const a = view.phase === 'PLAYING' ? choosePlay(view, playLevel, rng) : chooseBid(view, bidLevel, rng)
  // Filet de sécurité : on ne renvoie jamais autre chose qu'une action de view.legal.
  return view.legal.find((l) => sameAction(l, a)) ?? view.legal[0]
}

const sameAction = (a: Action, b: Action) =>
  a.type === b.type && a.seat === b.seat && (a.type !== 'TAKE' || a.suit === (b as typeof a).suit) && (a.type !== 'PLAY' || sameCard(a.card, (b as typeof a).card))

// ─── Enchères ────────────────────────────────────────────────────────────────

/** Valeur d'une main (6 cartes connues au 1er tour : 5 + retourne) avec `suit` à l'atout. */
export function handValue(cards: readonly Card[], suit: Suit): number {
  let v = 0
  const trumps = cards.filter((c) => c.suit === suit)
  for (const c of trumps) v += ({ J: 3.5, '9': 2.5, A: 1.2, '10': 1, K: 0.6, Q: 0.6, '8': 0.5, '7': 0.5 } as const)[c.rank]
  if (trumps.some((c) => c.rank === 'K') && trumps.some((c) => c.rank === 'Q')) v += 1
  for (const s of SUITS) {
    if (s === suit) continue
    const side = cards.filter((c) => c.suit === s)
    const hasA = side.some((c) => c.rank === 'A')
    if (hasA) v += 1.2
    if (side.some((c) => c.rank === '10')) v += hasA ? 0.6 : side.length >= 2 ? 0.2 : -0.2
    if (side.length === 0 && trumps.length >= 2) v += 0.4 // chicane : on coupera
  }
  return v
}

function chooseBid(view: PlayerView, level: BotLevel, rng: BotRng): Action {
  const seat = view.seat as Seat
  const pass: Action = { type: 'PASS', seat }
  const turned = view.turnedCard!
  const round1 = view.phase === 'BIDDING_1'
  const candidates: Suit[] = round1 ? [turned.suit] : SUITS.filter((s) => s !== turned.suit)
  const cardsFor = (s: Suit) => (round1 || s === turned.suit ? [...view.hand, turned] : view.hand)
  const has = (s: Suit, r: Card['rank']) => cardsFor(s).some((c) => c.suit === s && c.rank === r)
  const count = (s: Suit) => cardsFor(s).filter((c) => c.suit === s).length
  // La retourne part chez le preneur : au 1er tour, si un adversaire prend, il l'a.
  const partnerIsDealer = (view.dealer + 2) % 4 === seat
  const take = (suit: Suit): Action => ({ type: 'TAKE', seat, suit })

  if (level === 'ginette') {
    const ok = candidates.filter((s) => has(s, 'J') && has(s, '9'))
    return ok.length ? take(pick(ok, rng)) : pass
  }
  if (level === 'dede') {
    // « J'ai le valet, j'y vais. »
    const withJ = candidates.filter((s) => has(s, 'J'))
    if (withJ.length) return take(maxBy(withJ, (s) => handValue(cardsFor(s), s)))
    const best = maxBy(candidates, (s) => handValue(cardsFor(s), s))
    return handValue(cardsFor(best), best) >= 6 ? take(best) : pass
  }
  // Josiane : prudente.
  const best = maxBy(candidates, (s) => handValue(cardsFor(s), s))
  const v = handValue(cardsFor(best), best)
  const hasJ = has(best, 'J'), has9 = has(best, '9')
  let threshold = round1 ? 5 : 5.5 // réglé par duels contre Dédé (scripts/duel.ts)
  if (round1 && partnerIsDealer && turned.rank === 'J') threshold -= 0.8 // le valet retourné reste dans le camp
  if (round1 && view.dealer === seat) threshold -= 0.3 // on parle en dernier
  if (!hasJ && !(has9 && count(best) >= 3)) return pass
  return v >= threshold ? take(best) : pass
}

// ─── Jeu de la carte ─────────────────────────────────────────────────────────

type Ctx = {
  me: Seat
  trump: Suit
  hand: Card[]
  legal: Card[]
  trick: Trick | null
  pos: number // nombre de cartes déjà posées dans le pli
  attacking: boolean // mon équipe a pris
  isTaker: boolean
  counting: boolean
  /** Cartes ni vues ni en main (counting seulement ; sinon tout sauf le pli en cours et ma main). */
  unseen: Set<string>
  /** voids[seat] = couleurs où ce siège a montré qu'il n'en a plus. */
  voids: Set<Suit>[]
}

function buildCtx(view: PlayerView, counting: boolean): Ctx {
  const me = view.seat as Seat
  const trump = view.trump!
  const trick = view.currentTrick && view.currentTrick.cards.length ? view.currentTrick : null
  const played: Trick[] = counting ? [...(view.tricks ?? (view.lastTrick ? [view.lastTrick] : [])), ...(trick ? [trick] : [])] : trick ? [trick] : []
  const gone = new Set<string>()
  for (const t of played) for (const x of t.cards) gone.add(key(x.card))
  for (const c of view.hand) gone.add(key(c))
  const unseen = new Set(fullDeck().map(key).filter((k) => !gone.has(k)))
  const voids: Set<Suit>[] = [new Set(), new Set(), new Set(), new Set()]
  if (counting) {
    for (const t of played) {
      const led = t.cards[0].card.suit
      for (let i = 1; i < t.cards.length; i++) {
        const { seat, card } = t.cards[i]
        if (card.suit !== led) {
          voids[seat].add(led)
          // N'a pas coupé alors que l'adversaire tenait le pli → plus d'atout.
          if (led !== trump && card.suit !== trump && teamOf(trickWinner({ cards: t.cards.slice(0, i) }, trump)) !== teamOf(seat)) voids[seat].add(trump)
        }
      }
    }
  }
  const legal = view.legal.map((a) => (a as Extract<Action, { type: 'PLAY' }>).card)
  return {
    me, trump, hand: view.hand, legal, trick, pos: trick ? trick.cards.length : 0,
    attacking: teamOf(view.taker!) === teamOf(me), isTaker: view.taker === me, counting, unseen, voids,
  }
}

const unseenOfSuit = (ctx: Ctx, s: Suit) => [...ctx.unseen].filter((k) => k.endsWith(s)).length
/** Aucune carte non vue plus forte dans la même couleur. */
function isMaster(ctx: Ctx, c: Card): boolean {
  for (const k of ctx.unseen) {
    if (!k.endsWith(c.suit)) continue
    const other: Card = { suit: c.suit, rank: k.slice(0, -1) as Card['rank'] }
    if (cardStrength(other, ctx.trump) > cardStrength(c, ctx.trump)) return false
  }
  return true
}
const wins = (ctx: Ctx, c: Card): boolean => !ctx.trick || trickWinner({ cards: [...ctx.trick.cards, { seat: ctx.me, card: c }] }, ctx.trump) === ctx.me
/** Valeur « coût » d'une carte qu'on lâche : points + force (les gros atouts sont précieux). */
const cost = (ctx: Ctx, c: Card) => cardPoints(c, ctx.trump) + (c.suit === ctx.trump ? 6 + cardStrength(c, ctx.trump) * 2 : cardStrength(c, ctx.trump) * 0.1)

function choosePlay(view: PlayerView, level: BotLevel, rng: BotRng): Action {
  const seat = view.seat as Seat
  const play = (card: Card): Action => ({ type: 'PLAY', seat, card })
  if (level === 'ginette') {
    const ctx = buildCtx(view, false)
    if (ctx.trick && teamOf(trickWinner(ctx.trick, ctx.trump)) === teamOf(seat)) return play(minBy(ctx.legal, (c) => cost(ctx, c)))
    return play(pick(ctx.legal, rng))
  }
  const ctx = buildCtx(view, level === 'josiane')
  return play(ctx.pos === 0 ? lead(ctx) : follow(ctx))
}

function lead(ctx: Ctx): Card {
  const { trump, legal } = ctx
  const myTrumps = legal.filter((c) => c.suit === trump)
  const outTrumps = ctx.counting ? unseenOfSuit(ctx, trump) : 8 - myTrumps.length // Dédé ne compte pas
  const partner = ((ctx.me + 2) % 4) as Seat
  const opps = [((ctx.me + 1) % 4) as Seat, ((ctx.me + 3) % 4) as Seat]
  const oppsOutOfTrump = ctx.counting && opps.every((o) => ctx.voids[o].has(trump))

  // 1. Preneur (ou partenaire du preneur bien armé) : faire tomber les atouts.
  if (ctx.attacking && myTrumps.length && outTrumps > 0 && !oppsOutOfTrump) {
    const top = maxBy(myTrumps, (c) => cardStrength(c, trump))
    const majority = myTrumps.length >= outTrumps || (ctx.isTaker && myTrumps.length >= 3)
    if (ctx.isTaker && (majority || isMaster(ctx, top))) {
      if (isMaster(ctx, top) || !ctx.counting) return ctx.counting || top.rank === 'J' ? top : minBy(myTrumps, (c) => cardStrength(c, trump))
      return minBy(myTrumps, (c) => cardStrength(c, trump)) // on fait sortir le maître adverse avec un petit
    }
    if (!ctx.isTaker && ctx.counting && isMaster(ctx, top) && myTrumps.length >= 2) return top
  }

  // 2. Encaisser les cartes maîtresses hors atout (as, puis 10 quand l'as est tombé).
  const side = legal.filter((c) => c.suit !== trump)
  const safeSuit = (s: Suit) => {
    if (!ctx.counting) return true
    // Ne pas tendre une couleur où un adversaire est chicane alors qu'il peut encore couper.
    if (unseenOfSuit(ctx, trump) === 0) return true
    return !opps.some((o) => ctx.voids[o].has(s) && !ctx.voids[o].has(trump))
  }
  const masters = side.filter((c) => (ctx.counting ? isMaster(ctx, c) : c.rank === 'A') && safeSuit(c.suit))
  if (masters.length) return maxBy(masters, (c) => cardPoints(c, trump))

  // 3. Défense : jouer dans une couleur où le partenaire coupe, sinon petit dans une couleur longue.
  if (ctx.counting && !ctx.attacking) {
    const cut = side.filter((c) => ctx.voids[partner].has(c.suit) && !ctx.voids[partner].has(trump) && safeSuit(c.suit))
    if (cut.length) return minBy(cut, (c) => cost(ctx, c))
  }
  // Petite carte, en évitant de dégarnir un 10 sec ou d'entamer atout en défense.
  const pool = side.length ? side : legal
  const score = (c: Card) => {
    const suitLen = ctx.hand.filter((x) => x.suit === c.suit).length
    let s = cost(ctx, c)
    if (c.rank === '10' && c.suit !== trump) s += 8
    if (c.suit !== trump && ctx.hand.some((x) => x.suit === c.suit && x.rank === '10') && suitLen <= 2) s += 6
    if (!safeSuit(c.suit)) s += 5
    s -= suitLen * 0.3
    return s
  }
  return minBy(pool, score)
}

function follow(ctx: Ctx): Card {
  const { trump, legal, trick } = ctx
  const cur = trick!
  const winner = trickWinner(cur, trump)
  const partnerWinning = teamOf(winner) === teamOf(ctx.me)
  const last = ctx.pos === 3
  const winners = legal.filter((c) => wins(ctx, c))
  const led = cur.cards[0].card.suit
  const pointsOnTable = cur.cards.reduce((s, x) => s + cardPoints(x.card, trump), 0)

  if (partnerWinning) {
    const winCard = cur.cards.find((x) => x.seat === winner)!.card
    let safe = last
    if (!safe) {
      if (ctx.counting) {
        // Plus personne derrière ne peut battre la carte du partenaire ?
        const behind: Seat[] = ctx.pos === 2 ? [((ctx.me + 1) % 4) as Seat] : [] // le partenaire ne peut mener qu'à partir de la 3e place
        const master = isMaster(ctx, winCard)
        const trumpRisk = winCard.suit !== trump && unseenOfSuit(ctx, trump) > 0 && behind.some((s) => ctx.voids[s].has(led) || unseenOfSuit(ctx, led) === 0)
        safe = master && !trumpRisk
      } else safe = (winCard.suit === trump && winCard.rank === 'J') || (winCard.suit === led && winCard.rank === 'A' && ctx.pos === 2)
    }
    if (safe) {
      // Charger : la plus grosse carte hors atout (sans brûler une carte maîtresse qu'on pourrait encaisser).
      const side = legal.filter((c) => c.suit !== trump)
      if (side.length) {
        const keep = (c: Card) => (ctx.counting ? isMaster(ctx, c) && c.suit !== led : c.rank === 'A' && c.suit !== led)
        const give = side.filter((c) => !keep(c))
        return maxBy(give.length ? give : side, (c) => cardPoints(c, trump) - cardStrength(c, trump) * 0.01)
      }
      return minBy(legal, (c) => cost(ctx, c))
    }
    return minBy(legal, (c) => cost(ctx, c))
  }

  // L'adversaire tient le pli.
  if (winners.length) {
    if (last) {
      // Dernier : gagner au moindre coût en atout, ou avec la plus grosse carte de la couleur.
      const sideWin = winners.filter((c) => c.suit !== trump)
      if (sideWin.length) return maxBy(sideWin, (c) => cardPoints(c, trump))
      if (pointsOnTable === 0 && ctx.counting && legal.some((c) => !winners.includes(c))) return minBy(legal, (c) => cost(ctx, c))
      return minBy(winners, (c) => cardStrength(c, trump))
    }
    const sideWin = winners.filter((c) => c.suit !== trump)
    if (sideWin.length) {
      // En 2e/3e position : jouer une carte qui tiendra (maîtresse), sinon ne pas gaspiller.
      const solid = sideWin.filter((c) => (ctx.counting ? isMaster(ctx, c) : c.rank === 'A'))
      if (solid.length) return maxBy(solid, (c) => cardPoints(c, trump))
      if (!ctx.counting) return maxBy(sideWin, (c) => cardStrength(c, trump))
      return minBy(legal, (c) => cost(ctx, c))
    }
    // Couper : le plus petit atout qui gagne (ou le maître si un adversaire peut surcouper).
    if (ctx.counting && pointsOnTable < 4 && legal.some((c) => !winners.includes(c)) && !ctx.attacking) return minBy(legal, (c) => cost(ctx, c))
    return minBy(winners, (c) => cardStrength(c, trump))
  }
  // Ni fournir pour gagner ni couper utilement : se défausser petit.
  const score = (c: Card) => {
    let s = cost(ctx, c)
    if (ctx.counting && c.suit !== trump && isMaster(ctx, c)) s += 10 // garder ses maîtresses
    if (c.suit !== trump && c.rank === '10' && ctx.hand.filter((x) => x.suit === c.suit).length > 1) s += 5
    return s
  }
  return minBy(legal, score)
}

/** PRNG seedé (mulberry32) pratique pour les tests et la simulation. */
export function seededRng(seed: number): BotRng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
