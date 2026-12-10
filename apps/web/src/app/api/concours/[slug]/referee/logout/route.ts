import { NextResponse, type NextRequest } from 'next/server'
import { clearSessionCookie } from '@/lib/auth'
import { withConcours } from '@/lib/api-helpers'

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  return withConcours(req, params.slug, async (t) => {
    const res = NextResponse.json({ ok: true })
    clearSessionCookie(res, 'referee', t.id)
    return res
  })
}
