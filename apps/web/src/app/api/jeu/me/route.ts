import { NextResponse, type NextRequest } from 'next/server'
import { getPlayer } from '@/lib/game-identity'

export const dynamic = 'force-dynamic'

/** Qui suis-je pour le jeu ? (compte connecté, invité, ou personne). */
export async function GET(req: NextRequest) {
  return NextResponse.json({ player: await getPlayer(req) })
}
