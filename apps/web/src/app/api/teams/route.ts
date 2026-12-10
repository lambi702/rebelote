import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { jsonError, readJson, requireStaff } from '@/lib/api-helpers'
import { createTeam, getActiveTournament } from '@/lib/engine'
import { run } from '@/lib/route'

export const dynamic = 'force-dynamic'

/** Liste AVEC les PIN en clair : staff authentifié uniquement, jamais public. */
export async function GET(req: NextRequest) {
  if (!(await requireStaff(req))) return jsonError('Non autorisé', 403)
  const t = await getActiveTournament()
  const teams = await prisma.team.findMany({ where: { tournamentId: t.id }, orderBy: [{ seedOrder: 'asc' }, { createdAt: 'asc' }] })
  return NextResponse.json(teams.map((x) => ({
    id: x.id, slug: x.slug, pin: x.pin, name: x.name, color: x.color, suit: x.suit,
    player1: x.player1, player2: x.player2, seedOrder: x.seedOrder, status: x.status, createdAt: x.createdAt,
  })))
}

/**
 * Inscription rapide (organisateur ou arbitre) : juste un nom, le reste se
 * personnalise après avec le PIN. `names` (une par ligne) inscrit en lot.
 */
export async function POST(req: NextRequest) {
  if (!(await requireStaff(req))) return jsonError('Non autorisé', 403)
  const body = await readJson<{ name?: string; player1?: string; player2?: string; names?: string }>(req)
  return run(async () => {
    if (typeof body.names === 'string') {
      const names = body.names.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 100)
      const created = []
      for (const name of names) created.push(await createTeam({ name }))
      return { created: created.length }
    }
    const team = await createTeam(body)
    return { id: team.id, slug: team.slug, pin: team.pin }
  })
}
