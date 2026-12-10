import type { NextRequest } from 'next/server'
import { jsonError, readJson, requireAdmin } from '@/lib/api-helpers'
import { discardPreview, EngineError, publishSwissRound, swapInPreview } from '@/lib/engine'
import { run } from '@/lib/route'

/** Prévisualisation d'un tour de Mêlée : échanger deux doublettes, publier. Organisateur uniquement. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const admin = await requireAdmin(req)
  if (!admin) return jsonError('Réservé aux organisateurs', 403)
  const body = await readJson<{ action?: string; x?: string; y?: string }>(req)
  return run(async () => {
    if (body.action === 'swap') return swapInPreview(params.id, String(body.x ?? ''), String(body.y ?? ''))
    if (body.action === 'publish') return publishSwissRound(params.id, admin.displayName)
    throw new EngineError('Action inconnue')
  })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  return run(() => discardPreview(params.id))
}
