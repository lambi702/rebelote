import { NextResponse, type NextRequest } from 'next/server'
import { getSessionUser } from '@/lib/accounts'
import { jsonError, readJson } from '@/lib/api-helpers'
import { anonymizeUser } from '@/lib/users'

/**
 * RGPD : suppression de compte = ANONYMISATION (§3). La ligne `user` reste
 * (les concours organisés gardent un propriétaire, leurs résultats restent
 * pour les autres) mais tout ce qui identifie la personne est effacé :
 * nom → « Joueur supprimé », email et pseudo remplacés, région effacée,
 * méthodes de connexion et sessions supprimées, rôles sur les concours retirés.
 * Confirmation : taper SUPPRIMER.
 */
export async function POST(req: NextRequest) {
  const s = await getSessionUser(req.headers)
  if (!s) return jsonError('Non connecté', 401)
  const { confirm } = await readJson<{ confirm?: string }>(req)
  if (confirm !== 'SUPPRIMER') return jsonError('Tape SUPPRIMER pour confirmer')
  await anonymizeUser(s.id)
  const res = NextResponse.json({ ok: true })
  for (const name of ['rb.session_token', '__Secure-rb.session_token', 'rb.session_data']) res.cookies.set(name, '', { path: '/', maxAge: 0 })
  return res
}
