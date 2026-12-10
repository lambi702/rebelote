import { SignJWT, jwtVerify } from 'jose'
import { randomBytes } from 'node:crypto'
import type { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from './accounts'

/**
 * Identité de jeu (phase 1) : un compte connecté OU un invité avec un simple
 * prénom. Les potes ne doivent pas créer de compte pour jouer.
 *
 * - Invité : cookie httpOnly `rb_guest` (JWT { gid, name }, 1 an). Le prénom est
 *   aussi gardé dans localStorage côté client pour pré-remplir le champ.
 * - Ticket WS : JWT HS256 de 2 minutes (aud rebelote-game), vérifié par apps/game.
 *   Pas de cookie envoyé au serveur de jeu.
 */
export type Player = { id: string; name: string; kind: 'user' | 'guest' }

const GUEST_COOKIE = 'rb_guest'
const GUEST_TTL = 60 * 60 * 24 * 365
const guestSecret = () => new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-secret-change-me')
const ticketSecret = () => new TextEncoder().encode(process.env.GAME_TICKET_SECRET || process.env.JWT_SECRET || 'dev-secret-change-me')

/** Prénom affichable : 1 à 16 caractères, espaces normalisés, pas de caractères de contrôle. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const n = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim()
  return n.length >= 1 ? n : null
}

/** Nom court d'un compte : le premier mot (« Romain Lambermont » → « Romain »). */
export const shortName = (full: string) => cleanName(full.split(' ')[0]) ?? 'Joueur'

async function readGuest(req: NextRequest): Promise<{ gid: string; name: string } | null> {
  const token = req.cookies.get(GUEST_COOKIE)?.value
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, guestSecret(), { audience: 'rebelote-guest' })
    if (typeof payload.gid !== 'string' || typeof payload.name !== 'string') return null
    return { gid: payload.gid, name: payload.name }
  } catch {
    return null
  }
}

export async function getPlayer(req: NextRequest): Promise<Player | null> {
  const user = await getSessionUser(req.headers)
  if (user) return { id: `u:${user.id}`, name: shortName(user.name), kind: 'user' }
  const g = await readGuest(req)
  return g ? { id: `g:${g.gid}`, name: g.name, kind: 'guest' } : null
}

/** Crée ou renomme l'invité (garde le même identifiant s'il existe déjà). */
export async function setGuest(req: NextRequest, res: NextResponse, name: string): Promise<Player> {
  const existing = await readGuest(req)
  const gid = existing?.gid ?? randomBytes(12).toString('base64url')
  const token = await new SignJWT({ gid, name })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience('rebelote-guest')
    .setIssuedAt()
    .setExpirationTime(`${GUEST_TTL}s`)
    .sign(guestSecret())
  res.cookies.set(GUEST_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: GUEST_TTL })
  return { id: `g:${gid}`, name, kind: 'guest' }
}

export async function signTicket(p: Player): Promise<string> {
  return new SignJWT({ name: p.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(p.id)
    .setAudience('rebelote-game')
    .setIssuer('rebelote-web')
    .setIssuedAt()
    .setExpirationTime('120s')
    .sign(ticketSecret())
}

/** Limiteur en mémoire (par IP) pour la création de tables et d'invités. */
const hits = new Map<string, number[]>()
export function rateLimited(req: NextRequest, bucket: string, max: number, windowMs: number): boolean {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local'
  const key = `${bucket}:${ip}`
  const now = Date.now()
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (arr.length >= max) {
    hits.set(key, arr)
    return true
  }
  arr.push(now)
  hits.set(key, arr)
  if (hits.size > 5000) hits.clear()
  return false
}
