/** Valeurs et ordres des cartes (handover §4.2). Pur. */
import type { Card, Rank, Suit, Trick, Seat } from './types'

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C']
export const RANKS: readonly Rank[] = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A']
export const RED: Record<Suit, boolean> = { S: false, H: true, D: true, C: false }

const TRUMP_ORDER: Record<Rank, number> = { J: 8, '9': 7, A: 6, '10': 5, K: 4, Q: 3, '8': 2, '7': 1 }
const PLAIN_ORDER: Record<Rank, number> = { A: 8, '10': 7, K: 6, Q: 5, J: 4, '9': 3, '8': 2, '7': 1 }
const TRUMP_POINTS: Record<Rank, number> = { J: 20, '9': 14, A: 11, '10': 10, K: 4, Q: 3, '8': 0, '7': 0 }
const PLAIN_POINTS: Record<Rank, number> = { A: 11, '10': 10, K: 4, Q: 3, J: 2, '9': 0, '8': 0, '7': 0 }

/** Points de la carte selon l'atout. */
export const cardPoints = (c: Card, trump: Suit | null): number => (c.suit === trump ? TRUMP_POINTS : PLAIN_POINTS)[c.rank]
/** Force de la carte DANS SA COULEUR (1..8), ordre atout si c'est l'atout. */
export const cardStrength = (c: Card, trump: Suit | null): number => (c.suit === trump ? TRUMP_ORDER : PLAIN_ORDER)[c.rank]

/** Paquet de 32 cartes dans un ordre canonique (S,H,D,C × 7..A). */
export function fullDeck(): Card[] {
  const d: Card[] = []
  for (const suit of SUITS) for (const rank of RANKS) d.push({ suit, rank })
  return d
}

/** Index 0..31 d'une carte dans le paquet canonique. */
export const cardIndex = (c: Card): number => SUITS.indexOf(c.suit) * 8 + RANKS.indexOf(c.rank)

/** Indice (dans `cards`) de la carte qui remporte le pli tel qu'il est. */
export function winningIndex(cards: readonly { card: Card }[], trump: Suit): number {
  const led = cards[0].card.suit
  let best = 0
  for (let i = 1; i < cards.length; i++) {
    const c = cards[i].card, b = cards[best].card
    if (c.suit === b.suit) {
      if (cardStrength(c, trump) > cardStrength(b, trump)) best = i
    } else if (c.suit === trump) best = i // b n'est pas de l'atout
    else if (b.suit !== trump && b.suit !== led && c.suit === led) best = i // impossible en pratique
  }
  return best
}

/** Siège qui remporte (ou mène) le pli. */
export const trickWinner = (trick: Pick<Trick, 'cards'>, trump: Suit): Seat => trick.cards[winningIndex(trick.cards, trump)].seat

/** Points de cartes d'un pli (sans la der). */
export const trickPoints = (trick: Pick<Trick, 'cards'>, trump: Suit): number => trick.cards.reduce((s, x) => s + cardPoints(x.card, trump), 0)
