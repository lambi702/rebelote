import { NextResponse, type NextRequest } from 'next/server'
import { getStaff, withConcours } from '@/lib/api-helpers'

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await getStaff(req, t)
    if (!staff) return NextResponse.json({ error: 'Non connecté' }, { status: 401 })
    return NextResponse.json({ ...staff, role: staff.legacyRole, tournamentRole: staff.role })
  })
}
