import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/accounts'
import { jsonError } from '@/lib/api-helpers'

export const dynamic = 'force-dynamic'

/** RGPD : export de mes données (JSON). Jamais de hash ni de jeton. */
export async function GET(req: NextRequest) {
  const s = await getSessionUser(req.headers)
  if (!s) return jsonError('Non connecté', 401)
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: s.id },
    include: {
      accounts: { select: { providerId: true, createdAt: true } },
      sessions: { select: { createdAt: true, expiresAt: true, ipAddress: true, userAgent: true } },
      roles: { include: { tournament: { select: { slug: true, name: true, startsAt: true, venueName: true } } } },
      ownedTournaments: { select: { slug: true, name: true, startsAt: true, venueName: true, venueAddress: true, visibility: true, createdAt: true } },
    },
  })
  const data = {
    exportedAt: new Date().toISOString(),
    profile: { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, username: u.displayUsername ?? u.username, region: u.region, ageConfirmedAt: u.ageConfirmedAt, createdAt: u.createdAt },
    loginMethods: u.accounts,
    sessions: u.sessions,
    tournamentRoles: u.roles.map((r) => ({ role: r.role, since: r.createdAt, tournament: r.tournament })),
    ownedTournaments: u.ownedTournaments,
  }
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="rebelote-mes-donnees-${new Date().toISOString().slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  })
}
