import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isResponse, jsonError, readJson, requireOrganizer, withConcours } from '@/lib/api-helpers'

type P = { params: { slug: string } }

/** Comptes ayant un rôle sur ce concours (organisateurs uniquement). */
export async function GET(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const roles = await prisma.tournamentRole.findMany({ where: { tournamentId: t.id }, include: { user: true }, orderBy: { createdAt: 'asc' } })
    return NextResponse.json(roles.map((r) => ({
      id: r.id, role: r.role, userId: r.userId, name: r.user.name, username: r.user.displayUsername ?? r.user.username,
      me: r.userId === staff.id && staff.kind === 'user',
    })))
  })
}

/**
 * Ajouter un compte existant (par pseudo) comme CO_ORGANIZER ou REFEREE.
 * Les co-organisateurs se gèrent par le propriétaire uniquement ; un
 * co-organisateur peut ajouter des arbitres (comme il crée des arbitres PIN).
 */
export async function POST(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const { username, role } = await readJson<{ username?: string; role?: string }>(req)
    if (role !== 'CO_ORGANIZER' && role !== 'REFEREE') return jsonError('Rôle inconnu')
    if (role === 'CO_ORGANIZER' && staff.role !== 'OWNER') return jsonError('Seul le propriétaire ajoute des co-organisateurs', 403)
    const u = String(username ?? '').trim().replace(/^@/, '').toLowerCase()
    const user = u ? await prisma.user.findUnique({ where: { username: u } }) : null
    if (!user || user.deletedAt) return jsonError('Aucun compte avec ce pseudo', 404)
    const existing = await prisma.tournamentRole.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId: user.id } } })
    if (existing) return jsonError('Ce compte a déjà un rôle sur ce concours', 409)
    await prisma.tournamentRole.create({ data: { tournamentId: t.id, userId: user.id, role } })
    return NextResponse.json({ ok: true, name: user.name })
  })
}
