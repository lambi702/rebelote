import { SignJWT, jwtVerify } from 'jose'
import bcrypt from 'bcryptjs'
import { randomInt } from 'node:crypto'
import type { NextResponse } from 'next/server'

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-secret-change-me')

/**
 * Sessions « sans compte » des concours IRL (v1), désormais SCOPÉES AU CONCOURS :
 * - arbitre (nom + PIN) : cookie `rb_ref_<tournamentId>`, 14 h ;
 * - doublette (PIN) : cookie `rb_team_<tournamentId>`, 24 h.
 * Le JWT porte aussi `tid` : un jeton d'un concours est refusé sur un autre,
 * même si on recopie le cookie sous un autre nom.
 * Les organisateurs passent par les comptes (Better Auth, voir accounts.ts).
 */
export type PinRole = 'referee' | 'team'

export const cookieName = (role: PinRole, tournamentId: string) => `${role === 'referee' ? 'rb_ref' : 'rb_team'}_${tournamentId}`

/** Durée des sessions (secondes) : une soirée pour l'arbitre, 24 h pour une doublette. */
export const SESSION_TTL: Record<PinRole, number> = {
  referee: 60 * 60 * 14,
  team: 60 * 60 * 24,
}

export async function signSession(role: PinRole, id: string, tournamentId: string): Promise<string> {
  return new SignJWT({ role, sub: id, tid: tournamentId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL[role]}s`)
    .sign(SECRET)
}

export async function verifySession(token: string, expectedRole: PinRole, tournamentId: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET)
    if (payload.role !== expectedRole || payload.tid !== tournamentId || typeof payload.sub !== 'string') return null
    return payload.sub
  } catch {
    return null
  }
}

type CookieSource = { cookies: { get(name: string): { value: string } | undefined } }

export async function getSessionId(req: CookieSource, role: PinRole, tournamentId: string): Promise<string | null> {
  const token = req.cookies.get(cookieName(role, tournamentId))?.value
  if (!token) return null
  return verifySession(token, role, tournamentId)
}

export async function setSessionCookie(res: NextResponse, role: PinRole, id: string, tournamentId: string) {
  res.cookies.set(cookieName(role, tournamentId), await signSession(role, id, tournamentId), {
    // `secure` sauf en dev http (localhost l'accepte de toute façon dans Chrome, pas Safari).
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_TTL[role],
  })
}

export function clearSessionCookie(res: NextResponse, role: PinRole, tournamentId: string) {
  res.cookies.set(cookieName(role, tournamentId), '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 })
}

export function hashSecret(secret: string): Promise<string> {
  return bcrypt.hash(secret, 10)
}

export function verifySecret(secret: string, hash: string): Promise<boolean> {
  return bcrypt.compare(secret, hash)
}

export function generatePin(length: number): string {
  let pin = String(randomInt(1, 10)) // pas de 0 en tête : se dicte mieux
  for (let i = 1; i < length; i++) pin += String(randomInt(10))
  return pin
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40)
}

/** Mot de passe lisible à dicter/recopier (sans 0/O, 1/l/i) : "abcd-efgh-jkmn". */
export function generatePassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const group = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')
  return `${group()}-${group()}-${group()}`
}

/** Identifiant court et non devinable pour les slugs : "k3m9". */
export function shortId(length = 4): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  return Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('')
}
