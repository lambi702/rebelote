import type { ByeScoring, Tiebreaker } from './config'

/**
 * Classement de la Mêlée (handover §5.2), calculé à la volée depuis les
 * parties VALIDÉES uniquement. Pur, déterministe : même entrée → même ordre
 * (départage final par `seedOrder`, jamais d'aléa).
 */

export type RankTeam = { id: string; seedOrder: number; withdrawn?: boolean }

export type RankMatch = {
  round: number
  teamAId: string | null
  teamBId: string | null
  scoreA: number | null
  scoreB: number | null
  isBye?: boolean
}

export type Standing = {
  teamId: string
  rank: number
  played: number
  /** Victoires ; un nul compte 0,5. */
  wins: number
  losses: number
  draws: number
  byes: number
  pointsFor: number
  pointsAgainst: number
  /** Différence de points, après plafonnement par partie (`marginCap`). */
  diff: number
  buchholz: number
  opponents: string[]
  withdrawn: boolean
}

export type RankingOptions = {
  tiebreakers: Tiebreaker[]
  marginCap?: number | null
  byeScoring?: ByeScoring
}

export function computeStandings(teams: RankTeam[], matches: RankMatch[], opts: RankingOptions): Standing[] {
  const rows = new Map<string, Standing>()
  for (const t of teams) {
    rows.set(t.id, {
      teamId: t.id, rank: 0, played: 0, wins: 0, losses: 0, draws: 0, byes: 0,
      pointsFor: 0, pointsAgainst: 0, diff: 0, buchholz: 0, opponents: [], withdrawn: Boolean(t.withdrawn),
    })
  }
  const cap = opts.marginCap && opts.marginCap > 0 ? opts.marginCap : null
  const capped = (m: number) => (cap === null ? m : Math.max(-cap, Math.min(cap, m)))

  // Moyennes par tour (exempt « WIN_AVG ») : score moyen du gagnant / du perdant.
  const roundAvg = new Map<number, { win: number; lose: number }>()
  if (opts.byeScoring === 'WIN_AVG') {
    const acc = new Map<number, { win: number; lose: number; n: number }>()
    for (const m of matches) {
      if (m.isBye || !m.teamAId || !m.teamBId || m.scoreA === null || m.scoreB === null) continue
      const a = acc.get(m.round) ?? { win: 0, lose: 0, n: 0 }
      a.win += Math.max(m.scoreA, m.scoreB)
      a.lose += Math.min(m.scoreA, m.scoreB)
      a.n++
      acc.set(m.round, a)
    }
    for (const [r, a] of acc) roundAvg.set(r, { win: Math.round(a.win / a.n), lose: Math.round(a.lose / a.n) })
  }

  for (const m of matches) {
    if (m.isBye || !m.teamBId) {
      const row = m.teamAId ? rows.get(m.teamAId) : undefined
      if (!row) continue
      row.played++
      row.byes++
      row.wins += 1
      const avg = roundAvg.get(m.round)
      if (avg) {
        row.pointsFor += avg.win
        row.pointsAgainst += avg.lose
        row.diff += capped(avg.win - avg.lose)
      }
      continue
    }
    if (!m.teamAId || m.scoreA === null || m.scoreB === null) continue
    const a = rows.get(m.teamAId)
    const b = rows.get(m.teamBId)
    for (const [row, own, other, opp] of [[a, m.scoreA, m.scoreB, m.teamBId], [b, m.scoreB, m.scoreA, m.teamAId]] as const) {
      if (!row) continue
      row.played++
      row.pointsFor += own
      row.pointsAgainst += other
      row.diff += capped(own - other)
      row.opponents.push(opp)
      if (own > other) row.wins += 1
      else if (own < other) row.losses += 1
      else { row.draws += 1; row.wins += 0.5 }
    }
  }

  for (const row of rows.values()) {
    row.buchholz = row.opponents.reduce((s, id) => s + (rows.get(id)?.wins ?? 0), 0)
  }

  const seed = new Map(teams.map((t) => [t.id, t.seedOrder]))
  const value = (s: Standing, tb: Tiebreaker) =>
    tb === 'WINS' ? s.wins : tb === 'DIFF' ? s.diff : tb === 'POINTS_FOR' ? s.pointsFor : s.buchholz

  const sorted = [...rows.values()].sort((x, y) => {
    for (const tb of opts.tiebreakers) {
      const d = value(y, tb) - value(x, tb)
      if (d !== 0) return d
    }
    const s = (seed.get(x.teamId) ?? 0) - (seed.get(y.teamId) ?? 0)
    if (s !== 0) return s
    return x.teamId < y.teamId ? -1 : x.teamId > y.teamId ? 1 : 0
  })
  sorted.forEach((s, i) => { s.rank = i + 1 })
  return sorted
}

/** Clé non orientée d'une paire, pour l'historique des rencontres. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}
