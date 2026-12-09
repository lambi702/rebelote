import { NextResponse, type NextRequest } from 'next/server'
import { getSessionId } from './auth'
import { prisma } from './prisma'

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status })
}

export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T
  } catch {
    return {} as T
  }
}

export async function requireAdmin(req: NextRequest) {
  const id = await getSessionId(req, 'admin')
  if (!id) return null
  return prisma.adminUser.findUnique({ where: { id } })
}

export async function requireReferee(req: NextRequest) {
  const id = await getSessionId(req, 'referee')
  if (!id) return null
  return prisma.referee.findUnique({ where: { id } })
}

export type Staff = { role: 'admin' | 'referee'; id: string; name: string }

/**
 * Staff = organisateur OU arbitre. L'arbitre saisit/valide des scores,
 * tranche les litiges et inscrit des doublettes ; seul l'organisateur
 * configure, génère et publie (vérifier `staff.role === 'admin'`).
 */
export async function requireStaff(req: NextRequest): Promise<Staff | null> {
  const admin = await requireAdmin(req)
  if (admin) return { role: 'admin', id: admin.id, name: admin.displayName }
  const ref = await requireReferee(req)
  if (ref) return { role: 'referee', id: ref.id, name: ref.name }
  return null
}

export async function requireTeamSession(req: NextRequest) {
  const id = await getSessionId(req, 'team')
  if (!id) return null
  return prisma.team.findUnique({ where: { id } })
}

// Limiteur d'ÉCHECS en mémoire (un seul process Next.js) : seules les
// tentatives ratées comptent, pour ne pas bloquer tout le wifi du bar
// (même IP publique) qui se connecte légitimement. Contre le bourrinage de PIN.
const g = globalThis as unknown as { __rbFailures?: Map<string, { count: number; resetAt: number }> }
const failures = (g.__rbFailures ??= new Map())

function clientKey(req: NextRequest, scope: string) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.ip || 'unknown'
  return `${scope}:${ip}`
}

export function tooManyFailures(req: NextRequest, scope: string, max = 30): boolean {
  const bucket = failures.get(clientKey(req, scope))
  return Boolean(bucket && bucket.resetAt > Date.now() && bucket.count >= max)
}

export function recordFailure(req: NextRequest, scope: string, windowMs = 10 * 60 * 1000) {
  const key = clientKey(req, scope)
  const now = Date.now()
  const bucket = failures.get(key)
  if (!bucket || bucket.resetAt < now) failures.set(key, { count: 1, resetAt: now + windowMs })
  else bucket.count++
}

export const TOO_MANY = "Trop d'essais ratés — réessaie dans quelques minutes"
