import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generatePin, hashSecret } from '@/lib/auth'
import { isResponse, jsonError, requireOrganizer, withConcours } from '@/lib/api-helpers'

type P = { params: { slug: string; id: string } }

/** Nouveau PIN (affiché une seule fois). */
export async function PATCH(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const ref = await prisma.referee.findUnique({ where: { id: params.id } })
    if (!ref || ref.tournamentId !== t.id) return jsonError('Arbitre introuvable', 404)
    const pin = generatePin(4)
    await prisma.referee.update({ where: { id: ref.id }, data: { pinHash: await hashSecret(pin) } })
    return NextResponse.json({ name: ref.name, pin })
  })
}

export async function DELETE(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    await prisma.referee.deleteMany({ where: { id: params.id, tournamentId: t.id } })
    return NextResponse.json({ ok: true })
  })
}
