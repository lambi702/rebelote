import { prisma } from './prisma'
import { cachedLive } from './live-cache'
import { getTournament, isPlayable, loadState, swissStandings } from './engine'
import { effectiveLosersBracketSize, effectiveMainBracketSize, effectiveSwissRounds, parseConfig, tableLabel } from '@rebelote/tournament/config'
import { bracketPlacements, roundLabel, winnerLoser, type BracketMatchState } from '@rebelote/tournament/bracket'
import { computePrizes } from '@rebelote/tournament/prizes'
import type { FinalRow, LiveBracket, LiveMatch, LiveRound, LiveState } from './live-types'

export { invalidateLive } from './live-cache'

/**
 * État live complet, recalculé à la volée (aucun agrégat stocké) depuis les
 * parties validées. Public : jamais de PIN ni de score non confirmé ici.
 */
export function getLiveState(tournamentId: string): Promise<LiveState> {
  return cachedLive(tournamentId, () => computeLiveState(tournamentId))
}

async function computeLiveState(tournamentId: string): Promise<LiveState> {
  const t = await getTournament(tournamentId)
  const cfg = parseConfig(t.config)
  const [{ teams, rounds }, activity] = await Promise.all([
    loadState(prisma, t.id),
    prisma.activity.findMany({ where: { tournamentId: t.id }, orderBy: { createdAt: 'desc' }, take: 40 }),
  ])
  const activeCount = teams.filter((x) => x.status === 'ACTIVE').length
  const standings = swissStandings(teams, rounds, cfg)
  const leader = standings.find((s) => !s.withdrawn && s.played > 0)

  const swissPublished = rounds.filter((r) => r.bracket === 'SWISS' && r.publishedAt)
  const bracketRounds = rounds.filter((r) => r.bracket !== 'SWISS')
  const swissRound = Math.max(0, ...swissPublished.map((r) => r.number))
  const wave = Math.max(0, ...bracketRounds.filter((r) => r.publishedAt).map((r) => r.number))
  const depthOf = (kind: 'MAIN' | 'LOSERS') => Math.max(0, ...bracketRounds.filter((r) => r.bracket === kind).map((r) => r.number))
  const mainDepth = depthOf('MAIN')

  const liveRounds: LiveRound[] = []
  const matches: LiveMatch[] = []
  for (const r of rounds) {
    // Prévisualisation de Mêlée : invisible tant qu'elle n'est pas publiée.
    if (r.bracket === 'SWISS' && !r.publishedAt) continue
    const depth = r.bracket === 'SWISS' ? 0 : depthOf(r.bracket)
    liveRounds.push({
      bracket: r.bracket, number: r.number, published: Boolean(r.publishedAt), publishedAt: r.publishedAt?.toISOString() ?? null,
      label: r.bracket === 'SWISS' ? `Tour ${r.number}` : roundLabel(r.number, depth),
    })
    for (const m of r.matches) {
      const validated = m.status === 'VALIDATED'
      matches.push({
        id: m.id, bracket: r.bracket, round: r.number, table: m.table, tableLabel: tableLabel(cfg, m.table),
        teamAId: m.teamAId, teamBId: m.teamBId,
        scoreA: validated ? m.scoreA : null, scoreB: validated ? m.scoreB : null,
        status: m.status, isBye: m.isBye, isForfeit: m.isForfeit, isRematch: m.isRematch, isThirdPlace: m.isThirdPlace,
        slot: m.bracketSlot, seedA: m.seedA, seedB: m.seedB, playable: isPlayable(m, r),
        submittedAt: m.submittedAt?.toISOString() ?? null, validatedAt: m.validatedAt?.toISOString() ?? null,
      })
    }
  }

  // Tableaux + classement final.
  const swissRank = new Map(standings.map((s) => [s.teamId, s.rank]))
  const brackets: LiveBracket[] = []
  const placementsBy: Record<string, ReturnType<typeof bracketPlacements>> = {}
  for (const kind of ['MAIN', 'LOSERS'] as const) {
    const rs = bracketRounds.filter((r) => r.bracket === kind)
    if (rs.length === 0) continue
    const states: BracketMatchState[] = rs.flatMap((r) => r.matches.map((m) => ({
      round: r.number, slot: m.bracketSlot ?? 0, teamAId: m.teamAId, teamBId: m.teamBId, scoreA: m.scoreA, scoreB: m.scoreB,
      validated: m.status === 'VALIDATED', isBye: m.isBye, isThirdPlace: m.isThirdPlace,
    })))
    const depth = depthOf(kind)
    const final = states.find((m) => m.round === depth && !m.isThirdPlace)
    const p = bracketPlacements(states, swissRank)
    placementsBy[kind] = p
    brackets.push({
      kind, name: kind === 'MAIN' ? "Tableau d'Atout" : 'Tableau de la Rebelote', depth,
      teamCount: new Set(states.filter((m) => m.round === 1).flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean)).size,
      championId: final ? (winnerLoser(final)?.winner ?? null) : null, complete: p.complete,
    })
  }

  const prizes = computePrizes({
    teamCount: teams.length, entryFeePerTeam: cfg.entryFeePerTeam, redistributionPct: cfg.redistributionPct,
    grid: cfg.prizeGrid, rebeloteWinnerPrize: cfg.rebeloteWinnerPrize,
  })
  const finalRanking: FinalRow[] = []
  const finished = t.phase === 'FINISHED'
  const push = (teamId: string, placeLabel: string | null, source: FinalRow['source'], provisional: boolean) => {
    const place = finalRanking.length + 1
    finalRanking.push({ teamId, place, placeLabel: placeLabel ?? String(place), source, prize: null, provisional })
  }
  for (const kind of ['MAIN', 'LOSERS'] as const) {
    const p = placementsBy[kind]
    if (!p) continue
    const offset = finalRanking.length
    for (const row of p.placements) {
      const label = row.placeLabel.includes('–')
        ? row.placeLabel.split('–').map((x) => String(Number(x) + offset)).join('–')
        : null
      push(row.teamId, label, kind, !p.complete && !finished)
    }
  }
  const inBracket = new Set(finalRanking.map((r) => r.teamId))
  const rest = standings.filter((s) => !inBracket.has(s.teamId))
  for (const s of [...rest.filter((x) => !x.withdrawn), ...rest.filter((x) => x.withdrawn)]) {
    push(s.teamId, null, 'SWISS', !finished)
  }
  for (const line of prizes.lines) {
    const row = finalRanking[line.place - 1]
    if (row && (line.amount > 0 || line.label)) row.prize = { amount: line.amount, label: line.label }
  }
  const rebeloteChamp = brackets.find((b) => b.kind === 'LOSERS')?.championId
  if (prizes.rebelote && rebeloteChamp) {
    const row = finalRanking.find((r) => r.teamId === rebeloteChamp)
    if (row) {
      row.prize = {
        amount: (row.prize?.amount ?? 0) + prizes.rebelote.amount,
        label: [row.prize?.label, prizes.rebelote.label].filter(Boolean).join(' + '),
      }
    }
  }

  // Avancement du tour / de la vague en cours.
  const current = matches.filter((m) => !m.isBye && m.playable && (
    t.phase === 'SWISS' ? m.bracket === 'SWISS' && m.round === swissRound
      : t.phase === 'BRACKETS' ? m.bracket !== 'SWISS' && (m.round === wave || m.status !== 'VALIDATED')
        : false))
  const progress = {
    total: current.length,
    validated: current.filter((m) => m.status === 'VALIDATED').length,
    submitted: current.filter((m) => m.status === 'SUBMITTED').length,
    disputed: current.filter((m) => m.status === 'DISPUTED').length,
    pending: current.filter((m) => m.status === 'PENDING').length,
  }

  const R = effectiveSwissRounds(cfg, teams.length)
  const label = t.phase === 'SETUP' ? 'Inscriptions'
    : t.phase === 'SWISS' ? (swissRound ? `La Mêlée · Tour ${swissRound}/${R}` : 'La Mêlée')
      : t.phase === 'BRACKETS' ? `Tableaux · ${mainDepth ? roundLabel(Math.min(wave, mainDepth), mainDepth) : `Vague ${wave}`}`
        : 'Résultats'

  return {
    generatedAt: new Date().toISOString(),
    tournament: {
      id: t.id, slug: t.slug, name: t.name, subtitle: t.subtitle, phase: t.phase,
      venueName: t.venueName, startsAt: t.startsAt?.toISOString() ?? null, simulation: t.simulation,
    },
    rules: {
      matchMode: cfg.matchMode, donnes: cfg.donnesPerMatch, target: cfg.targetPoints,
      bracketMatchMode: cfg.bracketMatchMode, bracketDonnes: cfg.bracketDonnes, bracketTarget: cfg.bracketTargetPoints,
      swissRounds: R, window: cfg.window, roundDurationMin: cfg.roundDurationMin,
      mainSize: brackets.find((b) => b.kind === 'MAIN')?.teamCount ?? effectiveMainBracketSize(cfg, activeCount),
      losersSize: brackets.find((b) => b.kind === 'LOSERS')?.teamCount ?? effectiveLosersBracketSize(cfg, activeCount),
      capotThreshold: cfg.capotThreshold, screenRotateSec: cfg.screenRotateSec, marginCap: cfg.marginCap,
    },
    teams: teams.map((x) => ({
      id: x.id, slug: x.slug, name: x.name, color: x.color, suit: x.suit, player1: x.player1, player2: x.player2,
      seedOrder: x.seedOrder, withdrawn: x.status === 'WITHDRAWN',
    })),
    standings: standings.map((s) => ({
      teamId: s.teamId, rank: s.rank, played: s.played, wins: s.wins, losses: s.losses, draws: s.draws, byes: s.byes,
      pointsFor: s.pointsFor, pointsAgainst: s.pointsAgainst, diff: s.diff, buchholz: s.buchholz, withdrawn: s.withdrawn,
    })),
    leaderId: leader?.teamId ?? null,
    stage: { kind: t.phase, label, swissRound, wave },
    rounds: liveRounds,
    matches,
    brackets,
    progress,
    timer: t.timerStartedAt ? {
      label: t.timerLabel, startedAt: t.timerStartedAt.toISOString(), durationSec: t.timerDurationSec,
      pausedAt: t.timerPausedAt?.toISOString() ?? null, pausedSec: t.timerPausedSec,
    } : null,
    prizes,
    finalRanking,
    activity: activity.map((a) => ({ id: a.id, kind: a.kind, title: a.title, detail: a.detail, teamId: a.teamId, at: a.createdAt.toISOString() })),
  }
}
