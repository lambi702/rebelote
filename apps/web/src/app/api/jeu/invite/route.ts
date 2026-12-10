import { NextResponse, type NextRequest } from 'next/server'
import { jsonError, readJson } from '@/lib/api-helpers'
import { cleanName, getPlayer, rateLimited, setGuest } from '@/lib/game-identity'

export const dynamic = 'force-dynamic'

/**
 * Invité : « tape juste ton prénom ». Crée (ou renomme) l'identité invitée.
 * Un compte connecté garde son nom de compte.
 */
export async function POST(req: NextRequest) {
  const body = await readJson<{ name?: string }>(req)
  const name = cleanName(body.name)
  if (!name) return jsonError('Ton prénom, juste pour qu’on sache qui joue.')
  const current = await getPlayer(req)
  if (current?.kind === 'user') return NextResponse.json({ player: current })
  if (!current && rateLimited(req, 'guest', 30, 60 * 60_000)) return jsonError('Trop d’essais, réessaie dans un moment.', 429)
  const res = NextResponse.json({ ok: true })
  const player = await setGuest(req, res, name)
  const out = NextResponse.json({ player })
  for (const c of res.cookies.getAll()) out.cookies.set(c)
  return out
}
