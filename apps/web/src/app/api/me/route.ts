import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { features, getSessionUser, USERNAME_RE } from '@/lib/accounts'
import { jsonError, readJson } from '@/lib/api-helpers'

export const dynamic = 'force-dynamic'

/** Mon profil (connecté). */
export async function GET(req: NextRequest) {
  const s = await getSessionUser(req.headers)
  if (!s) return jsonError('Non connecté', 401)
  const u = await prisma.user.findUniqueOrThrow({ where: { id: s.id }, include: { accounts: { select: { providerId: true } } } })
  return NextResponse.json({
    id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, username: u.displayUsername ?? u.username,
    region: u.region, createdAt: u.createdAt, providers: u.accounts.map((a) => a.providerId), features,
  })
}

/** Profil minimal : pseudo (unique), nom affiché, région (optionnelle). */
export async function PATCH(req: NextRequest) {
  const s = await getSessionUser(req.headers)
  if (!s) return jsonError('Non connecté', 401)
  const body = await readJson<{ name?: string; username?: string; region?: string | null }>(req)
  const data: { name?: string; username?: string; displayUsername?: string; region?: string | null } = {}
  if (typeof body.name === 'string') {
    const n = body.name.replace(/\s+/g, ' ').trim().slice(0, 40)
    if (n.length < 2) return jsonError('Nom affiché : 2 caractères minimum')
    data.name = n
  }
  if (typeof body.username === 'string') {
    const display = body.username.trim()
    const u = display.toLowerCase()
    if (!USERNAME_RE.test(u)) return jsonError('Pseudo : 3 à 24 caractères (lettres, chiffres, . _ -)')
    const taken = await prisma.user.findUnique({ where: { username: u } })
    if (taken && taken.id !== s.id) return jsonError('Ce pseudo est déjà pris', 409)
    data.username = u
    data.displayUsername = display
  }
  if ('region' in body) data.region = body.region ? String(body.region).trim().slice(0, 60) || null : null
  await prisma.user.update({ where: { id: s.id }, data })
  return NextResponse.json({ ok: true })
}
