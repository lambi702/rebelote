import { NextResponse, type NextRequest } from 'next/server'
import { getSessionUser } from '@/lib/accounts'
import { jsonError, readJson } from '@/lib/api-helpers'
import { createTournament, listPublicTournaments } from '@/lib/concours'
import { run } from '@/lib/route'

export const dynamic = 'force-dynamic'

/** Annuaire : concours publics à venir. ?from=AAAA-MM-JJ&to=AAAA-MM-JJ */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams
  const day = (v: string | null, end = false) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined
    const d = new Date(`${v}T${end ? '23:59:59' : '00:00:00'}`)
    return Number.isNaN(d.getTime()) ? undefined : d
  }
  return NextResponse.json(await listPublicTournaments({ from: day(q.get('from')), to: day(q.get('to'), true) }))
}

/** « Organiser un concours » : réservé aux comptes connectés. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req.headers)
  if (!user) return jsonError('Connecte-toi pour organiser un concours', 401)
  const body = await readJson(req)
  return run(async () => {
    const t = await createTournament(user, body)
    return { slug: t.slug }
  })
}
