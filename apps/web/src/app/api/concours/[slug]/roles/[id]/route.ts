import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isResponse, jsonError, requireOrganizer, withConcours } from '@/lib/api-helpers'

/** Retirer un rôle. Le propriétaire ne se retire pas ; seul lui retire un co-organisateur. */
export async function DELETE(req: NextRequest, { params }: { params: { slug: string; id: string } }) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const role = await prisma.tournamentRole.findUnique({ where: { id: params.id } })
    if (!role || role.tournamentId !== t.id) return jsonError('Rôle introuvable', 404)
    if (role.role === 'OWNER') return jsonError('Le propriétaire ne peut pas être retiré', 409)
    if (role.role === 'CO_ORGANIZER' && staff.role !== 'OWNER' && role.userId !== staff.id) return jsonError('Seul le propriétaire retire un co-organisateur', 403)
    await prisma.tournamentRole.delete({ where: { id: role.id } })
    return NextResponse.json({ ok: true })
  })
}
