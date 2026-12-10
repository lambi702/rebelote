import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { setSessionCookie, verifySecret } from '@/lib/auth'
import { jsonError, readJson, recordFailure, tooManyFailures, TOO_MANY } from '@/lib/api-helpers'

export async function POST(req: NextRequest) {
  if (tooManyFailures(req, 'admin-login')) return jsonError(TOO_MANY, 429)
  const { email, password } = await readJson<{ email?: string; password?: string }>(req)
  if (!email || !password) return jsonError('Email et mot de passe requis')
  const admin = await prisma.adminUser.findUnique({ where: { email: String(email).trim().toLowerCase() } })
  if (!admin || !(await verifySecret(String(password), admin.passwordHash))) {
    recordFailure(req, 'admin-login')
    return jsonError('Identifiants incorrects', 401)
  }
  const res = NextResponse.json({ role: 'admin', id: admin.id, name: admin.displayName })
  await setSessionCookie(res, 'admin', admin.id)
  return res
}
