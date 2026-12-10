import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { jsonError, readJson, requireAdmin, requireStaff, requireTeamSession } from '@/lib/api-helpers'
import { getActiveTournament } from '@/lib/engine'
import { invalidateLive } from '@/lib/live'
import { SUITS, TEAM_COLORS } from '@/lib/live-types'

const clean = (v: unknown, max = 40) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/**
 * Personnalisation (nom, couleur, symbole, joueurs) : la doublette elle-même
 * (session PIN) ou le staff. Statut (abandon / retour) : staff uniquement.
 * Le slug ne change JAMAIS (imprimé sur le QR).
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const staff = await requireStaff(req)
  const self = staff ? null : await requireTeamSession(req)
  if (!staff && self?.id !== params.id) return jsonError('Non autorisé', 403)
  const t = await getActiveTournament()
  const team = await prisma.team.findUnique({ where: { id: params.id } })
  if (!team || team.tournamentId !== t.id) return jsonError('Doublette introuvable', 404)

  const body = await readJson<Record<string, unknown>>(req)
  const data: Record<string, unknown> = {}
  if ('name' in body) data.name = clean(body.name)
  if ('player1' in body) data.player1 = clean(body.player1)
  if ('player2' in body) data.player2 = clean(body.player2)
  if ('suit' in body && (SUITS as readonly string[]).includes(String(body.suit))) data.suit = String(body.suit)
  if ('color' in body && (TEAM_COLORS.includes(String(body.color)) || /^#[0-9a-f]{6}$/i.test(String(body.color)))) data.color = String(body.color)
  if (staff && 'status' in body && ['ACTIVE', 'WITHDRAWN'].includes(String(body.status))) data.status = String(body.status)

  const updated = await prisma.team.update({ where: { id: team.id }, data })
  if (data.status) {
    await prisma.activity.create({
      data: {
        tournamentId: t.id, kind: 'INFO', by: staff?.name,
        title: data.status === 'WITHDRAWN' ? 'Abandon' : 'Retour en jeu',
        detail: `${updated.name || `Doublette n°${updated.seedOrder}`}`, teamId: team.id,
      },
    })
  }
  invalidateLive()
  return NextResponse.json({ ok: true })
}

/** Suppression : organisateur, et seulement si la doublette n'a jamais été appariée. */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const used = await prisma.match.count({ where: { OR: [{ teamAId: params.id }, { teamBId: params.id }] } })
  if (used > 0) return jsonError('Déjà appariée : utilisez « Abandon » plutôt que supprimer.', 409)
  await prisma.team.delete({ where: { id: params.id } }).catch(() => null)
  invalidateLive()
  return NextResponse.json({ ok: true })
}
