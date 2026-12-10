import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { setSessionCookie, verifySecret } from '@/lib/auth'
import { jsonError, readJson, recordFailure, tooManyFailures, TOO_MANY, withConcours } from '@/lib/api-helpers'

/**
 * Arbitre sans compte (nom + PIN) de CE concours. Vérification UNIQUEMENT —
 * jamais d'auto-création (revirement ferme-trophy : n'importe qui pourrait se
 * créer un accès et valider ses propres scores). Les arbitres sont créés par
 * un organisateur via …/referees.
 */
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
    if (tooManyFailures(req, 'ref-login')) return jsonError(TOO_MANY, 429)
    const { name, pin } = await readJson<{ name?: string; pin?: string }>(req)
    const n = String(name ?? '').trim()
    const p = String(pin ?? '').replace(/\D/g, '')
    if (!n || !p) return jsonError('Nom et PIN requis')
    const ref = await prisma.referee.findFirst({ where: { tournamentId: t.id, name: { equals: n, mode: 'insensitive' } } })
    if (!ref || !(await verifySecret(p, ref.pinHash))) {
      recordFailure(req, 'ref-login')
      return jsonError("Compte introuvable ou PIN incorrect — demande à l'organisation de te créer un accès.", 401)
    }
    const res = NextResponse.json({ role: 'referee', id: ref.id, name: ref.name })
    await setSessionCookie(res, 'referee', ref.id, t.id)
    return res
  })
}
