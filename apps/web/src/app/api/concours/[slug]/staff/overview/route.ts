import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getStaff, jsonError, withConcours } from '@/lib/api-helpers'
import { parseDraft } from '@/lib/engine'
import {
  effectiveLosersBracketSize, effectiveMainBracketSize, effectiveSwissRounds, estimatedDurationMin, parseConfig,
  suggestedMainBracketSize, suggestedSwissRounds,
} from '@rebelote/tournament/config'

export const dynamic = 'force-dynamic'

/**
 * Tout ce que le staff voit en plus du live public : prévisualisation du
 * prochain tour, soumissions non confirmées (pour trancher les litiges),
 * composition des tableaux en cours, config complète, état de la check-list.
 */
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
  const staff = await getStaff(req, t)
  if (!staff) return jsonError('Non autorisé', 403)
  const cfg = parseConfig(t.config)

  const [teams, preview, open, simulation, admins, referees] = await Promise.all([
    prisma.team.findMany({ where: { tournamentId: t.id }, select: { id: true, status: true } }),
    prisma.round.findFirst({ where: { tournamentId: t.id, bracket: 'SWISS', publishedAt: null }, include: { matches: true } }),
    prisma.match.findMany({
      where: { round: { tournamentId: t.id }, status: { in: ['SUBMITTED', 'DISPUTED'] } },
      include: { submissions: { where: { cancelledAt: null }, orderBy: { createdAt: 'asc' } } },
    }),
    Promise.resolve(t.simulation),
    prisma.tournamentRole.count({ where: { tournamentId: t.id, role: { not: 'REFEREE' } } }),
    prisma.referee.count({ where: { tournamentId: t.id } }).then(async (n) => n + await prisma.tournamentRole.count({ where: { tournamentId: t.id, role: 'REFEREE' } })),
  ])
  const n = teams.length
  const active = teams.filter((x) => x.status === 'ACTIVE').length

  const proposals: Record<string, { A: Proposal | null; B: Proposal | null }> = {}
  for (const m of open) {
    const last = (s: 'A' | 'B') => {
      const sub = [...m.submissions].reverse().find((x) => x.side === s && ['SUBMIT', 'CONFIRM', 'CONTEST'].includes(x.kind))
      return sub ? { scoreA: sub.scoreA, scoreB: sub.scoreB, at: sub.createdAt.toISOString() } : null
    }
    proposals[m.id] = { A: last('A'), B: last('B') }
  }

  return NextResponse.json({
    staff: { ...staff, role: staff.legacyRole, tournamentRole: staff.role },
    tournament: {
      id: t.id, slug: t.slug, name: t.name, subtitle: t.subtitle, phase: t.phase, visibility: t.visibility,
      registrationMode: t.registrationMode, venueName: t.venueName, venueAddress: t.venueAddress,
      startsAt: t.startsAt?.toISOString() ?? null, maxTeams: t.maxTeams,
    },
    config: cfg,
    simulation,
    preview: preview ? {
      id: preview.id, number: preview.number, windowUsed: preview.windowUsed,
      matches: preview.matches
        .sort((a, b) => (a.isBye ? 1 : 0) - (b.isBye ? 1 : 0) || (a.table ?? 0) - (b.table ?? 0))
        .map((m) => ({ id: m.id, table: m.table, teamAId: m.teamAId, teamBId: m.teamBId, isBye: m.isBye, isRematch: m.isRematch })),
    } : null,
    proposals,
    draft: parseDraft(t.bracketDraft),
    counts: { teams: n, active, admins, referees },
    suggestions: {
      swissRounds: suggestedSwissRounds(n),
      mainSize: suggestedMainBracketSize(active),
      effectiveSwissRounds: effectiveSwissRounds(cfg, n),
      effectiveMainSize: effectiveMainBracketSize(cfg, active),
      effectiveLosersSize: effectiveLosersBracketSize(cfg, active),
      estimatedMin: estimatedDurationMin(cfg, active),
    },
  }, { headers: { 'Cache-Control': 'no-store' } })
  })
}

type Proposal = { scoreA: number; scoreB: number; at: string }
