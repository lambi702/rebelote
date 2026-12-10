import type { NextRequest } from 'next/server'
import { isResponse, readJson, requireOrganizer, withConcours } from '@/lib/api-helpers'
import { draftBrackets, EngineError, parseDraft, updateDraft } from '@/lib/engine'
import { num, run } from '@/lib/route'

/**
 * Composition des tableaux (prévisualisation) — organisateurs uniquement.
 * - compose : { mainSize, losersSize } → propose les rangs 1..Q et Q+1..Q+L
 * - update  : { draft: { main, losers } } → têtes de série modifiées à la main
 * La publication passe par …/actions (action "brackets").
 */
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const body = await readJson<Record<string, unknown>>(req)
    return run(async () => {
      if (body.action === 'compose') return draftBrackets(t.id, num(body.mainSize, 0), num(body.losersSize, 0))
      if (body.action === 'update') {
        const draft = parseDraft(body.draft)
        if (!draft) throw new EngineError('Composition invalide')
        return updateDraft(t.id, draft)
      }
      throw new EngineError('Action inconnue')
    })
  })
}
