import type { MatchMode } from './config'

/**
 * Contrôles de vraisemblance d'un score (handover §6). Pur.
 * - `errors` : refus net (négatif, nul impossible…).
 * - `warnings` : « Vous êtes sûrs ? » — bloquant côté UI tant que l'équipe
 *   ne confirme pas, mais jamais un refus serveur (le bar a toujours raison).
 *
 * Belote classique : une donne vaut 162 points (182 avec belote, 252 capot,
 * 272 capot + belote). Plancher toléré à 160/donne : beaucoup de bars
 * arrondissent les scores à la dizaine (81+81 → 80+80).
 */

export const POINTS_PER_DONNE_MIN = 160
export const POINTS_PER_DONNE_MAX = 272

export type ScoreRules = {
  mode: MatchMode
  donnes: number
  target: number
  /** Tableau final : nul interdit. */
  knockout: boolean
}

export type ScoreCheck = { errors: string[]; warnings: string[] }

export function checkScore(scoreA: number, scoreB: number, rules: ScoreRules): ScoreCheck {
  const errors: string[] = []
  const warnings: string[] = []
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB)) errors.push('Les scores doivent être des nombres entiers.')
  if (scoreA < 0 || scoreB < 0) errors.push('Un score ne peut pas être négatif.')
  if (scoreA > 99999 || scoreB > 99999) errors.push('Score trop grand.')
  if (errors.length) return { errors, warnings }

  if (scoreA === scoreB) {
    if (rules.knockout) errors.push('Pas de nul en tableau final : jouez une donne de plus et encodez le total.')
    else if (rules.mode === 'TARGET') errors.push('En partie aux points, il faut un gagnant.')
  }

  const total = scoreA + scoreB
  if (rules.mode === 'DONNES') {
    const min = POINTS_PER_DONNE_MIN * rules.donnes
    const max = POINTS_PER_DONNE_MAX * rules.donnes
    // En tableau, une donne de départage peut s'ajouter.
    const maxWithExtra = rules.knockout ? max + POINTS_PER_DONNE_MAX : max
    if (total < min) warnings.push(`Total ${total} : en ${rules.donnes} donnes on attend au moins ${min} points.`)
    if (total > maxWithExtra) warnings.push(`Total ${total} : en ${rules.donnes} donnes c'est ${maxWithExtra} points maximum.`)
  } else {
    const hi = Math.max(scoreA, scoreB)
    const lo = Math.min(scoreA, scoreB)
    if (hi < rules.target) warnings.push(`Le gagnant n'a pas atteint ${rules.target} points.`)
    if (lo >= rules.target) warnings.push(`Les deux équipes ont passé ${rules.target} : c'est bien le plus haut score qui gagne ?`)
    if (hi > rules.target + POINTS_PER_DONNE_MAX) warnings.push(`${hi} points : ça dépasse la cible de plus d'une donne.`)
  }
  return { errors, warnings }
}

/** Score attribué en cas de forfait (handover §5.7), vainqueur en premier. */
export function forfeitScore(rules: ScoreRules, marginCap: number | null): [number, number] {
  let win = rules.mode === 'TARGET' ? rules.target : 162 * rules.donnes
  if (marginCap && marginCap > 0) win = Math.min(win, marginCap)
  return [win, 0]
}
