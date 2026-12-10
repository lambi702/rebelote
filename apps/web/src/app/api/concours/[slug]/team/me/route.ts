import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getTeamSession, jsonError, withConcours } from '@/lib/api-helpers'
import { isPlayable, rulesFor } from '@/lib/engine'
import { parseConfig, tableLabel } from '@rebelote/tournament/config'
import { roundLabel } from '@rebelote/tournament/bracket'
import { fromAB, type Side } from '@rebelote/tournament/score-flow'

export const dynamic = 'force-dynamic'

/**
 * Vue privée d'une doublette connectée : sa partie en cours (avec les
 * soumissions des deux côtés, en « Nous / Eux ») et son historique.
 */
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
  const team = await getTeamSession(req, t)
  if (!team) return jsonError('Non connecté', 401)
  const cfg = parseConfig(t.config)

  const [matches, depths] = await Promise.all([
    prisma.match.findMany({
      where: { OR: [{ teamAId: team.id }, { teamBId: team.id }], round: { tournamentId: t.id } },
      include: { round: true, submissions: { where: { cancelledAt: null }, orderBy: { createdAt: 'asc' } } },
    }),
    prisma.round.groupBy({ by: ['bracket'], where: { tournamentId: t.id }, _max: { number: true } }),
  ])
  const depth = (b: string) => depths.find((d) => d.bracket === b)?._max.number ?? 0
  const label = (m: (typeof matches)[number]) =>
    m.round.bracket === 'SWISS' ? `Tour ${m.round.number}`
      : `${m.round.bracket === 'MAIN' ? 'Atout' : 'Rebelote'} · ${roundLabel(m.round.number, depth(m.round.bracket), m.isThirdPlace)}`
  const order = (m: (typeof matches)[number]) => (m.round.bracket === 'SWISS' ? 0 : 100) + m.round.number
  const playable = matches.filter((m) => isPlayable(m, m.round)).sort((a, b) => order(a) - order(b))
  const current = [...playable].reverse().find((m) => !m.isBye && m.status !== 'VALIDATED') ?? playable.at(-1) ?? null

  const view = (m: NonNullable<typeof current>) => {
    const side: Side = m.teamAId === team.id ? 'A' : 'B'
    const lastOf = (s: Side) => [...m.submissions].reverse().find((x) => x.side === s && ['SUBMIT', 'CONFIRM', 'CONTEST'].includes(x.kind))
    const mine = lastOf(side)
    const theirs = lastOf(side === 'A' ? 'B' : 'A')
    const validated = m.status === 'VALIDATED' && m.scoreA !== null && m.scoreB !== null
    return {
      id: m.id, bracket: m.round.bracket, label: label(m), table: m.table, tableLabel: tableLabel(cfg, m.table),
      side, opponentId: side === 'A' ? m.teamBId : m.teamAId, status: m.status, isBye: m.isBye, isForfeit: m.isForfeit,
      rules: rulesFor(cfg, m.round.bracket),
      mine: mine ? fromAB(side, mine) : null,
      theirs: theirs ? fromAB(side, theirs) : null,
      final: validated ? fromAB(side, { scoreA: m.scoreA!, scoreB: m.scoreB! }) : null,
    }
  }

  return NextResponse.json({
    team: {
      id: team.id, slug: team.slug, name: team.name, color: team.color, suit: team.suit,
      player1: team.player1, player2: team.player2, seedOrder: team.seedOrder, withdrawn: team.status === 'WITHDRAWN',
    },
    current: current ? view(current) : null,
    history: playable.filter((m) => m.status === 'VALIDATED').map(view),
  }, { headers: { 'Cache-Control': 'no-store' } })
  })
}
