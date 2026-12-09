import type { NextRequest } from 'next/server'
import { jsonError, readJson, requireAdmin } from '@/lib/api-helpers'
import { draftBrackets, EngineError, parseDraft, updateDraft } from '@/lib/engine'
import { num, run } from '@/lib/route'

/**
 * Composition des tableaux (prévisualisation) — organisateur uniquement.
 * - compose : { mainSize, losersSize } → propose les rangs 1..Q et Q+1..Q+L
 * - update  : { draft: { main, losers } } → têtes de série modifiées à la main
 * La publication passe par /api/tournament/actions (action "brackets").
 */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const body = await readJson<Record<string, unknown>>(req)
  return run(async () => {
    if (body.action === 'compose') return draftBrackets(num(body.mainSize, 0), num(body.losersSize, 0))
    if (body.action === 'update') {
      const draft = parseDraft(body.draft)
      if (!draft) throw new EngineError('Composition invalide')
      return updateDraft(draft)
    }
    throw new EngineError('Action inconnue')
  })
}
