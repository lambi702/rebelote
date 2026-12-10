import type { Prisma, RegistrationMode, Tournament, Visibility } from '@prisma/client'
import { z } from 'zod'
import { defaultConfig, parseConfig, type TournamentConfig } from '@rebelote/tournament/config'
import { prisma } from './prisma'
import { shortId, slugify } from './auth'
import { EngineError } from './engine'

/**
 * Concours IRL multi-organisateurs (handover §12.1–12.2) : création par
 * l'assistant, duplication, annuaire. Les opérations du jour J restent dans
 * engine.ts (inchangées, scopées par concours).
 */

export const PRESETS = {
  CLASSIQUE: {
    label: 'Concours classique 4 × 12 donnes',
    hint: '4 parties de 12 donnes, classement aux victoires puis à la différence. Pas de tableaux.',
    config: { matchMode: 'DONNES', donnesPerMatch: 12, swissRounds: 4, mainBracketSize: 0, losersBracketSize: 0 },
  },
  MELEE_TABLEAUX: {
    label: 'Mêlée + tableaux',
    hint: 'La formule Rebelote : Mêlée sans revanche, puis Tableau d’Atout et Tableau de la Rebelote.',
    config: {},
  },
  PERSONNALISE: {
    label: 'Personnalisé',
    hint: 'Tous les paramètres v1, réglables ici puis dans « Config » jusqu’au début du concours.',
    config: {},
  },
} as const satisfies Record<string, { label: string; hint: string; config: Partial<TournamentConfig> }>
export type PresetKey = keyof typeof PRESETS

const trimmed = (max: number) => z.string().trim().max(max)

export const createSchema = z.object({
  name: trimmed(60).min(2, 'Nom du concours requis (2 caractères min.)'),
  subtitle: trimmed(120).default(''),
  venueName: trimmed(80).default(''),
  venueAddress: trimmed(160).default(''),
  venueLat: z.number().min(-90).max(90).nullable().default(null),
  venueLng: z.number().min(-180).max(180).nullable().default(null),
  startsAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)).nullable().default(null),
  maxTeams: z.number().int().min(2).max(256).nullable().default(null),
  visibility: z.enum(['PUBLIC', 'UNLISTED', 'PRIVATE']).default('UNLISTED'),
  registrationMode: z.enum(['ONSITE', 'ONLINE', 'BOTH']).default('ONSITE'),
  preset: z.enum(['CLASSIQUE', 'MELEE_TABLEAUX', 'PERSONNALISE']).default('MELEE_TABLEAUX'),
  /** Paramètres « Personnalisé » + cagnotte / lots (relus par parseConfig). */
  config: z.record(z.unknown()).default({}),
})
export type CreateInput = z.input<typeof createSchema>

/** Slug lisible et unique : « la-rebelote-2026-12-09 », suffixe aléatoire si pris. */
export async function uniqueSlug(name: string, startsAt: Date | null, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const day = (startsAt ?? new Date()).toISOString().slice(0, 10)
  const base = `${slugify(name).slice(0, 40) || 'concours'}-${day}`
  if (!(await db.tournament.findUnique({ where: { slug: base }, select: { id: true } }))) return base
  for (let i = 0; i < 20; i++) {
    const s = `${base}-${shortId(4)}`
    if (!(await db.tournament.findUnique({ where: { slug: s }, select: { id: true } }))) return s
  }
  throw new EngineError('Impossible de générer une adresse unique, réessayez.', 500)
}

/**
 * Création d'un concours par un compte. Règle §12.5 : PUBLIC (listé dans
 * l'annuaire) seulement avec un email vérifié. Sans SMTP, personne ne peut
 * vérifier son email : on n'autorise alors que UNLISTED / PRIVATE (documenté).
 */
export async function createTournament(user: { id: string; emailVerified: boolean }, raw: unknown): Promise<Tournament> {
  const parsed = createSchema.safeParse(raw)
  if (!parsed.success) throw new EngineError(parsed.error.issues[0]?.message ?? 'Données invalides')
  const input = parsed.data
  if (input.visibility === 'PUBLIC' && !user.emailVerified) {
    throw new EngineError('Un concours public (listé dans l’annuaire) demande une adresse email vérifiée. Choisis « non listé » en attendant.', 403)
  }
  const startsAt = input.startsAt ? new Date(input.startsAt) : null
  if (startsAt && Number.isNaN(startsAt.getTime())) throw new EngineError('Date invalide')
  const config = parseConfig({ ...defaultConfig(), ...input.config, ...PRESETS[input.preset].config })

  return prisma.$transaction(async (tx) => {
    const slug = await uniqueSlug(input.name, startsAt, tx)
    const t = await tx.tournament.create({
      data: {
        slug, ownerId: user.id, name: input.name, subtitle: input.subtitle,
        venueName: input.venueName, venueAddress: input.venueAddress, venueLat: input.venueLat, venueLng: input.venueLng,
        startsAt, maxTeams: input.maxTeams, visibility: input.visibility as Visibility,
        registrationMode: input.registrationMode as RegistrationMode,
        config: config as unknown as Prisma.InputJsonValue,
      },
    })
    await tx.tournamentRole.create({ data: { tournamentId: t.id, userId: user.id, role: 'OWNER' } })
    return t
  })
}

/**
 * « Dupliquer ce concours » (remplace « Archiver » v1) : nouveau concours,
 * même config, même lieu, nouveau slug, date +1 mois si elle était connue.
 * L'organisateur qui duplique devient OWNER ; les co-organisateurs et les
 * arbitres PIN (même nom, même PIN) sont repris. Ni doublettes ni scores.
 */
export async function duplicateTournament(sourceId: string, user: { id: string; emailVerified: boolean }): Promise<Tournament> {
  const src = await prisma.tournament.findUnique({ where: { id: sourceId }, include: { roles: true, referees: true } })
  if (!src) throw new EngineError('Concours introuvable', 404)
  let startsAt: Date | null = null
  if (src.startsAt) {
    startsAt = new Date(src.startsAt)
    startsAt.setMonth(startsAt.getMonth() + 1)
  }
  const visibility: Visibility = src.visibility === 'PUBLIC' && !user.emailVerified ? 'UNLISTED' : src.visibility
  return prisma.$transaction(async (tx) => {
    const slug = await uniqueSlug(src.name, startsAt, tx)
    const t = await tx.tournament.create({
      data: {
        slug, ownerId: user.id, clubId: src.clubId, visibility, registrationMode: src.registrationMode,
        name: src.name, subtitle: src.subtitle, venueName: src.venueName, venueAddress: src.venueAddress,
        venueLat: src.venueLat, venueLng: src.venueLng, startsAt, maxTeams: src.maxTeams,
        config: src.config as Prisma.InputJsonValue, duplicatedFromId: src.id,
      },
    })
    await tx.tournamentRole.create({ data: { tournamentId: t.id, userId: user.id, role: 'OWNER' } })
    for (const r of src.roles) {
      if (r.userId === user.id || r.role === 'OWNER') continue
      await tx.tournamentRole.create({ data: { tournamentId: t.id, userId: r.userId, role: r.role } })
    }
    if (src.ownerId !== user.id) {
      // L'ancien propriétaire reste co-organisateur du nouveau concours.
      await tx.tournamentRole.upsert({
        where: { tournamentId_userId: { tournamentId: t.id, userId: src.ownerId } },
        create: { tournamentId: t.id, userId: src.ownerId, role: 'CO_ORGANIZER' }, update: {},
      })
    }
    for (const r of src.referees) await tx.referee.create({ data: { tournamentId: t.id, name: r.name, pinHash: r.pinHash } })
    return t
  })
}

/** Annuaire : concours PUBLIC à venir (ou du jour), filtrables par dates. */
export async function listPublicTournaments(opts: { from?: Date; to?: Date; limit?: number } = {}) {
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const from = opts.from ?? startOfToday
  const rows = await prisma.tournament.findMany({
    where: { visibility: 'PUBLIC', startsAt: { gte: from, ...(opts.to ? { lte: opts.to } : {}) } },
    orderBy: { startsAt: 'asc' },
    take: opts.limit ?? 100,
    include: { _count: { select: { teams: true } } },
  })
  return rows.map(publicSummary)
}

export function publicSummary(t: Tournament & { _count?: { teams: number } }) {
  return {
    slug: t.slug, name: t.name, subtitle: t.subtitle, venueName: t.venueName, venueAddress: t.venueAddress,
    venueLat: t.venueLat, venueLng: t.venueLng,
    startsAt: t.startsAt?.toISOString() ?? null, maxTeams: t.maxTeams, teamCount: t._count?.teams ?? null,
    phase: t.phase, visibility: t.visibility, registrationMode: t.registrationMode,
  }
}
export type ConcoursSummary = ReturnType<typeof publicSummary>

/** Concours dont l'utilisateur est staff, les plus récents d'abord. */
export async function listMyTournaments(userId: string) {
  const roles = await prisma.tournamentRole.findMany({
    where: { userId },
    include: { tournament: { include: { _count: { select: { teams: true } } } } },
    orderBy: { tournament: { createdAt: 'desc' } },
  })
  return roles.map((r) => ({ role: r.role, ...publicSummary(r.tournament), createdAt: r.tournament.createdAt.toISOString() }))
}
