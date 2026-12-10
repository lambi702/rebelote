import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isResponse, readJson, requireStaffOf, withConcours } from '@/lib/api-helpers'
import { createTeam } from '@/lib/engine'
import { run } from '@/lib/route'

export const dynamic = 'force-dynamic'
type P = { params: { slug: string } }

/** Liste AVEC les PIN en clair : staff du concours uniquement, jamais public. */
export async function GET(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireStaffOf(req, t)
    if (isResponse(staff)) return staff
    const teams = await prisma.team.findMany({ where: { tournamentId: t.id }, orderBy: [{ seedOrder: 'asc' }, { createdAt: 'asc' }] })
    return NextResponse.json(teams.map((x) => ({
      id: x.id, slug: x.slug, pin: x.pin, name: x.name, color: x.color, suit: x.suit,
      player1: x.player1, player2: x.player2, seedOrder: x.seedOrder, status: x.status, createdAt: x.createdAt,
    })))
  })
}

/**
 * Inscription rapide (organisateur ou arbitre) : juste un nom, le reste se
 * personnalise après avec le PIN. `names` (une par ligne) inscrit en lot.
 */
export async function POST(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireStaffOf(req, t)
    if (isResponse(staff)) return staff
    const body = await readJson<{ name?: string; player1?: string; player2?: string; names?: string }>(req)
    return run(async () => {
      if (typeof body.names === 'string') {
        const names = body.names.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 100)
        const created = []
        for (const name of names) created.push(await createTeam(t.id, { name }))
        return { created: created.length }
      }
      const team = await createTeam(t.id, body)
      return { id: team.id, slug: team.slug, pin: team.pin }
    })
  })
}
