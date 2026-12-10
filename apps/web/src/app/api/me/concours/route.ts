import { NextResponse, type NextRequest } from 'next/server'
import { getSessionUser } from '@/lib/accounts'
import { jsonError } from '@/lib/api-helpers'
import { listMyTournaments } from '@/lib/concours'

export const dynamic = 'force-dynamic'

/** « Mes concours » : ceux où j'ai un rôle (propriétaire, co-organisateur, arbitre). */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers)
  if (!user) return jsonError('Non connecté', 401)
  return NextResponse.json({ user: { name: user.name, emailVerified: user.emailVerified }, concours: await listMyTournaments(user.id) })
}
