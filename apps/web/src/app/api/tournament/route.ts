import { NextResponse, type NextRequest } from 'next/server'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { jsonError, readJson, requireAdmin } from '@/lib/api-helpers'
import { getActiveTournament } from '@/lib/engine'
import { invalidateLive } from '@/lib/live'
import { parseConfig } from '@rebelote/tournament/config'

/**
 * Config du tournoi (organisateur uniquement). Les paramètres d'une phase
 * déjà commencée sont figés : on ne change pas les règles de la Mêlée en
 * cours de route (le format des tableaux reste modifiable jusqu'à leur
 * publication). Nom, sous-titre, cagnotte et affichage restent libres.
 */
const SWISS_KEYS = ['matchMode', 'donnesPerMatch', 'targetPoints', 'window', 'tiebreakers', 'byeScoring', 'marginCap'] as const
const BRACKET_KEYS = ['mainBracketSize', 'losersBracketSize', 'bracketMatchMode', 'bracketDonnes', 'bracketTargetPoints', 'thirdPlaceMatch', 'eagerBracket'] as const

export async function PATCH(req: NextRequest) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const body = await readJson<{ name?: string; subtitle?: string; config?: Record<string, unknown> }>(req)
  const t = await getActiveTournament()
  const current = parseConfig(t.config)
  const data: Prisma.TournamentUpdateInput = {}
  if (typeof body.name === 'string') data.name = body.name.trim().slice(0, 60) || 'La Rebelote'
  if (typeof body.subtitle === 'string') data.subtitle = body.subtitle.trim().slice(0, 120)

  if (body.config && typeof body.config === 'object') {
    const merged = { ...current, ...body.config }
    const locked: string[] = []
    if (t.phase !== 'SETUP') for (const k of SWISS_KEYS) if (JSON.stringify(merged[k]) !== JSON.stringify(current[k])) locked.push(k)
    if (t.phase === 'BRACKETS' || t.phase === 'FINISHED') for (const k of BRACKET_KEYS) if (JSON.stringify(merged[k]) !== JSON.stringify(current[k])) locked.push(k)
    if (locked.length) return jsonError(`Phase déjà commencée : impossible de changer ${locked.join(', ')}.`, 409)
    const next = parseConfig(merged)
    data.config = next as unknown as Prisma.InputJsonValue
  }
  await prisma.tournament.update({ where: { id: t.id }, data })
  invalidateLive()
  return NextResponse.json({ ok: true })
}
