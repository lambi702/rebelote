import { NextResponse, type NextRequest } from 'next/server'
import { jsonError } from '@/lib/api-helpers'
import { getPlayer, signTicket } from '@/lib/game-identity'

export const dynamic = 'force-dynamic'

/**
 * Ticket WS court (2 min) pour apps/game. `wsUrl` vide = même origine (`/ws`,
 * routé par Caddy vers le service game) ; GAME_WS_URL le force (dev local).
 */
export async function POST(req: NextRequest) {
  const player = await getPlayer(req)
  if (!player) return jsonError('Dis-nous d’abord ton prénom.', 401)
  return NextResponse.json(
    { ticket: await signTicket(player), wsUrl: process.env.GAME_WS_URL ?? '', player },
    { headers: { 'cache-control': 'no-store' } },
  )
}
