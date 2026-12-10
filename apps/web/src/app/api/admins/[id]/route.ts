import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generatePassword, hashSecret, verifySecret } from '@/lib/auth'
import { jsonError, readJson, requireAdmin } from '@/lib/api-helpers'

/** reset : nouveau mot de passe généré ; password : changer le sien (ancien requis). */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const me = await requireAdmin(req)
  if (!me) return jsonError('Réservé aux organisateurs', 403)
  const body = await readJson<{ action?: string; current?: string; next?: string }>(req)
  const target = await prisma.adminUser.findUnique({ where: { id: params.id } })
  if (!target) return jsonError('Compte introuvable', 404)
  if (body.action === 'reset') {
    const password = generatePassword()
    await prisma.adminUser.update({ where: { id: target.id }, data: { passwordHash: await hashSecret(password) } })
    return NextResponse.json({ email: target.email, password })
  }
  if (body.action === 'password') {
    if (target.id !== me.id) return jsonError('On ne change que son propre mot de passe', 403)
    if (!(await verifySecret(String(body.current ?? ''), target.passwordHash))) return jsonError('Mot de passe actuel incorrect', 401)
    const next = String(body.next ?? '')
    if (next.length < 8) return jsonError('8 caractères minimum')
    await prisma.adminUser.update({ where: { id: target.id }, data: { passwordHash: await hashSecret(next) } })
    return NextResponse.json({ ok: true })
  }
  return jsonError('Action inconnue')
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const me = await requireAdmin(req)
  if (!me) return jsonError('Réservé aux organisateurs', 403)
  if (me.id === params.id) return jsonError('Impossible de supprimer son propre compte', 409)
  if ((await prisma.adminUser.count()) <= 1) return jsonError('Impossible de supprimer le dernier organisateur', 409)
  await prisma.adminUser.delete({ where: { id: params.id } }).catch(() => null)
  return NextResponse.json({ ok: true })
}
