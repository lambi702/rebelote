import { NextResponse, type NextRequest } from 'next/server'
import { setSessionCookie } from '@/lib/auth'
import { canView, jsonError, readJson, recordFailure, tooManyFailures, withConcours } from '@/lib/api-helpers'
import { createTeam } from '@/lib/engine'
import { run } from '@/lib/route'

/**
 * Inscription EN LIGNE d'une doublette, sans compte (nom libre) — si le mode
 * d'inscription du concours le permet (ONLINE / BOTH), avant le début et dans
 * la limite de places. Renvoie le PIN (à garder !) et ouvre la session doublette.
 * Limite : 10 inscriptions par IP et par heure (anti-remplissage).
 */
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
    if (!(await canView(req, t))) return jsonError('Concours introuvable', 404)
    if (tooManyFailures(req, 'register', 10)) return jsonError('Trop d’inscriptions depuis cet appareil — réessaie plus tard', 429)
    const body = await readJson<{ name?: string; player1?: string; player2?: string }>(req)
    const res = await run(async () => {
      const team = await createTeam(t.id, { name: body.name, player1: body.player1, player2: body.player2 }, { online: true })
      return { id: team.id, slug: team.slug, pin: team.pin, name: team.name }
    })
    if (res.ok) {
      recordFailure(req, 'register', 60 * 60 * 1000)
      const data = await res.clone().json() as { id: string }
      const out = NextResponse.json(await res.json())
      await setSessionCookie(out, 'team', data.id, t.id)
      return out
    }
    return res
  })
}
