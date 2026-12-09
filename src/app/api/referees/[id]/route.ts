import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generatePin, hashSecret } from '@/lib/auth'
import { jsonError, requireAdmin } from '@/lib/api-helpers'

/** Nouveau PIN (affiché une seule fois). */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const ref = await prisma.referee.findUnique({ where: { id: params.id } })
  if (!ref) return jsonError('Arbitre introuvable', 404)
  const pin = generatePin(4)
  await prisma.referee.update({ where: { id: ref.id }, data: { pinHash: await hashSecret(pin) } })
  return NextResponse.json({ name: ref.name, pin })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  await prisma.referee.delete({ where: { id: params.id } }).catch(() => null)
  return NextResponse.json({ ok: true })
}
