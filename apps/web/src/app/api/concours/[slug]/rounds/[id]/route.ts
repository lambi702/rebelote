import type { NextRequest } from 'next/server'
import { isResponse, readJson, requireOrganizer, withConcours } from '@/lib/api-helpers'
import { discardPreview, EngineError, publishSwissRound, swapInPreview } from '@/lib/engine'
import { run } from '@/lib/route'

type P = { params: { slug: string; id: string } }

/** Prévisualisation d'un tour de Mêlée : échanger deux doublettes, publier. Organisateurs uniquement. */
export async function POST(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const body = await readJson<{ action?: string; x?: string; y?: string }>(req)
    return run(async () => {
      if (body.action === 'swap') return swapInPreview(t.id, params.id, String(body.x ?? ''), String(body.y ?? ''))
      if (body.action === 'publish') return publishSwissRound(t.id, params.id, staff.name)
      throw new EngineError('Action inconnue')
    })
  })
}

export async function DELETE(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    return run(() => discardPreview(t.id, params.id))
  })
}
