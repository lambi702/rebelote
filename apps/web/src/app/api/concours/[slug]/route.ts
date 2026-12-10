import { NextResponse, type NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { canView, getStaff, getTeamSession, isResponse, jsonError, readJson, requireOrganizer, withConcours } from '@/lib/api-helpers'
import { getSessionUser } from '@/lib/accounts'
import { publicSummary } from '@/lib/concours'
import { invalidateLive } from '@/lib/live'
import { parseConfig } from '@rebelote/tournament/config'

type P = { params: { slug: string } }

/** Fiche publique d'un concours + ce que le visiteur peut y faire. */
export async function GET(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    if (!(await canView(req, t))) return jsonError('Concours introuvable', 404)
    const [staff, team, count] = await Promise.all([getStaff(req, t), getTeamSession(req, t), prisma.team.count({ where: { tournamentId: t.id } })])
    return NextResponse.json({
      ...publicSummary({ ...t, _count: { teams: count } }),
      viewer: { staff: staff ? { role: staff.role, isOrganizer: staff.isOrganizer, name: staff.name } : null, teamSlug: team?.slug ?? null },
    }, { headers: { 'Cache-Control': 'no-store' } })
  })
}

/**
 * Config du concours (organisateurs uniquement). Les paramètres d'une phase
 * déjà commencée sont figés : on ne change pas les règles de la Mêlée en
 * cours de route (le format des tableaux reste modifiable jusqu'à leur
 * publication). Nom, lieu, date, visibilité, cagnotte et affichage restent libres.
 */
const SWISS_KEYS = ['matchMode', 'donnesPerMatch', 'targetPoints', 'window', 'tiebreakers', 'byeScoring', 'marginCap'] as const
const BRACKET_KEYS = ['mainBracketSize', 'losersBracketSize', 'bracketMatchMode', 'bracketDonnes', 'bracketTargetPoints', 'thirdPlaceMatch', 'eagerBracket'] as const

export async function PATCH(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const body = await readJson<Record<string, unknown> & { config?: Record<string, unknown> }>(req)
    const current = parseConfig(t.config)
    const data: Prisma.TournamentUpdateInput = {}
    const str = (k: string, max: number) => typeof body[k] === 'string' ? (body[k] as string).trim().slice(0, max) : undefined
    if (str('name', 60) !== undefined) data.name = str('name', 60) || 'La Rebelote'
    if (str('subtitle', 120) !== undefined) data.subtitle = str('subtitle', 120)
    if (str('venueName', 80) !== undefined) data.venueName = str('venueName', 80)
    if (str('venueAddress', 160) !== undefined) data.venueAddress = str('venueAddress', 160)
    if ('startsAt' in body) {
      const d = body.startsAt ? new Date(String(body.startsAt)) : null
      if (d && Number.isNaN(d.getTime())) return jsonError('Date invalide')
      data.startsAt = d
    }
    if ('maxTeams' in body) {
      const n = body.maxTeams === null || body.maxTeams === '' ? null : Number(body.maxTeams)
      if (n !== null && (!Number.isInteger(n) || n < 2 || n > 256)) return jsonError('Nombre max de doublettes : 2 à 256')
      data.maxTeams = n
    }
    if ('registrationMode' in body && ['ONSITE', 'ONLINE', 'BOTH'].includes(String(body.registrationMode))) {
      data.registrationMode = body.registrationMode as 'ONSITE' | 'ONLINE' | 'BOTH'
    }
    if ('visibility' in body && ['PUBLIC', 'UNLISTED', 'PRIVATE'].includes(String(body.visibility))) {
      if (body.visibility === 'PUBLIC' && t.visibility !== 'PUBLIC') {
        const user = await getSessionUser(req.headers)
        if (!user?.emailVerified) return jsonError('Un concours public demande une adresse email vérifiée.', 403)
      }
      data.visibility = body.visibility as 'PUBLIC' | 'UNLISTED' | 'PRIVATE'
    }

    if (body.config && typeof body.config === 'object') {
      const merged = { ...current, ...body.config }
      const locked: string[] = []
      if (t.phase !== 'SETUP') for (const k of SWISS_KEYS) if (JSON.stringify(merged[k]) !== JSON.stringify(current[k])) locked.push(k)
      if (t.phase === 'BRACKETS' || t.phase === 'FINISHED') for (const k of BRACKET_KEYS) if (JSON.stringify(merged[k]) !== JSON.stringify(current[k])) locked.push(k)
      if (locked.length) return jsonError(`Phase déjà commencée : impossible de changer ${locked.join(', ')}.`, 409)
      data.config = parseConfig(merged) as unknown as Prisma.InputJsonValue
    }
    await prisma.tournament.update({ where: { id: t.id }, data })
    invalidateLive(t.id)
    return NextResponse.json({ ok: true })
  })
}

/** Suppression définitive : OWNER uniquement, et seulement avant le premier tour publié. */
export async function DELETE(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await getStaff(req, t)
    if (staff?.role !== 'OWNER') return jsonError('Réservé au propriétaire du concours', 403)
    const published = await prisma.round.count({ where: { tournamentId: t.id, publishedAt: { not: null } } })
    if (published > 0) return jsonError('Le concours a commencé : on le garde (résultats). Utilise plutôt « Tout effacer ».', 409)
    await prisma.tournament.delete({ where: { id: t.id } })
    invalidateLive(t.id)
    return NextResponse.json({ ok: true })
  })
}
