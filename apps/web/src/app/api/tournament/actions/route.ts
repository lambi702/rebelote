import type { NextRequest } from 'next/server'
import { jsonError, readJson, requireAdmin, requireStaff } from '@/lib/api-helpers'
import {
  EngineError, finishTournament, generateSwissRound, publishBrackets, publishNextWave, resetTournament, setSimulation,
  simulatePending, timerAction,
} from '@/lib/engine'
import { invalidateLive } from '@/lib/live'
import { num, run } from '@/lib/route'

/**
 * Actions de pilotage. Organisateur uniquement, sauf le chrono (tout le staff).
 * - generate : (re)génère la prévisualisation du prochain tour de Mêlée
 * - brackets : publie les tableaux (vague 1) ; wave : vague suivante
 * - finish, reset-rounds, reset-all, archive, simulation, simulate
 * - timer : pause | resume | add | restart | stop
 */
export async function POST(req: NextRequest) {
  const body = await readJson<Record<string, unknown>>(req)
  const action = String(body.action ?? '')

  if (action === 'timer') {
    if (!(await requireStaff(req))) return jsonError('Non autorisé', 403)
    const op = String(body.op ?? '') as 'pause' | 'resume' | 'add' | 'restart' | 'stop'
    if (!['pause', 'resume', 'add', 'restart', 'stop'].includes(op)) return jsonError('Opération inconnue')
    return run(() => timerAction(op, num(body.minutes, 5)))
  }

  const admin = await requireAdmin(req)
  if (!admin) return jsonError('Réservé aux organisateurs', 403)
  const by = admin.displayName
  return run(async () => {
    switch (action) {
      case 'generate': return { roundId: await generateSwissRound() }
      case 'brackets': return publishBrackets(by)
      case 'wave': return publishNextWave(by)
      case 'finish': return finishTournament(by)
      case 'reset-rounds': return resetTournament('rounds')
      case 'reset-all': return resetTournament('all')
      case 'archive': return resetTournament('archive')
      case 'simulation':
        await setSimulation(Boolean(body.enabled))
        invalidateLive()
        return { ok: true }
      case 'simulate': return { filled: await simulatePending() }
      default: throw new EngineError('Action inconnue')
    }
  })
}
