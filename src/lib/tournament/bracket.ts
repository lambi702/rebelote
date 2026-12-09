/**
 * Tableaux finaux à élimination directe (handover §5.5–5.6). Pur.
 *
 * - Placement classique des têtes de série : 1 et 2 ne peuvent se croiser
 *   qu'en finale (seeds(2k) = pour chaque s de seeds(k) : [s, 2k+1−s]).
 * - Taille non puissance de 2 : arbre de taille P (puissance supérieure),
 *   les P − n meilleures têtes de série reçoivent un exempt au 1er tour.
 * - Petite finale optionnelle entre perdants des demies.
 */

export type Slot = 'A' | 'B'

export type BracketMatchSpec = {
  key: string
  round: number
  /** Position dans le tour (0 = en haut de l'arbre). */
  slot: number
  teamAId: string | null
  teamBId: string | null
  seedA: number | null
  seedB: number | null
  isBye: boolean
  isThirdPlace: boolean
  nextKey: string | null
  nextSlot: Slot | null
  loserNextKey: string | null
  loserNextSlot: Slot | null
}

export function nextPow2(n: number): number {
  let p = 1
  while (p < n) p *= 2
  return p
}

/** Ordre des têtes de série par position dans l'arbre. seeds(8) = [1,8,4,5,2,7,3,6]. */
export function seedPositions(size: number): number[] {
  if (size < 2) return [1]
  let seeds = [1, 2]
  while (seeds.length < size) {
    const k2 = seeds.length * 2
    seeds = seeds.flatMap((s) => [s, k2 + 1 - s])
  }
  return seeds
}

export const matchKey = (round: number, slot: number) => `r${round}m${slot}`
export const THIRD_PLACE_KEY = 'third'

/**
 * Construit l'arbre complet (tous les tours, équipes inconnues = null) à
 * partir des doublettes classées de la meilleure à la moins bonne. Les
 * exempts du 1er tour sont déjà propagés au tour suivant.
 */
export function buildBracket(seededTeamIds: string[], opts: { thirdPlace: boolean }): BracketMatchSpec[] {
  const n = seededTeamIds.length
  if (n < 2) return []
  const size = nextPow2(n)
  const depth = Math.log2(size)
  const positions = seedPositions(size)
  const matches: BracketMatchSpec[] = []
  const byKey = new Map<string, BracketMatchSpec>()

  for (let round = 1; round <= depth; round++) {
    const count = size / 2 ** round
    for (let slot = 0; slot < count; slot++) {
      const isLast = round === depth
      const m: BracketMatchSpec = {
        key: matchKey(round, slot), round, slot,
        teamAId: null, teamBId: null, seedA: null, seedB: null,
        isBye: false, isThirdPlace: false,
        nextKey: isLast ? null : matchKey(round + 1, Math.floor(slot / 2)),
        nextSlot: isLast ? null : slot % 2 === 0 ? 'A' : 'B',
        loserNextKey: null, loserNextSlot: null,
      }
      if (round === 1) {
        const sa = positions[slot * 2]
        const sb = positions[slot * 2 + 1]
        m.seedA = sa <= n ? sa : null
        m.seedB = sb <= n ? sb : null
        m.teamAId = m.seedA ? seededTeamIds[m.seedA - 1] : null
        m.teamBId = m.seedB ? seededTeamIds[m.seedB - 1] : null
        m.isBye = !m.teamAId || !m.teamBId
      }
      matches.push(m)
      byKey.set(m.key, m)
    }
  }

  // Pas de petite finale si une demie est un exempt (n = 3) : son perdant
  // unique est 3e d'office.
  const semiBye = matches.some((m) => m.round === depth - 1 && m.isBye)
  if (opts.thirdPlace && depth >= 2 && !semiBye) {
    const third: BracketMatchSpec = {
      key: THIRD_PLACE_KEY, round: depth, slot: 1,
      teamAId: null, teamBId: null, seedA: null, seedB: null,
      isBye: false, isThirdPlace: true, nextKey: null, nextSlot: null, loserNextKey: null, loserNextSlot: null,
    }
    for (const semi of matches.filter((m) => m.round === depth - 1)) {
      semi.loserNextKey = THIRD_PLACE_KEY
      semi.loserNextSlot = semi.slot % 2 === 0 ? 'A' : 'B'
    }
    matches.push(third)
  }

  // Exempts : la tête de série passe directement au tour suivant.
  for (const m of matches.filter((x) => x.round === 1 && x.isBye)) {
    const winner = m.teamAId ?? m.teamBId
    const next = m.nextKey ? byKey.get(m.nextKey) : undefined
    if (winner && next) {
      if (m.nextSlot === 'A') { next.teamAId = winner; next.seedA = m.seedA ?? m.seedB }
      else { next.teamBId = winner; next.seedB = m.seedA ?? m.seedB }
    }
  }
  return matches
}

export function bracketDepthOf(teamCount: number): number {
  return teamCount < 2 ? 0 : Math.log2(nextPow2(teamCount))
}

export function roundLabel(round: number, depth: number, isThirdPlace = false): string {
  if (isThirdPlace) return 'Petite finale'
  switch (depth - round) {
    case 0: return 'La Belle'
    case 1: return 'Demi-finales'
    case 2: return 'Quarts de finale'
    case 3: return 'Huitièmes'
    case 4: return 'Seizièmes'
    default: return `${round}${round === 1 ? 'er' : 'e'} tour`
  }
}

// --- Résultats -----------------------------------------------------------------

export type BracketMatchState = {
  round: number
  slot: number
  teamAId: string | null
  teamBId: string | null
  scoreA: number | null
  scoreB: number | null
  validated: boolean
  isBye: boolean
  isThirdPlace: boolean
}

export function winnerLoser(m: Pick<BracketMatchState, 'teamAId' | 'teamBId' | 'scoreA' | 'scoreB' | 'validated' | 'isBye'>):
  { winner: string; loser: string | null } | null {
  if (m.isBye) {
    const w = m.teamAId ?? m.teamBId
    return w ? { winner: w, loser: null } : null
  }
  if (!m.validated || !m.teamAId || !m.teamBId || m.scoreA === null || m.scoreB === null || m.scoreA === m.scoreB) return null
  return m.scoreA > m.scoreB ? { winner: m.teamAId, loser: m.teamBId } : { winner: m.teamBId, loser: m.teamAId }
}

export type BracketPlacement = {
  teamId: string
  /** Place dans ce tableau (1 = vainqueur). */
  place: number
  /** Libellé partagé si ex-aequo de tour (« 5–8 »). */
  placeLabel: string
  eliminated: boolean
}

/**
 * Classement d'un tableau : plus on est allé loin, mieux on est classé ;
 * à égalité de tour, la petite finale départage, puis le rang de Mêlée.
 * Valable aussi en cours de tableau (classement provisoire).
 */
export function bracketPlacements(matches: BracketMatchState[], swissRank: Map<string, number>):
  { placements: BracketPlacement[]; complete: boolean } {
  const main = matches.filter((m) => !m.isThirdPlace)
  if (main.length === 0) return { placements: [], complete: false }
  const depth = Math.max(...main.map((m) => m.round))
  const third = matches.find((m) => m.isThirdPlace)
  const final = main.find((m) => m.round === depth)

  const score = new Map<string, number>()
  const eliminated = new Set<string>()
  for (const m of main) {
    for (const id of [m.teamAId, m.teamBId]) {
      if (id) score.set(id, Math.max(score.get(id) ?? 0, m.round * 10))
    }
    const res = winnerLoser(m)
    if (res?.loser) eliminated.add(res.loser)
    if (res && m.round === depth) score.set(res.winner, (depth + 1) * 10)
  }
  // Pas encore éliminé dans son tour actuel → devant ceux qui y ont perdu.
  for (const [id, s] of score) if (!eliminated.has(id)) score.set(id, s + 5)
  const thirdRes = third ? winnerLoser(third) : null
  if (thirdRes) {
    score.set(thirdRes.winner, (score.get(thirdRes.winner) ?? 0) + 2)
  }
  const ids = [...score.keys()].sort((x, y) => {
    const d = (score.get(y) ?? 0) - (score.get(x) ?? 0)
    if (d !== 0) return d
    return (swissRank.get(x) ?? 9999) - (swissRank.get(y) ?? 9999)
  })

  const placements: BracketPlacement[] = ids.map((teamId, i) => ({
    teamId, place: i + 1, placeLabel: String(i + 1), eliminated: eliminated.has(teamId) && !(final && winnerLoser(final)?.winner === teamId),
  }))
  // Libellés partagés (« 5–8 ») pour les éliminés d'un même tour.
  let i = 0
  while (i < placements.length) {
    let j = i
    while (j + 1 < placements.length && score.get(placements[j + 1].teamId) === score.get(placements[i].teamId)) j++
    if (j > i && placements[i].eliminated) {
      for (let k = i; k <= j; k++) placements[k].placeLabel = `${i + 1}–${j + 1}`
    }
    i = j + 1
  }
  const complete = Boolean(final && winnerLoser(final)) && (!third || Boolean(thirdRes))
  return { placements, complete }
}
