import type { NextRequest } from 'next/server'
import { getStaff, getTeamSession, jsonError, readJson, withConcours } from '@/lib/api-helpers'
import { applyScore, type Actor, type ScoreInput } from '@/lib/engine'
import { num, run } from '@/lib/route'

/**
 * Encodage d'un score. Doublette (session PIN de CE concours) : SUBMIT
 * (Nous/Eux) ou CONFIRM. Staff du concours : STAFF_SET (saisie directe /
 * trancher un litige), FORFEIT, REOPEN. `clientRequestId` (UUID du téléphone)
 * rend l'appel idempotent : on peut le renvoyer après une coupure réseau.
 * Une partie d'un autre concours est introuvable (applyScore vérifie).
 */
export async function POST(req: NextRequest, { params }: { params: { slug: string; id: string } }) {
  return withConcours(req, params.slug, async (t) => {
    const body = await readJson<Record<string, unknown>>(req)
    const action = String(body.action ?? '')
    const clientRequestId = typeof body.clientRequestId === 'string' ? body.clientRequestId : undefined

    let actor: Actor | null = null
    if (action === 'SUBMIT' || action === 'CONFIRM') {
      const team = await getTeamSession(req, t)
      if (team) actor = { kind: 'team', teamId: team.id }
    } else {
      const staff = await getStaff(req, t)
      if (staff) actor = { kind: 'staff', name: staff.name }
    }
    if (!actor) return jsonError('Non autorisé — reconnectez-vous', 401)

    let input: ScoreInput
    switch (action) {
      case 'SUBMIT': input = { action, us: num(body.us), them: num(body.them), clientRequestId }; break
      case 'CONFIRM': input = { action, clientRequestId }; break
      case 'STAFF_SET': input = { action, scoreA: num(body.scoreA), scoreB: num(body.scoreB), clientRequestId }; break
      case 'FORFEIT': input = { action, winner: body.winner === 'B' ? 'B' : 'A' }; break
      case 'REOPEN': input = { action }; break
      default: return jsonError('Action inconnue')
    }
    return run(() => applyScore(t.id, params.id, actor!, input))
  })
}
