import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { setSessionCookie } from '@/lib/auth'
import { jsonError, readJson, recordFailure, tooManyFailures, TOO_MANY, withConcours } from '@/lib/api-helpers'

/**
 * Déverrouillage d'une doublette par son PIN (unique dans le concours). Le
 * slug de doublette, s'il est fourni (page /d/{slug}), doit correspondre ;
 * depuis un QR de table (/concours/{slug}/t/{n}) le PIN seul suffit.
 * La session obtenue ne vaut QUE pour ce concours.
 */
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
    if (tooManyFailures(req, 'team-unlock')) return jsonError(TOO_MANY, 429)
    const { slug, pin } = await readJson<{ slug?: string; pin?: string }>(req)
    const p = String(pin ?? '').replace(/\D/g, '')
    if (!p) return jsonError('PIN requis')
    const team = await prisma.team.findUnique({ where: { tournamentId_pin: { tournamentId: t.id, pin: p } } })
    if (!team || (slug && team.slug !== String(slug))) {
      recordFailure(req, 'team-unlock')
      return jsonError('PIN incorrect', 401)
    }
    const res = NextResponse.json({ id: team.id, slug: team.slug })
    await setSessionCookie(res, 'team', team.id, t.id)
    return res
  })
}
