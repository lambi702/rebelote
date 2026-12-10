import { jwtVerify } from 'jose'
import type { TicketClaims } from '@rebelote/shared'
import { config } from './config'

const SECRET = new TextEncoder().encode(config.ticketSecret)

/** Vérifie un ticket WS signé par apps/web (HS256, audience « game », durée courte). */
export async function verifyTicket(token: string | null | undefined): Promise<TicketClaims | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, SECRET, { audience: 'rebelote-game', issuer: 'rebelote-web' })
    if (typeof payload.sub !== 'string' || !/^[ug]:[A-Za-z0-9_-]{6,64}$/.test(payload.sub)) return null
    if (typeof payload.name !== 'string' || !payload.name.trim()) return null
    const kind = payload.sub.startsWith('u:') ? 'user' : 'guest'
    return { sub: payload.sub, name: payload.name.trim().slice(0, 24), kind }
  } catch {
    return null
  }
}
