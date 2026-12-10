/**
 * Surface publique du moteur (handover v2 §4.1). Signatures FIGÉES.
 * Implémentation : agent « moteur ». En attendant, ces fonctions lèvent
 * NOT_IMPLEMENTED ; le serveur de jeu et l'UI codent contre ces signatures.
 */
import type { Action, Card, CardId, DealResult, PlayerView, Rules, Seat, State, Team, EngineErrorCode } from './types'

export * from './types'

export class EngineError extends Error {
  constructor(public code: EngineErrorCode, message: string) {
    super(message)
  }
}

const todo = (name: string): never => {
  throw new Error(`NOT_IMPLEMENTED: ${name}`)
}

/** Nouvelle partie : distribue la 1re donne (3 + 2, retourne) à partir de la graine. */
export function initialState(rules: Rules, seed: Uint8Array, dealer: Seat): State {
  return todo('initialState')
}

/** Passe à la donne suivante (DEAL_OVER → BIDDING_1), donneur suivant, nouvelle graine. */
export function nextDeal(state: State, seed: Uint8Array): State {
  return todo('nextDeal')
}

export function legalActions(state: State, seat: Seat): Action[] {
  return todo('legalActions')
}

/** Applique une action. Lève EngineError si illégale. Ne modifie jamais `state` (retourne un nouvel objet). */
export function apply(state: State, action: Action): State {
  return todo('apply')
}

export function viewFor(state: State, seat: Seat | 'spectator'): PlayerView {
  return todo('viewFor')
}

/** Score d'une donne terminée (déjà présent dans state.lastDeal après le dernier pli). */
export function score(state: State): DealResult {
  return todo('score')
}

/** Rejoue une partie depuis sa graine de départ et ses actions (les graines de donnes suivantes sont dérivées). */
export function replay(rules: Rules, seed: Uint8Array, dealer: Seat, actions: Action[]): State {
  return todo('replay')
}

/** Dérive la graine de la donne n à partir de la graine de partie (sha256(seed || n)) — utilisé par replay et le serveur. */
export function dealSeed(gameSeed: Uint8Array, dealNumber: number): Uint8Array {
  return todo('dealSeed')
}

export const teamOf = (seat: Seat): Team => (seat % 2) as Team
export const nextSeat = (seat: Seat): Seat => ((seat + 1) % 4) as Seat
export const cardId = (c: Card): CardId => `${c.rank}${c.suit}`
export const parseCardId = (id: CardId): Card => ({ rank: id.slice(0, -1) as Card['rank'], suit: id.slice(-1) as Card['suit'] })
export const sameCard = (a: Card, b: Card) => a.rank === b.rank && a.suit === b.suit
