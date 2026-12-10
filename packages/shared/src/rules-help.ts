/**
 * Aides d'affichage autour des règles (côté client). Le serveur reste seul
 * juge : ces fonctions n'expliquent que ce que `view.legal` interdit déjà.
 */
import type { Card, PlayerView, Rank, Suit } from '@rebelote/engine'

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' }
export const SUIT_NAME: Record<Suit, string> = { S: 'pique', H: 'cœur', D: 'carreau', C: 'trèfle' }
/** Indices français : Valet, Dame, Roi, As. */
export const RANK_LABEL: Record<Rank, string> = { '7': '7', '8': '8', '9': '9', '10': '10', J: 'V', Q: 'D', K: 'R', A: 'A' }
export const RANK_NAME: Record<Rank, string> = { '7': 'sept', '8': 'huit', '9': 'neuf', '10': 'dix', J: 'valet', Q: 'dame', K: 'roi', A: 'as' }

export const cardLabel = (c: Card) => `${RANK_LABEL[c.rank]}${SUIT_SYMBOL[c.suit]}`
export const cardName = (c: Card) => `${RANK_NAME[c.rank]} de ${SUIT_NAME[c.suit]}`

const TRUMP_ORDER: Rank[] = ['7', '8', 'Q', 'K', '10', 'A', '9', 'J']
export const trumpStrength = (r: Rank) => TRUMP_ORDER.indexOf(r)

export function isLegalPlay(view: PlayerView, card: Card): boolean {
  return view.legal.some((a) => a.type === 'PLAY' && a.card.rank === card.rank && a.card.suit === card.suit)
}

/** Pourquoi cette carte est grisée (phrase courte), ou null si elle est jouable. */
export function explainIllegal(view: PlayerView, card: Card): string | null {
  if (view.phase !== 'PLAYING') return 'On n’en est pas encore là : ce sont les enchères.'
  if (view.seat === 'spectator' || view.turn !== view.seat) return 'Patience, ce n’est pas ton tour.'
  if (isLegalPlay(view, card)) return null
  const trick = view.currentTrick
  const trump = view.trump
  if (!trick || trick.cards.length === 0 || !trump) return 'Cette carte n’est pas jouable maintenant.'
  const led = trick.cards[0].card.suit
  const hand = view.hand
  const hasLed = hand.some((c) => c.suit === led)
  if (hasLed && card.suit !== led) return `Tu dois fournir ${SUIT_SYMBOL[led]}`
  if (led === trump && card.suit === trump) return 'Tu dois monter à l’atout'
  const hasTrump = hand.some((c) => c.suit === trump)
  if (!hasLed && hasTrump && card.suit !== trump) return `Tu dois couper ${SUIT_SYMBOL[trump]}`
  if (!hasLed && card.suit === trump) return 'Tu dois surcouper (monter à l’atout)'
  return 'Cette carte n’est pas jouable maintenant.'
}
