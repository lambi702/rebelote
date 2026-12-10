import { NextResponse, type NextRequest } from 'next/server'
import { isResponse, jsonError, readJson, requireOrganizer, requireStaffOf, withConcours } from '@/lib/api-helpers'
import { getSessionUser } from '@/lib/accounts'
import { duplicateTournament } from '@/lib/concours'
import {
  EngineError, finishTournament, generateSwissRound, publishBrackets, publishNextWave, resetTournament, setSimulation,
  simulatePending, timerAction,
} from '@/lib/engine'
import { num, run } from '@/lib/route'

type P = { params: { slug: string } }

/**
 * Actions de pilotage d'un concours. Organisateurs (OWNER / CO_ORGANIZER)
 * uniquement, sauf le chrono (tout le staff, arbitres compris).
 * - generate : (re)génère la prévisualisation du prochain tour de Mêlée
 * - brackets : publie les tableaux (vague 1) ; wave : vague suivante
 * - finish, reset-rounds, reset-all, simulation, simulate
 * - duplicate : « Dupliquer ce concours » (remplace « Archiver » v1)
 * - timer : pause | resume | add | restart | stop
 */
export async function POST(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const body = await readJson<Record<string, unknown>>(req)
    const action = String(body.action ?? '')

    if (action === 'timer') {
      const staff = await requireStaffOf(req, t)
      if (isResponse(staff)) return staff
      const op = String(body.op ?? '') as 'pause' | 'resume' | 'add' | 'restart' | 'stop'
      if (!['pause', 'resume', 'add', 'restart', 'stop'].includes(op)) return jsonError('Opération inconnue')
      return run(() => timerAction(t.id, op, num(body.minutes, 5)))
    }

    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const by = staff.name
    if (action === 'duplicate') {
      const user = await getSessionUser(req.headers)
      if (!user) return jsonError('Connectez-vous avec votre compte', 401)
      return run(async () => {
        const copy = await duplicateTournament(t.id, user)
        return { slug: copy.slug }
      })
    }
    return run(async () => {
      switch (action) {
        case 'generate': return { roundId: await generateSwissRound(t.id) }
        case 'brackets': return publishBrackets(t.id, by)
        case 'wave': return publishNextWave(t.id, by)
        case 'finish': return finishTournament(t.id, by)
        case 'reset-rounds': return resetTournament(t.id, 'rounds')
        case 'reset-all': return resetTournament(t.id, 'all')
        case 'simulation':
          await setSimulation(t.id, Boolean(body.enabled))
          return NextResponse.json({ ok: true })
        case 'simulate': return { filled: await simulatePending(t.id) }
        default: throw new EngineError('Action inconnue')
      }
    })
  })
}
