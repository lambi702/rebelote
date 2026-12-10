import { NextResponse, type NextRequest } from 'next/server'
import { getLiveState } from '@/lib/live'
import { withConcours } from '@/lib/api-helpers'

export const dynamic = 'force-dynamic'

// Public (sauf concours PRIVATE) : tout ce qui est affiché sur l'écran géant / le classement.
// Jamais de PIN ni de donnée d'inscription ici.
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) =>
    NextResponse.json(await getLiveState(t.id), { headers: { 'Cache-Control': 'no-store' } }), { mustView: true })
}
