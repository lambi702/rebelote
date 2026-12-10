import type { PrizeResult } from '@rebelote/tournament/prizes'

/** Types de l'état live, partagés serveur/client (aucun import Prisma). */

export const SUITS = ['♠', '♥', '♦', '♣'] as const
export type Suit = (typeof SUITS)[number]
export const RED_SUITS = new Set(['♥', '♦'])

/** 12 teintes lisibles sur la feutrine verte. */
export const TEAM_COLORS = [
  '#c8102e', '#e8590c', '#f2b705', '#f5f0e1', '#7c3aed', '#2563eb',
  '#0ea5e9', '#14b8a6', '#84cc16', '#db2777', '#a16207', '#1f2937',
]

export type Phase = 'SETUP' | 'SWISS' | 'BRACKETS' | 'FINISHED'
export type BracketKind = 'SWISS' | 'MAIN' | 'LOSERS'
export type MatchStatus = 'PENDING' | 'SUBMITTED' | 'DISPUTED' | 'VALIDATED'

export type LiveTeam = {
  id: string
  slug: string
  name: string
  color: string
  suit: string
  player1: string
  player2: string
  seedOrder: number
  withdrawn: boolean
}

export type LiveStanding = {
  teamId: string
  rank: number
  played: number
  wins: number
  losses: number
  draws: number
  byes: number
  pointsFor: number
  pointsAgainst: number
  diff: number
  buchholz: number
  withdrawn: boolean
}

export type LiveMatch = {
  id: string
  bracket: BracketKind
  round: number
  table: number | null
  tableLabel: string
  teamAId: string | null
  teamBId: string | null
  /** Scores VALIDÉS seulement (une proposition non confirmée reste privée). */
  scoreA: number | null
  scoreB: number | null
  status: MatchStatus
  isBye: boolean
  isForfeit: boolean
  isRematch: boolean
  isThirdPlace: boolean
  slot: number | null
  seedA: number | null
  seedB: number | null
  /** Visible et jouable (tour/vague publié ou partie appelée). */
  playable: boolean
  submittedAt: string | null
  validatedAt: string | null
}

export type LiveRound = {
  bracket: BracketKind
  number: number
  label: string
  published: boolean
  publishedAt: string | null
}

export type LiveBracket = {
  kind: 'MAIN' | 'LOSERS'
  name: string
  teamCount: number
  depth: number
  championId: string | null
  complete: boolean
}

export type LiveTimer = {
  label: string
  startedAt: string
  durationSec: number
  pausedAt: string | null
  pausedSec: number
}

export type LiveActivity = {
  id: string
  kind: string
  title: string
  detail: string
  teamId: string | null
  at: string
}

export type FinalRow = {
  teamId: string
  place: number
  placeLabel: string
  source: 'MAIN' | 'LOSERS' | 'SWISS'
  prize: { amount: number; label: string } | null
  /** Classement encore provisoire (tableau en cours). */
  provisional: boolean
}

export type LiveState = {
  generatedAt: string
  tournament: { id: string; slug: string; name: string; subtitle: string; phase: Phase; venueName: string; startsAt: string | null; simulation: boolean }
  rules: {
    matchMode: 'DONNES' | 'TARGET'
    donnes: number
    target: number
    bracketMatchMode: 'DONNES' | 'TARGET'
    bracketDonnes: number
    bracketTarget: number
    swissRounds: number
    window: number
    roundDurationMin: number
    mainSize: number
    losersSize: number
    capotThreshold: number
    screenRotateSec: number
    marginCap: number | null
  }
  teams: LiveTeam[]
  standings: LiveStanding[]
  /** « Carte maître » : 1er de la Mêlée dès qu'une partie est validée. */
  leaderId: string | null
  stage: {
    kind: Phase
    label: string
    /** Tour de Mêlée courant (0 avant le 1er). */
    swissRound: number
    /** Vague de tableaux courante (0 avant). */
    wave: number
  }
  rounds: LiveRound[]
  matches: LiveMatch[]
  brackets: LiveBracket[]
  /** Parties jouables non exemptes du tour / de la vague en cours. */
  progress: { total: number; validated: number; submitted: number; disputed: number; pending: number }
  timer: LiveTimer | null
  prizes: PrizeResult
  finalRanking: FinalRow[]
  activity: LiveActivity[]
}

// --- Helpers purs (client et serveur) -------------------------------------------

export function teamName(team: Pick<LiveTeam, 'name' | 'seedOrder'> | undefined | null): string {
  if (!team) return 'À déterminer'
  return team.name.trim() || `Doublette n°${team.seedOrder}`
}

export function timerRemainingMs(timer: LiveTimer | null, now: number): number | null {
  if (!timer) return null
  const start = new Date(timer.startedAt).getTime()
  const end = timer.pausedAt ? new Date(timer.pausedAt).getTime() : now
  const elapsed = end - start - timer.pausedSec * 1000
  return timer.durationSec * 1000 - elapsed
}

export function formatClock(ms: number): string {
  const neg = ms < 0
  const s = Math.floor(Math.abs(ms) / 1000)
  const m = Math.floor(s / 60)
  const txt = `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
  return neg ? `+${txt}` : txt
}

export function matchWinner(m: Pick<LiveMatch, 'status' | 'scoreA' | 'scoreB' | 'teamAId' | 'teamBId' | 'isBye'>): string | null {
  if (m.isBye) return m.teamAId ?? m.teamBId
  if (m.status !== 'VALIDATED' || m.scoreA === null || m.scoreB === null || m.scoreA === m.scoreB) return null
  return m.scoreA > m.scoreB ? m.teamAId : m.teamBId
}
