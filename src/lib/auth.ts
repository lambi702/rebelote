import { SignJWT, jwtVerify } from 'jose'
import bcrypt from 'bcryptjs'
import { randomInt } from 'node:crypto'
import type { NextRequest, NextResponse } from 'next/server'

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-secret-change-me')

export type Role = 'admin' | 'referee' | 'team'

export const COOKIE_NAMES: Record<Role, string> = {
  admin: 'rb_admin_session',
  referee: 'rb_ref_session',
  team: 'rb_team_session',
}

/** Durée des sessions (secondes) : une soirée pour le staff, 24 h pour une doublette. */
export const SESSION_TTL: Record<Role, number> = {
  admin: 60 * 60 * 14,
  referee: 60 * 60 * 14,
  team: 60 * 60 * 24,
}

export async function signSession(role: Role, id: string): Promise<string> {
  return new SignJWT({ role, sub: id })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL[role]}s`)
    .sign(SECRET)
}

export async function verifySession(token: string, expectedRole: Role): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET)
    if (payload.role !== expectedRole || typeof payload.sub !== 'string') return null
    return payload.sub
  } catch {
    return null
  }
}

export async function getSessionId(req: NextRequest, role: Role): Promise<string | null> {
  const token = req.cookies.get(COOKIE_NAMES[role])?.value
  if (!token) return null
  return verifySession(token, role)
}

export async function setSessionCookie(res: NextResponse, role: Role, id: string) {
  res.cookies.set(COOKIE_NAMES[role], await signSession(role, id), {
    // `secure` sauf en dev http (localhost l'accepte de toute façon dans Chrome, pas Safari).
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_TTL[role],
  })
}

export function clearSessionCookie(res: NextResponse, role: Role) {
  res.cookies.set(COOKIE_NAMES[role], '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 })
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
