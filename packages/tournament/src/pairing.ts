import { pairKey } from './ranking'

/**
 * Appariement « fenêtre glissante » de la Mêlée (handover §5.3).
 *
 * Variante du système suisse : on apparie par voisinage de rang. Glouton
 * depuis le haut du classement + retour arrière, la fenêtre W s'élargit si
 * aucune solution n'existe, et en dernier recours on autorise des revanches
 * (en en minimisant le nombre). Pur et déterministe : même entrée → mêmes
 * paires, indispensable pour prévisualiser puis publier.
 *
 * Les sous-ensembles déjà prouvés impossibles sont mémorisés : le retour
 * arrière ne réexplore jamais deux fois la même impasse.
 */

export type PairingInput = {
  /** Doublettes ACTIVES, de la mieux classée à la moins bien classée. */
  order: string[]
  /** Paires déjà jouées (clés `pairKey`). */
  played: Set<string>
  /** Nombre d'exempts déjà reçus par doublette. */
  byeCounts?: Map<string, number>
  window: number
  /** Garde-fou par tentative (nœuds explorés) avant de passer à W+1. */
  nodeLimit?: number
}

export type Pair = { a: string; b: string; isRematch: boolean; rankGap: number }

export type PairingResult = {
  /** Dans l'ordre des tables : la paire la mieux classée d'abord (table 1). */
  pairs: Pair[]
  bye: string | null
  /** Fenêtre finalement nécessaire (≥ W demandé). */
  windowUsed: number
  rematches: number
}

class NodeLimit extends Error {}

export function chooseBye(order: string[], byeCounts: Map<string, number> = new Map()): string | null {
  if (order.length % 2 === 0) return null
  // La plus BASSE au classement parmi celles qui ont reçu le moins d'exempts.
  const min = Math.min(...order.map((id) => byeCounts.get(id) ?? 0))
  for (let i = order.length - 1; i >= 0; i--) {
    if ((byeCounts.get(order[i]) ?? 0) === min) return order[i]
  }
  return order[order.length - 1]
}

export function pairRound(input: PairingInput): PairingResult {
  const nodeLimit = input.nodeLimit ?? 200_000
  const bye = chooseBye(input.order, input.byeCounts)
  const rank = new Map(input.order.map((id, i) => [id, i]))
  const pool = input.order.filter((id) => id !== bye)
  const idx = pool.map((id) => rank.get(id)!)
  const idOf = new Map(pool.map((id) => [rank.get(id)!, id]))
  const played = (x: number, y: number) => input.played.has(pairKey(idOf.get(x)!, idOf.get(y)!))
  const n = input.order.length

  const build = (raw: Array<[number, number]>, windowUsed: number): PairingResult => {
    const pairs = raw.map(([x, y]) => ({ a: idOf.get(x)!, b: idOf.get(y)!, isRematch: played(x, y), rankGap: Math.abs(x - y) }))
    return { pairs, bye, windowUsed, rematches: pairs.filter((p) => p.isRematch).length }
  }

  if (pool.length === 0) return { pairs: [], bye, windowUsed: input.window, rematches: 0 }

  const attempt = (w: number, rematchBudget: number): Array<[number, number]> | null => {
    const failed = new Set<string>()
    let nodes = 0
    const search = (remaining: number[], budget: number): Array<[number, number]> | null => {
      if (remaining.length === 0) return []
      const key = `${budget}#${remaining.join(',')}`
      if (failed.has(key)) return null
      if (++nodes > nodeLimit) throw new NodeLimit()
      const t = remaining[0]
      const fresh: number[] = []
      const repeats: number[] = []
      for (let k = 1; k < remaining.length; k++) {
        const u = remaining[k]
        if (u - t > w) break // `remaining` est trié : tout le reste est plus loin
        if (played(t, u)) { if (budget > 0) repeats.push(u) } else fresh.push(u)
      }
      for (const u of [...fresh, ...repeats]) {
        const isRe = played(t, u)
        const rest = remaining.filter((v) => v !== t && v !== u)
        const sub = search(rest, budget - (isRe ? 1 : 0))
        if (sub) return [[t, u], ...sub]
      }
      failed.add(key)
      return null
    }
    try {
      return search(idx, rematchBudget)
    } catch (err) {
      if (err instanceof NodeLimit) return null
      throw err
    }
  }

  // 1) Sans revanche, fenêtre W puis W+1, W+2… jusqu'à couvrir tout le classement.
  for (let w = Math.max(1, input.window); w <= Math.max(1, n - 1); w++) {
    const res = attempt(w, 0)
    if (res) return build(res, w)
  }
  // 2) Plus aucune solution sans revanche : on en autorise le moins possible.
  for (let budget = 1; budget <= Math.floor(pool.length / 2); budget++) {
    const res = attempt(n, budget)
    if (res) return build(res, n)
  }
  // 3) Filet ultime (inatteignable en pratique) : voisins deux à deux.
  const raw: Array<[number, number]> = []
  for (let i = 0; i + 1 < idx.length; i += 2) raw.push([idx[i], idx[i + 1]])
  return build(raw, n)
}

/** Mélange de Fisher-Yates avec une source d'aléa injectable (tests). */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** PRNG déterministe (mulberry32) pour les tests et la simulation. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
