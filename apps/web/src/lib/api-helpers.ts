import { NextResponse, type NextRequest } from 'next/server'
import type { Tournament } from '@prisma/client'
import { getSessionId } from './auth'
import { getSessionUser } from './accounts'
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

export type StaffRole = 'OWNER' | 'CO_ORGANIZER' | 'REFEREE'

/**
 * Staff d'UN concours :
 * - compte (Better Auth) avec un TournamentRole sur ce concours ;
 * - ou arbitre sans compte (nom + PIN) de ce concours (cookie rb_ref_<id>).
 * `isOrganizer` (OWNER / CO_ORGANIZER) = l'« organisateur » v1 : configure,
 * génère, publie, crée les arbitres. REFEREE et arbitres PIN = arbitre v1.
 */
export type Staff = {
  kind: 'user' | 'pin'
  id: string
  name: string
  role: StaffRole
  isOrganizer: boolean
  /** Rétro-compatibilité de l'interface v1 (« orga » / « arbitre »). */
  legacyRole: 'admin' | 'referee'
}

export async function getStaff(req: NextRequest, t: Pick<Tournament, 'id'>): Promise<Staff | null> {
  const user = await getSessionUser(req.headers)
  if (user) {
    const role = await prisma.tournamentRole.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId: user.id } } })
    if (role) {
      const isOrganizer = role.role !== 'REFEREE'
      return { kind: 'user', id: user.id, name: user.name, role: role.role, isOrganizer, legacyRole: isOrganizer ? 'admin' : 'referee' }
    }
  }
  const refId = await getSessionId(req, 'referee', t.id)
  if (refId) {
    const ref = await prisma.referee.findUnique({ where: { id: refId } })
    if (ref && ref.tournamentId === t.id) return { kind: 'pin', id: ref.id, name: ref.name, role: 'REFEREE', isOrganizer: false, legacyRole: 'referee' }
  }
  return null
}

/** Session doublette (PIN) valable pour CE concours uniquement. */
export async function getTeamSession(req: NextRequest, t: Pick<Tournament, 'id'>) {
  const id = await getSessionId(req, 'team', t.id)
  if (!id) return null
  const team = await prisma.team.findUnique({ where: { id } })
  return team && team.tournamentId === t.id ? team : null
}

/** PUBLIC / UNLISTED : tout le monde. PRIVATE : staff du concours ou doublette inscrite. */
export async function canView(req: NextRequest, t: Pick<Tournament, 'id' | 'visibility'>): Promise<boolean> {
  if (t.visibility !== 'PRIVATE') return true
  return Boolean((await getStaff(req, t)) || (await getTeamSession(req, t)))
}

export async function findConcours(slug: string) {
  return prisma.tournament.findUnique({ where: { slug: String(slug) } })
}

type ConcoursHandler = (t: Tournament) => Promise<Response>

/** Résout /api/concours/{slug}/… ; 404 si inconnu ou si un concours privé n'est pas visible. */
export async function withConcours(req: NextRequest, slug: string, fn: ConcoursHandler, opts: { mustView?: boolean } = {}): Promise<Response> {
  const t = await findConcours(slug)
  if (!t) return jsonError('Concours introuvable', 404)
  if (opts.mustView && !(await canView(req, t))) return jsonError('Concours introuvable', 404)
  return fn(t)
}

/** Organisateur du concours (OWNER / CO_ORGANIZER) ou réponse 403. */
export async function requireOrganizer(req: NextRequest, t: Pick<Tournament, 'id'>): Promise<Staff | Response> {
  const staff = await getStaff(req, t)
  if (!staff) return jsonError('Non autorisé — connectez-vous', 403)
  if (!staff.isOrganizer) return jsonError('Réservé aux organisateurs', 403)
  return staff
}

export async function requireStaffOf(req: NextRequest, t: Pick<Tournament, 'id'>): Promise<Staff | Response> {
  return (await getStaff(req, t)) ?? jsonError('Non autorisé', 403)
}

export const isResponse = (x: unknown): x is Response => x instanceof Response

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
