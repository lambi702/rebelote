import { randomInt } from 'node:crypto'
import { Prisma, type Match, type Round, type Team, type Tournament } from '@prisma/client'
import { prisma } from './prisma'
import { generatePin, shortId, slugify } from './auth'
import { invalidateLive } from './live-cache'
import { effectiveSwissRounds, parseConfig, type TournamentConfig } from '@rebelote/tournament/config'
import { computeStandings, pairKey, type RankMatch } from '@rebelote/tournament/ranking'
import { pairRound, shuffle } from '@rebelote/tournament/pairing'
import { buildBracket, bracketDepthOf, roundLabel, type BracketMatchSpec } from '@rebelote/tournament/bracket'
import { checkScore, forfeitScore, type ScoreRules } from '@rebelote/tournament/validate-score'
import { applyFlow, toAB, type FlowAction, type FlowState, type Score } from '@rebelote/tournament/score-flow'
import { teamName } from './live-types'

/**
 * Toutes les écritures « métier » du tournoi. Les routes API restent fines :
 * elles authentifient puis appellent ces fonctions. Chaque opération qui
 * modifie la structure (tours, tableaux) verrouille la ligne Tournament ;
 * chaque soumission de score verrouille la ligne Match (SELECT … FOR UPDATE).
 */

export class EngineError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

type Db = Prisma.TransactionClient | typeof prisma
type Tx = Prisma.TransactionClient
type RoundWithMatches = Round & { matches: Match[] }

export const cryptoRandom = () => randomInt(0, 2 ** 32) / 2 ** 32

/** Transactions qui créent beaucoup de lignes (tableaux de 64) : marge sur un VPS lent. */
const LONG_TX = { timeout: 30_000, maxWait: 10_000 }

// --- Concours (multi-tenant) ------------------------------------------------------
// v2 : plus de « tournoi actif unique ». Chaque opération reçoit l'id du concours,
// déjà résolu (et autorisé) par la route. Le verrou reste PAR concours : aucune
// contention entre deux concours qui se jouent le même soir.

export async function getTournament(tournamentId: string, db: Db = prisma): Promise<Tournament> {
  const t = await db.tournament.findUnique({ where: { id: tournamentId } })
  if (!t) throw new EngineError('Concours introuvable', 404)
  return t
}

async function lockTournament(tx: Tx, tournamentId: string): Promise<{ t: Tournament; cfg: TournamentConfig }> {
  await tx.$executeRaw`SELECT id FROM "Tournament" WHERE id = ${tournamentId} FOR UPDATE`
  const t = await tx.tournament.findUnique({ where: { id: tournamentId } })
  if (!t) throw new EngineError('Concours introuvable', 404)
  return { t, cfg: parseConfig(t.config) }
}

export async function loadState(db: Db, tournamentId: string) {
  const [teams, rounds] = await Promise.all([
    db.team.findMany({ where: { tournamentId }, orderBy: [{ seedOrder: 'asc' }, { createdAt: 'asc' }] }),
    db.round.findMany({ where: { tournamentId }, include: { matches: true }, orderBy: [{ bracket: 'asc' }, { number: 'asc' }] }),
  ])
  return { teams, rounds }
}

export function isPlayable(m: Pick<Match, 'calledAt'>, r: Pick<Round, 'publishedAt'>) {
  return Boolean(r.publishedAt || m.calledAt)
}

export function swissStandings(teams: Team[], rounds: RoundWithMatches[], cfg: TournamentConfig) {
  const matches: RankMatch[] = []
  for (const r of rounds) {
    if (r.bracket !== 'SWISS' || !r.publishedAt) continue
    for (const m of r.matches) {
      if (m.status !== 'VALIDATED') continue
      matches.push({ round: r.number, teamAId: m.teamAId, teamBId: m.teamBId, scoreA: m.scoreA, scoreB: m.scoreB, isBye: m.isBye })
    }
  }
  return computeStandings(
    teams.map((t) => ({ id: t.id, seedOrder: t.seedOrder, withdrawn: t.status === 'WITHDRAWN' })),
    matches,
    { tiebreakers: cfg.tiebreakers, marginCap: cfg.marginCap, byeScoring: cfg.byeScoring },
  )
}

function swissHistory(rounds: RoundWithMatches[]) {
  const played = new Set<string>()
  const byeCounts = new Map<string, number>()
  for (const r of rounds) {
    if (r.bracket !== 'SWISS' || !r.publishedAt) continue
    for (const m of r.matches) {
      if (m.isBye && m.teamAId) byeCounts.set(m.teamAId, (byeCounts.get(m.teamAId) ?? 0) + 1)
      else if (m.teamAId && m.teamBId) played.add(pairKey(m.teamAId, m.teamBId))
    }
  }
  return { played, byeCounts }
}

export function rulesFor(cfg: TournamentConfig, bracket: string): ScoreRules {
  return bracket === 'SWISS'
    ? { mode: cfg.matchMode, donnes: cfg.donnesPerMatch, target: cfg.targetPoints, knockout: false }
    : { mode: cfg.bracketMatchMode, donnes: cfg.bracketDonnes, target: cfg.bracketTargetPoints, knockout: true }
}

async function addActivity(db: Db, tournamentId: string, a: { kind: string; title: string; detail?: string; teamId?: string | null; matchId?: string | null; by?: string | null }) {
  await db.activity.create({ data: { tournamentId, kind: a.kind, title: a.title, detail: a.detail ?? '', teamId: a.teamId ?? null, matchId: a.matchId ?? null, by: a.by ?? null } })
}

async function startTimer(db: Db, tournamentId: string, label: string, durationSec: number) {
  await db.tournament.update({
    where: { id: tournamentId },
    data: { timerLabel: label, timerStartedAt: new Date(), timerDurationSec: durationSec, timerPausedAt: null, timerPausedSec: 0 },
  })
}

// --- Doublettes ----------------------------------------------------------------

/**
 * Inscription d'une doublette. `online` = inscription publique en ligne (sans
 * compte) : seulement si le mode d'inscription le permet, avant le début, et
 * dans la limite de `maxTeams` (vérifiée sous le verrou du concours).
 */
export async function createTeam(tournamentId: string, input: { name?: string; player1?: string; player2?: string }, opts: { online?: boolean } = {}) {
  const name = (input.name ?? '').trim().slice(0, 40)
  const team = await prisma.$transaction(async (tx) => {
    const { t } = await lockTournament(tx, tournamentId)
    if (opts.online) {
      if (t.registrationMode === 'ONSITE') throw new EngineError('Inscriptions sur place uniquement, au comptoir.', 403)
      if (t.phase !== 'SETUP') throw new EngineError('Le concours a commencé : inscriptions en ligne closes.', 409)
      if (t.maxTeams && (await tx.team.count({ where: { tournamentId: t.id } })) >= t.maxTeams) throw new EngineError('Complet !', 409)
      if (!name) throw new EngineError('Nom de la doublette requis')
    }
    if (t.phase === 'BRACKETS' || t.phase === 'FINISHED') throw new EngineError('Les tableaux ont commencé : inscriptions closes.')
    const published = await tx.round.count({ where: { tournamentId: t.id, bracket: 'SWISS', publishedAt: { not: null } } })
    if (published >= 2) throw new EngineError('Inscriptions closes après la publication du tour 2.')
    const max = await tx.team.aggregate({ where: { tournamentId: t.id }, _max: { seedOrder: true } })
    const pins = new Set((await tx.team.findMany({ where: { tournamentId: t.id }, select: { pin: true } })).map((x) => x.pin))
    let pin = generatePin(5)
    for (let i = 0; pins.has(pin) && i < 50; i++) pin = generatePin(5)
    const slug = `${slugify(name) || 'doublette'}-${shortId(4)}`
    return tx.team.create({
      data: {
        tournamentId: t.id, slug, pin, name, seedOrder: (max._max.seedOrder ?? 0) + 1,
        player1: (input.player1 ?? '').trim().slice(0, 40), player2: (input.player2 ?? '').trim().slice(0, 40),
        suit: ['♠', '♥', '♦', '♣'][randomInt(4)],
        color: ['#c8102e', '#e8590c', '#f2b705', '#7c3aed', '#2563eb', '#0ea5e9', '#14b8a6', '#84cc16', '#db2777'][randomInt(9)],
      },
    })
  })
  invalidateLive(tournamentId)
  return team
}

// --- La Mêlée : génération, échange, publication ----------------------------------

export async function generateSwissRound(tournamentId: string) {
  const roundId = await prisma.$transaction(async (tx) => {
    const { t, cfg } = await lockTournament(tx, tournamentId)
    if (t.phase !== 'SETUP' && t.phase !== 'SWISS') throw new EngineError('La Mêlée est terminée.')
    const { teams, rounds } = await loadState(tx, t.id)
    const swiss = rounds.filter((r) => r.bracket === 'SWISS')
    for (const r of swiss.filter((x) => !x.publishedAt)) await tx.round.delete({ where: { id: r.id } })
    const published = swiss.filter((r) => r.publishedAt)
    const last = published.at(-1)
    const open = last?.matches.filter((m) => m.status !== 'VALIDATED').length ?? 0
    if (last && open > 0) throw new EngineError(`Le tour ${last.number} n'est pas terminé : ${open} partie${open > 1 ? 's' : ''} à valider (ou à déclarer forfait).`)

    const active = teams.filter((x) => x.status === 'ACTIVE')
    if (active.length < 2) throw new EngineError('Il faut au moins 2 doublettes actives.')
    const R = effectiveSwissRounds(cfg, teams.length)
    const number = published.length + 1
    if (number > R) throw new EngineError(`La Mêlée compte ${R} tours (modifiable dans la config).`)

    let order: string[]
    if (number === 1) {
      // Tirage au sort : fixe aussi seedOrder (départage final stable).
      order = shuffle(active.map((x) => x.id), cryptoRandom)
      const others = teams.filter((x) => x.status !== 'ACTIVE').map((x) => x.id)
      const all = [...order, ...others]
      for (let i = 0; i < all.length; i++) await tx.team.update({ where: { id: all[i] }, data: { seedOrder: i + 1 } })
    } else {
      const activeIds = new Set(active.map((x) => x.id))
      order = swissStandings(teams, rounds, cfg).filter((s) => activeIds.has(s.teamId)).map((s) => s.teamId)
    }
    const { played, byeCounts } = swissHistory(rounds)
    const res = pairRound({ order, played, byeCounts, window: cfg.window })
    const round = await tx.round.create({ data: { tournamentId: t.id, bracket: 'SWISS', number, windowUsed: res.windowUsed } })
    await tx.match.createMany({
      data: [
        ...res.pairs.map((p, i) => ({ roundId: round.id, table: i + 1, teamAId: p.a, teamBId: p.b, isRematch: p.isRematch })),
        ...(res.bye ? [{ roundId: round.id, teamAId: res.bye, isBye: true, status: 'VALIDATED' as const, validatedBy: 'bye' }] : []),
      ],
    })
    return round.id
  }, LONG_TX)
  return roundId
}

export async function swapInPreview(tournamentId: string, roundId: string, x: string, y: string) {
  await prisma.$transaction(async (tx) => {
    const { t } = await lockTournament(tx, tournamentId)
    const round = await tx.round.findUnique({ where: { id: roundId }, include: { matches: true } })
    if (!round || round.tournamentId !== t.id || round.bracket !== 'SWISS') throw new EngineError('Tour introuvable', 404)
    if (round.publishedAt) throw new EngineError('Tour déjà publié : on ne peut plus échanger.')
    if (x === y) return
    const mx = round.matches.find((m) => m.teamAId === x || m.teamBId === x)
    const my = round.matches.find((m) => m.teamAId === y || m.teamBId === y)
    if (!mx || !my) throw new EngineError('Doublette absente de ce tour')
    const { rounds } = await loadState(tx, t.id)
    const { played } = swissHistory(rounds)
    const repl = (m: Match, from: string, to: string) => ({
      teamAId: m.teamAId === from ? to : m.teamAId,
      teamBId: m.teamBId === from ? to : m.teamBId,
    })
    if (mx.id === my.id) {
      await tx.match.update({ where: { id: mx.id }, data: { teamAId: mx.teamBId, teamBId: mx.teamAId } })
      return
    }
    const nx = repl(mx, x, y)
    const ny = repl(my, y, x)
    for (const [m, n] of [[mx, nx], [my, ny]] as const) {
      const isRematch = Boolean(n.teamAId && n.teamBId && played.has(pairKey(n.teamAId, n.teamBId)))
      await tx.match.update({ where: { id: m.id }, data: { ...n, isRematch } })
    }
  })
}

export async function discardPreview(tournamentId: string, roundId: string) {
  await prisma.$transaction(async (tx) => {
    const { t } = await lockTournament(tx, tournamentId)
    const round = await tx.round.findUnique({ where: { id: roundId } })
    if (!round || round.tournamentId !== t.id) throw new EngineError('Tour introuvable', 404)
    if (round.publishedAt) throw new EngineError('Tour déjà publié.')
    await tx.round.delete({ where: { id: roundId } })
  })
}

export async function publishSwissRound(tournamentId: string, roundId: string, by: string) {
  await prisma.$transaction(async (tx) => {
    const { t, cfg } = await lockTournament(tx, tournamentId)
    const round = await tx.round.findUnique({ where: { id: roundId }, include: { matches: true } })
    if (!round || round.tournamentId !== t.id || round.bracket !== 'SWISS') throw new EngineError('Tour introuvable', 404)
    if (round.publishedAt) throw new EngineError('Tour déjà publié.')
    const now = new Date()
    await tx.round.update({ where: { id: roundId }, data: { publishedAt: now } })
    await tx.match.updateMany({ where: { roundId, isBye: true }, data: { validatedAt: now } })
    await tx.tournament.update({ where: { id: t.id }, data: { phase: 'SWISS' } })
    await startTimer(tx, t.id, `Tour ${round.number}`, cfg.roundDurationMin * 60)
    const bye = round.matches.find((m) => m.isBye)
    const byeTeam = bye?.teamAId ? await tx.team.findUnique({ where: { id: bye.teamAId } }) : null
    await addActivity(tx, t.id, {
      kind: 'ROUND', title: `Tour ${round.number} : à vos tables !`,
      detail: `${round.matches.filter((m) => !m.isBye).length} parties${byeTeam ? ` · Exempt : ${teamName(byeTeam)}` : ''}`, by,
    })
  })
  invalidateLive(tournamentId)
  await maybeSimulate(tournamentId)
}

// --- Encodage des scores ----------------------------------------------------------

export type Actor = { kind: 'team'; teamId: string } | { kind: 'staff'; name: string } | { kind: 'sim' }

export type ScoreInput =
  | { action: 'SUBMIT'; us: number; them: number; clientRequestId?: string }
  | { action: 'CONFIRM'; clientRequestId?: string }
  | { action: 'STAFF_SET'; scoreA: number; scoreB: number; clientRequestId?: string }
  | { action: 'FORFEIT'; winner: 'A' | 'B' }
  | { action: 'REOPEN' }

type PostEvent =
  | { kind: 'VALIDATED'; matchId: string }
  | { kind: 'DISPUTED'; matchId: string }

/**
 * `tournamentId` = concours de la route : une partie d'un autre concours est
 * introuvable (404), même pour un staff ou une doublette authentifiés ailleurs.
 */
export async function applyScore(tournamentId: string, matchId: string, actor: Actor, input: ScoreInput): Promise<{ status: string; duplicate: boolean }> {
  const clientRequestId = 'clientRequestId' in input && input.clientRequestId ? String(input.clientRequestId).slice(0, 80) : null
  let events: PostEvent[] = []
  let result: { status: string; duplicate: boolean }
  try {
    result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`
      // Idempotence (vérifiée SOUS le verrou) : un renvoi après coupure réseau ne rejoue rien.
      const owner = await tx.match.findUnique({ where: { id: matchId }, select: { round: { select: { tournamentId: true } } } })
      if (!owner || owner.round.tournamentId !== tournamentId) throw new EngineError('Partie introuvable', 404)
      if (clientRequestId) {
        const dup = await tx.scoreSubmission.findUnique({ where: { clientRequestId } })
        if (dup) {
          const m = await tx.match.findUnique({ where: { id: dup.matchId } })
          return { status: m?.status ?? 'PENDING', duplicate: true }
        }
      }
      const match = await tx.match.findUnique({
        where: { id: matchId },
        include: { round: true, submissions: { where: { cancelledAt: null }, orderBy: { createdAt: 'asc' } } },
      })
      if (!match) throw new EngineError('Partie introuvable', 404)
      const t = await tx.tournament.findUnique({ where: { id: match.round.tournamentId } })
      if (!t) throw new EngineError('Concours introuvable', 404)
      const cfg = parseConfig(t.config)
      if (!isPlayable(match, match.round)) throw new EngineError('Cette partie n’est pas encore publiée.', 409)
      if (match.isBye) throw new EngineError('Exempt : rien à encoder.', 409)
      if (!match.teamAId || !match.teamBId) throw new EngineError('Les participants ne sont pas encore connus.', 409)
      const rules = rulesFor(cfg, match.round.bracket)

      let side: 'A' | 'B' | null = null
      if (actor.kind === 'team') {
        side = match.teamAId === actor.teamId ? 'A' : match.teamBId === actor.teamId ? 'B' : null
        if (!side) throw new EngineError("Ce n'est pas votre partie.", 403)
        if (input.action !== 'SUBMIT' && input.action !== 'CONFIRM') throw new EngineError('Action réservée au staff', 403)
      } else if (input.action === 'SUBMIT' || input.action === 'CONFIRM') {
        throw new EngineError('Le staff saisit directement le score.', 400)
      }

      const last = (s: 'A' | 'B'): Score | null => {
        const sub = [...match.submissions].reverse().find((x) => x.side === s && ['SUBMIT', 'CONFIRM', 'CONTEST'].includes(x.kind))
        return sub ? { scoreA: sub.scoreA, scoreB: sub.scoreB } : null
      }
      const state: FlowState = { status: match.status, lastA: last('A'), lastB: last('B') }

      let flow: FlowAction
      let forfeit = false
      switch (input.action) {
        case 'SUBMIT': {
          const s = toAB(side!, Number(input.us), Number(input.them))
          const errs = checkScore(s.scoreA, s.scoreB, rules).errors
          if (errs.length) throw new EngineError(errs[0])
          flow = { kind: 'SUBMIT', side: side!, ...s }
          break
        }
        case 'CONFIRM':
          flow = { kind: 'CONFIRM', side: side! }
          break
        case 'STAFF_SET': {
          const s = { scoreA: Number(input.scoreA), scoreB: Number(input.scoreB) }
          const errs = checkScore(s.scoreA, s.scoreB, rules).errors
          if (errs.length) throw new EngineError(errs[0])
          flow = { kind: 'STAFF_SET', ...s }
          break
        }
        case 'FORFEIT': {
          const [w, l] = forfeitScore(rules, cfg.marginCap)
          forfeit = true
          flow = input.winner === 'A' ? { kind: 'STAFF_SET', scoreA: w, scoreB: l } : { kind: 'STAFF_SET', scoreA: l, scoreB: w }
          break
        }
        case 'REOPEN':
          if (match.status === 'PENDING' && match.submissions.length === 0) throw new EngineError('Rien à rouvrir.', 409)
          flow = { kind: 'REOPEN' }
          break
        default:
          throw new EngineError('Action inconnue')
      }
      const res = applyFlow(state, flow)
      if (!res.ok) throw new EngineError(res.error, 409)

      const now = new Date()
      const byStaff = actor.kind === 'staff' ? actor.name : actor.kind === 'sim' ? 'simulation' : null
      const byLabel = actor.kind === 'team' ? `team:${actor.teamId}` : actor.kind === 'sim' ? 'sim' : `staff:${actor.name}`

      if (res.record.kind === 'REOPEN') {
        await undoPropagation(tx, match)
        await tx.scoreSubmission.updateMany({ where: { matchId, cancelledAt: null }, data: { cancelledAt: now } })
        await tx.scoreSubmission.create({ data: { matchId, byStaff, kind: 'REOPEN', scoreA: match.scoreA ?? 0, scoreB: match.scoreB ?? 0, cancelledAt: now } })
        await tx.match.update({
          where: { id: matchId },
          data: { status: 'PENDING', scoreA: null, scoreB: null, submittedAt: null, validatedAt: null, validatedBy: null, isForfeit: false },
        })
        if (match.round.bracket === 'SWISS') await dropStalePreview(tx, match.round.tournamentId, match.round.number)
        // Rouvrir après la fin : le tournoi reprend (sinon « Résultats » s'afficherait avec une partie en cours).
        const tour = await tx.tournament.findUnique({ where: { id: match.round.tournamentId }, select: { phase: true } })
        if (tour?.phase === 'FINISHED') {
          const bracketsExist = match.round.bracket !== 'SWISS'
            || (await tx.round.count({ where: { tournamentId: match.round.tournamentId, bracket: { in: ['MAIN', 'LOSERS'] } } })) > 0
          if (match.round.bracket !== 'SWISS' || !bracketsExist) {
            await tx.tournament.update({ where: { id: match.round.tournamentId }, data: { phase: bracketsExist ? 'BRACKETS' : 'SWISS' } })
          }
        }
        return { status: 'PENDING', duplicate: false }
      }

      await tx.scoreSubmission.create({
        data: {
          matchId, side, byTeamId: actor.kind === 'team' ? actor.teamId : null, byStaff,
          kind: forfeit ? 'FORFEIT' : res.record.kind, scoreA: res.record.scoreA, scoreB: res.record.scoreB, clientRequestId,
        },
      })
      const validated = res.status === 'VALIDATED'
      await tx.match.update({
        where: { id: matchId },
        data: {
          status: res.status,
          scoreA: res.score?.scoreA ?? null,
          scoreB: res.score?.scoreB ?? null,
          submittedAt: res.status === 'SUBMITTED' || res.status === 'DISPUTED' ? (match.submittedAt ?? now) : match.submittedAt,
          validatedAt: validated ? now : null,
          validatedBy: validated ? byLabel : null,
          isForfeit: forfeit,
        },
      })
      if (validated && match.round.bracket !== 'SWISS') {
        const s = res.score!
        await propagate(tx, cfg, { ...match, scoreA: s.scoreA, scoreB: s.scoreB })
      }
      if (validated && match.round.bracket === 'SWISS' && match.status === 'VALIDATED') {
        // Correction d'un score déjà validé : la prévisualisation suivante est périmée.
        await dropStalePreview(tx, match.round.tournamentId, match.round.number)
      }
      events = validated ? [{ kind: 'VALIDATED', matchId }] : res.status === 'DISPUTED' ? [{ kind: 'DISPUTED', matchId }] : []
      return { status: res.status, duplicate: false }
    })
  } catch (err) {
    // Deux renvois simultanés du même clientRequestId : la contrainte unique tranche.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && clientRequestId) {
      const m = await prisma.match.findUnique({ where: { id: matchId } })
      return { status: m?.status ?? 'PENDING', duplicate: true }
    }
    throw err
  }
  invalidateLive(tournamentId)
  if (events.length) await afterScore(tournamentId, events, actor)
  return result
}

/** Supprime la prévisualisation du tour suivant si un score antérieur change. */
async function dropStalePreview(tx: Tx, tournamentId: string, roundNumber: number) {
  await tx.round.deleteMany({ where: { tournamentId, bracket: 'SWISS', publishedAt: null, number: { gt: roundNumber } } })
}

/** Tableaux : vainqueur → partie suivante, perdant des demies → petite finale. */
async function propagate(tx: Tx, cfg: TournamentConfig, m: Match) {
  if (m.scoreA === null || m.scoreB === null || !m.teamAId || !m.teamBId) return
  const winner = m.scoreA > m.scoreB ? m.teamAId : m.teamBId
  const loser = winner === m.teamAId ? m.teamBId : m.teamAId
  for (const [nextId, slot, team] of [[m.nextMatchId, m.nextSlot, winner], [m.loserNextMatchId, m.loserNextSlot, loser]] as const) {
    if (!nextId || !slot) continue
    await tx.$executeRaw`SELECT id FROM "Match" WHERE id = ${nextId} FOR UPDATE`
    const next = await tx.match.findUnique({ where: { id: nextId }, include: { round: true, submissions: { where: { cancelledAt: null } } } })
    if (!next) continue
    const current = slot === 'A' ? next.teamAId : next.teamBId
    if (current === team) continue
    if (current && (next.status !== 'PENDING' || next.submissions.length > 0)) {
      throw new EngineError('La partie suivante a déjà commencé avec l’autre doublette : rouvrez-la d’abord.', 409)
    }
    const data = slot === 'A' ? { teamAId: team } : { teamBId: team }
    await tx.match.update({ where: { id: nextId }, data })
    const teamA = slot === 'A' ? team : next.teamAId
    const teamB = slot === 'B' ? team : next.teamBId
    if (cfg.eagerBracket && teamA && teamB && !next.round.publishedAt && !next.calledAt) {
      await tx.match.update({ where: { id: nextId }, data: { calledAt: new Date(), table: await freeTable(tx, next.round.tournamentId) } })
    }
  }
}

async function undoPropagation(tx: Tx, m: Match) {
  for (const [nextId, slot] of [[m.nextMatchId, m.nextSlot], [m.loserNextMatchId, m.loserNextSlot]] as const) {
    if (!nextId || !slot) continue
    const next = await tx.match.findUnique({ where: { id: nextId }, include: { submissions: { where: { cancelledAt: null } } } })
    if (!next) continue
    if (next.status !== 'PENDING' || next.submissions.length > 0) {
      throw new EngineError('La partie suivante du tableau a déjà un score : rouvrez-la d’abord.', 409)
    }
    await tx.match.update({
      where: { id: nextId },
      data: { ...(slot === 'A' ? { teamAId: null } : { teamBId: null }), calledAt: null, ...(next.calledAt ? { table: null } : {}) },
    })
  }
}

/** Plus petite table libre (aucune partie jouable non terminée dessus). */
async function freeTable(tx: Tx, tournamentId: string): Promise<number> {
  const busy = await tx.match.findMany({
    where: { round: { tournamentId }, table: { not: null }, status: { not: 'VALIDATED' }, OR: [{ round: { publishedAt: { not: null } } }, { calledAt: { not: null } }] },
    select: { table: true },
  })
  const used = new Set(busy.map((b) => b.table))
  let n = 1
  while (used.has(n)) n++
  return n
}

/** Annonces (écran) et transitions automatiques après un score. Hors transaction. */
async function afterScore(tournamentId: string, events: PostEvent[], actor: Actor) {
  for (const ev of events) {
    const match = await prisma.match.findUnique({ where: { id: ev.matchId }, include: { round: true, teamA: true, teamB: true } })
    if (!match || !match.teamA || !match.teamB) continue
    const t = await prisma.tournament.findUnique({ where: { id: match.round.tournamentId } })
    if (!t) continue
    const cfg = parseConfig(t.config)
    const tid = t.id
    const by = actor.kind === 'staff' ? actor.name : null
    const where = match.table ? `table ${match.table}` : ''

    if (ev.kind === 'DISPUTED') {
      await addActivity(prisma, tid, { kind: 'DISPUTE', title: `Litige ${where}`.trim(), detail: `${teamName(match.teamA)} – ${teamName(match.teamB)}`, matchId: match.id })
      continue
    }
    const a = match.scoreA ?? 0
    const b = match.scoreB ?? 0
    const winner = a >= b ? match.teamA : match.teamB
    const loser = winner === match.teamA ? match.teamB : match.teamA
    const hi = Math.max(a, b)
    const lo = Math.min(a, b)
    if (!match.isForfeit && hi - lo >= cfg.capotThreshold) {
      await addActivity(prisma, tid, { kind: 'CAPOT', title: 'Capot !', detail: `${teamName(winner)} écrase ${teamName(loser)} ${hi}–${lo}`, teamId: winner.id, matchId: match.id, by })
    }
    if (match.round.bracket !== 'SWISS') {
      const winnerSeed = winner === match.teamA ? match.seedA : match.seedB
      const loserSeed = winner === match.teamA ? match.seedB : match.seedA
      if (winnerSeed && loserSeed && loserSeed < winnerSeed && !match.isThirdPlace) {
        await addActivity(prisma, tid, {
          kind: 'UPSET', title: 'Exploit !',
          detail: `${teamName(winner)} (tête de série n°${winnerSeed}) sort ${teamName(loser)} (n°${loserSeed})`, teamId: winner.id, matchId: match.id,
        })
      }
      if (!match.nextMatchId && !match.isThirdPlace) {
        const title = match.round.bracket === 'MAIN' ? `${teamName(winner)} remporte La Belle !` : `${teamName(winner)} remporte le Tableau de la Rebelote !`
        await addActivity(prisma, tid, { kind: 'WINNER', title, detail: `${hi}–${lo} contre ${teamName(loser)}`, teamId: winner.id, matchId: match.id })
      }
      await maybeFinish(tid)
    } else {
      await maybeAnnounceLeader(tid, match.round.number)
    }
  }
  invalidateLive(tournamentId)
}

/**
 * Vrai pour le premier appelant seulement, même si plusieurs requêtes
 * concluent en même temps (les dernières confirmations d'un tour arrivent
 * souvent ensemble) : la clé unique de `Setting` tranche. Effacé au reset.
 */
const onceKey = (tournamentId: string, what: string) => `once:${tournamentId}:${what}`
async function claimOnce(key: string): Promise<boolean> {
  try {
    await prisma.setting.create({ data: { key, value: { at: new Date().toISOString() } } })
    return true
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false
    throw err
  }
}

async function maybeAnnounceLeader(tournamentId: string, roundNumber: number) {
  // Compté APRÈS le commit de notre score : le dernier à valider voit toujours 0.
  const open = await prisma.match.count({ where: { round: { tournamentId, bracket: 'SWISS', number: roundNumber }, status: { not: 'VALIDATED' } } })
  if (open > 0) return
  if (!(await claimOnce(onceKey(tournamentId, `swiss-${roundNumber}`)))) return
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!t) return
  const { teams, rounds } = await loadState(prisma, tournamentId)
  const leader = swissStandings(teams, rounds, parseConfig(t.config)).find((s) => !s.withdrawn && s.played > 0)
  if (!leader) return
  const last = await prisma.activity.findFirst({ where: { tournamentId, kind: 'LEADER' }, orderBy: { createdAt: 'desc' } })
  const team = teams.find((x) => x.id === leader.teamId)
  if (last?.teamId === leader.teamId) {
    await addActivity(prisma, tournamentId, { kind: 'INFO', title: `Tour ${roundNumber} terminé`, detail: `${teamName(team)} reste carte maître` })
    return
  }
  await addActivity(prisma, tournamentId, {
    kind: 'LEADER', title: 'Nouvelle carte maître', detail: `${teamName(team)} prend la tête après le tour ${roundNumber}`, teamId: leader.teamId,
  })
}

async function maybeFinish(tournamentId: string) {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId } })
  if (!t || t.phase !== 'BRACKETS') return
  const open = await prisma.match.count({ where: { round: { tournamentId, bracket: { in: ['MAIN', 'LOSERS'] } }, status: { not: 'VALIDATED' } } })
  if (open === 0) {
    // Conditionnel : finale et petite finale validées en même temps → une seule fin.
    const { count } = await prisma.tournament.updateMany({ where: { id: tournamentId, phase: 'BRACKETS' }, data: { phase: 'FINISHED', timerStartedAt: null } })
    if (count === 1) await addActivity(prisma, tournamentId, { kind: 'INFO', title: 'Tournoi terminé', detail: 'Merci à toutes les doublettes !' })
  }
}

// --- Tableaux -----------------------------------------------------------------------

export type BracketDraft = { main: string[]; losers: string[] }

export function parseDraft(raw: unknown): BracketDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  return { main: list(d.main), losers: list(d.losers) }
}

export async function draftBrackets(tournamentId: string, mainSize: number, losersSize: number) {
  await prisma.$transaction(async (tx) => {
    const { t, cfg } = await lockTournament(tx, tournamentId)
    if (t.phase !== 'SWISS') throw new EngineError('Les tableaux se composent à la fin de la Mêlée.')
    const { teams, rounds } = await loadState(tx, t.id)
    const open = rounds.filter((r) => r.bracket === 'SWISS' && r.publishedAt).flatMap((r) => r.matches).filter((m) => m.status !== 'VALIDATED').length
    if (open > 0) throw new EngineError(`Encore ${open} partie(s) de Mêlée à valider.`)
    const order = swissStandings(teams, rounds, cfg).filter((s) => !s.withdrawn).map((s) => s.teamId)
    const q = Math.max(0, Math.min(mainSize, order.length))
    const l = Math.max(0, Math.min(losersSize, order.length - q))
    const draft: BracketDraft = { main: order.slice(0, q), losers: l >= 2 ? order.slice(q, q + l) : [] }
    await tx.tournament.update({ where: { id: t.id }, data: { bracketDraft: draft } })
  })
  invalidateLive(tournamentId)
}

export async function updateDraft(tournamentId: string, draft: BracketDraft) {
  await prisma.$transaction(async (tx) => {
    const { t } = await lockTournament(tx, tournamentId)
    if (t.phase !== 'SWISS') throw new EngineError('Tableaux déjà publiés.')
    const active = new Set((await tx.team.findMany({ where: { tournamentId: t.id, status: 'ACTIVE' }, select: { id: true } })).map((x) => x.id))
    const all = [...draft.main, ...draft.losers]
    if (new Set(all).size !== all.length) throw new EngineError('Une doublette apparaît deux fois.')
    if (!all.every((id) => active.has(id))) throw new EngineError('Doublette inconnue ou abandonnée.')
    if (draft.losers.length === 1) throw new EngineError('Un tableau compte au moins 2 doublettes.')
    await tx.tournament.update({ where: { id: t.id }, data: { bracketDraft: draft } })
  })
}

export async function publishBrackets(tournamentId: string, by: string) {
  await prisma.$transaction(async (tx) => {
    const { t, cfg } = await lockTournament(tx, tournamentId)
    if (t.phase !== 'SWISS') throw new EngineError('Les tableaux se publient à la fin de la Mêlée.')
    const draft = parseDraft(t.bracketDraft)
    if (!draft || draft.main.length < 2) throw new EngineError('Composez d’abord les tableaux (au moins 2 doublettes en Atout).')
    await tx.round.deleteMany({ where: { tournamentId: t.id, bracket: { in: ['MAIN', 'LOSERS'] } } })

    for (const [kind, ids] of [['MAIN', draft.main], ['LOSERS', draft.losers]] as const) {
      if (ids.length < 2) continue
      const specs = buildBracket(ids, { thirdPlace: kind === 'MAIN' && cfg.thirdPlaceMatch })
      const depth = bracketDepthOf(ids.length)
      const roundIds = new Map<number, string>()
      for (let r = 1; r <= depth; r++) {
        const round = await tx.round.create({ data: { tournamentId: t.id, bracket: kind, number: r } })
        roundIds.set(r, round.id)
      }
      const keyToId = new Map<string, string>()
      for (const s of specs) {
        const m = await tx.match.create({ data: specToMatch(s, roundIds.get(s.round)!) })
        keyToId.set(s.key, m.id)
      }
      for (const s of specs) {
        if (!s.nextKey && !s.loserNextKey) continue
        await tx.match.update({
          where: { id: keyToId.get(s.key)! },
          data: {
            nextMatchId: s.nextKey ? keyToId.get(s.nextKey) : null, nextSlot: s.nextSlot,
            loserNextMatchId: s.loserNextKey ? keyToId.get(s.loserNextKey) : null, loserNextSlot: s.loserNextSlot,
          },
        })
      }
    }
    await tx.tournament.update({ where: { id: t.id }, data: { phase: 'BRACKETS' } })
    await addActivity(tx, t.id, {
      kind: 'ROUND', title: 'Place aux tableaux !',
      detail: `${draft.main.length} doublettes en Atout${draft.losers.length >= 2 ? ` · ${draft.losers.length} en Rebelote` : ''}`, by,
    })
    await publishWaveTx(tx, t, cfg, 1, by)
  }, LONG_TX)
  invalidateLive(tournamentId)
  await maybeSimulate(tournamentId)
}

function specToMatch(s: BracketMatchSpec, roundId: string): Prisma.MatchUncheckedCreateInput {
  return {
    roundId, teamAId: s.teamAId, teamBId: s.teamBId, seedA: s.seedA, seedB: s.seedB,
    isBye: s.isBye, isThirdPlace: s.isThirdPlace, bracketSlot: s.slot,
    status: s.isBye ? 'VALIDATED' : 'PENDING', validatedBy: s.isBye ? 'bye' : null, validatedAt: s.isBye ? new Date() : null,
  }
}

export async function publishNextWave(tournamentId: string, by: string) {
  await prisma.$transaction(async (tx) => {
    const { t, cfg } = await lockTournament(tx, tournamentId)
    if (t.phase !== 'BRACKETS') throw new EngineError('Pas de tableaux en cours.')
    const rounds = await tx.round.findMany({ where: { tournamentId: t.id, bracket: { in: ['MAIN', 'LOSERS'] } }, include: { matches: true } })
    const current = Math.max(0, ...rounds.filter((r) => r.publishedAt).map((r) => r.number))
    const next = current + 1
    if (!rounds.some((r) => r.number === next)) throw new EngineError('Toutes les vagues sont publiées.')
    const open = rounds.filter((r) => r.number <= current).flatMap((r) => r.matches).filter((m) => m.status !== 'VALIDATED').length
    if (open > 0) throw new EngineError(`Vague ${current} pas terminée : ${open} partie(s) à valider.`)
    await publishWaveTx(tx, t, cfg, next, by)
  }, LONG_TX)
  invalidateLive(tournamentId)
  await maybeSimulate(tournamentId)
}

async function publishWaveTx(tx: Tx, t: Tournament, cfg: TournamentConfig, wave: number, by: string) {
  const rounds = await tx.round.findMany({
    where: { tournamentId: t.id, bracket: { in: ['MAIN', 'LOSERS'] }, number: wave },
    include: { matches: { orderBy: [{ isThirdPlace: 'asc' }, { bracketSlot: 'asc' }] } },
  })
  const now = new Date()
  for (const r of rounds) await tx.round.update({ where: { id: r.id }, data: { publishedAt: now } })
  // Tables : Atout d'abord, sur les tables basses (la Belle en table 1).
  const ordered = [...rounds].sort((a, b) => (a.bracket === 'MAIN' ? 0 : 1) - (b.bracket === 'MAIN' ? 0 : 1)).flatMap((r) => r.matches)
  const busy = new Set(
    (await tx.match.findMany({ where: { calledAt: { not: null }, status: { not: 'VALIDATED' }, round: { tournamentId: t.id } }, select: { table: true } }))
      .map((m) => m.table),
  )
  let table = 1
  for (const m of ordered) {
    if (m.isBye || !m.teamAId || !m.teamBId || m.status === 'VALIDATED' || m.calledAt) continue
    while (busy.has(table)) table++
    await tx.match.update({ where: { id: m.id }, data: { table } })
    table++
  }
  const main = rounds.find((r) => r.bracket === 'MAIN')
  const mainDepth = main ? Math.max(...(await tx.round.findMany({ where: { tournamentId: t.id, bracket: 'MAIN' }, select: { number: true } })).map((x) => x.number)) : 0
  const label = main ? roundLabel(wave, mainDepth) : `Vague ${wave}`
  await startTimer(tx, t.id, label, cfg.roundDurationMin * 60)
  if (wave > 1) await addActivity(tx, t.id, { kind: 'ROUND', title: `${label} : à vos tables !`, detail: `Vague ${wave} des tableaux`, by })
}

export async function finishTournament(tournamentId: string, by: string) {
  await prisma.$transaction(async (tx) => {
    const { t } = await lockTournament(tx, tournamentId)
    if (t.phase === 'FINISHED') throw new EngineError('Déjà terminé.')
    if (t.phase === 'SETUP') throw new EngineError('Le tournoi n’a pas commencé.')
    const open = await tx.match.count({ where: { round: { tournamentId: t.id, publishedAt: { not: null } }, status: { not: 'VALIDATED' } } })
    if (open > 0) throw new EngineError(`Encore ${open} partie(s) à valider.`)
    await tx.tournament.update({ where: { id: t.id }, data: { phase: 'FINISHED', timerStartedAt: null } })
    await addActivity(tx, t.id, { kind: 'INFO', title: 'Tournoi terminé', detail: 'Merci à toutes les doublettes !', by })
  })
  invalidateLive(tournamentId)
}

// --- Chrono -------------------------------------------------------------------------

export async function timerAction(tournamentId: string, action: 'pause' | 'resume' | 'add' | 'restart' | 'stop', minutes = 5) {
  const t = await getTournament(tournamentId)
  const now = new Date()
  if (!t.timerStartedAt && action !== 'restart') throw new EngineError('Aucun chrono en cours.')
  const cfg = parseConfig(t.config)
  let data: Prisma.TournamentUpdateInput = {}
  if (action === 'pause' && !t.timerPausedAt) data = { timerPausedAt: now }
  if (action === 'resume' && t.timerPausedAt) {
    data = { timerPausedAt: null, timerPausedSec: t.timerPausedSec + Math.round((now.getTime() - t.timerPausedAt.getTime()) / 1000) }
  }
  if (action === 'add') data = { timerDurationSec: t.timerDurationSec + Math.round(minutes * 60) }
  if (action === 'restart') data = { timerStartedAt: now, timerPausedAt: null, timerPausedSec: 0, timerDurationSec: cfg.roundDurationMin * 60 }
  if (action === 'stop') data = { timerStartedAt: null, timerPausedAt: null }
  await prisma.tournament.update({ where: { id: t.id }, data })
  invalidateLive(tournamentId)
}

// --- Remises à zéro ------------------------------------------------------------------

/** « Archiver » (v1) est remplacé par « Dupliquer ce concours » (concours.ts). */
export async function resetTournament(tournamentId: string, mode: 'rounds' | 'all') {
  await prisma.$transaction(async (tx) => {
    const { t } = await lockTournament(tx, tournamentId)
    const clean = { phase: 'SETUP' as const, bracketDraft: Prisma.DbNull, timerStartedAt: null, timerPausedAt: null, timerPausedSec: 0, timerLabel: '' }
    await tx.round.deleteMany({ where: { tournamentId: t.id } })
    await tx.activity.deleteMany({ where: { tournamentId: t.id } })
    await tx.setting.deleteMany({ where: { key: { startsWith: onceKey(t.id, '') } } })
    if (mode === 'all') await tx.team.deleteMany({ where: { tournamentId: t.id } })
    else await tx.team.updateMany({ where: { tournamentId: t.id }, data: { status: 'ACTIVE' } })
    await tx.tournament.update({ where: { id: t.id }, data: clean })
  })
  invalidateLive(tournamentId)
}

// --- Simulation (démo uniquement — DOIT rester OFF en prod) ----------------------------

// v2 : le réglage est une colonne du concours (v1 : clé globale Setting.simulation).
export async function isSimulationOn(tournamentId: string): Promise<boolean> {
  const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { simulation: true } })
  return Boolean(t?.simulation)
}

export async function setSimulation(tournamentId: string, enabled: boolean) {
  await prisma.tournament.update({ where: { id: tournamentId }, data: { simulation: enabled } })
  invalidateLive(tournamentId)
}

async function maybeSimulate(tournamentId: string) {
  if (await isSimulationOn(tournamentId)) await simulatePending(tournamentId)
}

/** Remplit des scores plausibles sur toutes les parties jouables non validées. */
export async function simulatePending(tournamentId: string): Promise<number> {
  const t = await getTournament(tournamentId)
  const cfg = parseConfig(t.config)
  let done = 0
  for (let pass = 0; pass < 20; pass++) {
    const open = await prisma.match.findMany({
      where: {
        round: { tournamentId: t.id }, status: { not: 'VALIDATED' }, isBye: false, teamAId: { not: null }, teamBId: { not: null },
        OR: [{ round: { publishedAt: { not: null } } }, { calledAt: { not: null } }],
      },
      include: { round: true },
    })
    if (open.length === 0) break
    for (const m of open) {
      const [a, b] = plausibleScore(rulesFor(cfg, m.round.bracket))
      try {
        await applyScore(t.id, m.id, { kind: 'sim' }, { action: 'STAFF_SET', scoreA: a, scoreB: b })
        done++
      } catch (err) {
        console.error('[simulation]', (err as Error).message)
      }
    }
  }
  return done
}

export function plausibleScore(rules: ScoreRules, random: () => number = cryptoRandom): [number, number] {
  if (rules.mode === 'DONNES') {
    const donnes = rules.donnes
    let total = 162 * donnes
    for (let i = 0; i < donnes; i++) if (random() < 0.3) total += 20 // belote
    const share = 0.25 + random() * 0.5
    let a = Math.round(total * share)
    if (rules.knockout && a * 2 === total) a += 10
    return [a, total - a]
  }
  const winner = rules.target + Math.floor(random() * 160)
  const loser = 300 + Math.floor(random() * (rules.target - 320))
  return random() < 0.5 ? [winner, loser] : [loser, winner]
}
