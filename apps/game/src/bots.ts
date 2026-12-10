import { chooseAction } from '@rebelote/bots'
import { apply, legalActions, viewFor, type Action, type Seat, type State } from '@rebelote/engine'
import type { BotLevel } from '@rebelote/shared'

/**
 * Coup d'un bot pour `seat` : chooseAction sur SA vue (jamais l'état complet),
 * revalidé par le moteur. Filet : si le bot se trompe ou plante, première
 * action légale (et on le journalise : c'est un bug de bot à corriger).
 */
export function botAction(state: State, seat: Seat, level: BotLevel): Action {
  try {
    const a = chooseAction(viewFor(state, seat), level)
    if (a && a.seat === seat) {
      apply(state, a)
      return a
    }
    console.error(`[bot] ${level} siège ${seat} : action invalide`, a)
  } catch (e) {
    console.error(`[bot] ${level} siège ${seat} : erreur`, e)
  }
  const legal = legalActions(state, seat)
  if (!legal.length) throw new Error(`aucune action légale pour le siège ${seat}`)
  return legal[0]
}
