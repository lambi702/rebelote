import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generatePassword, hashSecret } from '@/lib/auth'
import { jsonError, readJson, requireAdmin } from '@/lib/api-helpers'

export async function GET(req: NextRequest) {
  const me = await requireAdmin(req)
  if (!me) return jsonError('Réservé aux organisateurs', 403)
  const admins = await prisma.adminUser.findMany({ orderBy: { createdAt: 'asc' } })
  return NextResponse.json(admins.map((a) => ({ id: a.id, email: a.email, displayName: a.displayName, me: a.id === me.id })))
}

/** Un organisateur en ajoute un autre : mot de passe GÉNÉRÉ, affiché une seule fois. */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const { email, displayName } = await readJson<{ email?: string; displayName?: string }>(req)
  const e = String(email ?? '').trim().toLowerCase()
  const n = String(displayName ?? '').trim().slice(0, 40)
  if (!/^\S+@\S+\.\S+$/.test(e) || !n) return jsonError('Email et nom requis')
  if (await prisma.adminUser.findUnique({ where: { email: e } })) return jsonError('Cet email a déjà un compte', 409)
  const password = generatePassword()
  await prisma.adminUser.create({ data: { email: e, displayName: n, passwordHash: await hashSecret(password) } })
  return NextResponse.json({ email: e, password })
}
