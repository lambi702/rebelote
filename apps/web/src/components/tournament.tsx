'use client'

import { useMemo } from 'react'
import { matchWinner, teamName, type LiveMatch, type LiveState, type LiveTeam } from '@/lib/live-types'
import { CarteMaitre, StatusBadge, SuitBadge, SuitCorner, TablePlate, fmtWins, signed } from './ui'

export function useTeamMap(data: LiveState | null) {
  return useMemo(() => new Map((data?.teams ?? []).map((t) => [t.id, t])), [data?.teams])
}

const SUIT_CYCLE = ['♠', '♥', '♦', '♣']

// --- Classement de la Mêlée ------------------------------------------------------------

export function StandingsList({ data, highlightId, big = false, from = 0, to }: {
  data: LiveState; highlightId?: string | null; big?: boolean; from?: number; to?: number
}) {
  const teams = useTeamMap(data)
  const rows = data.standings.slice(from, to)
  if (data.standings.length === 0) return null
  return (
    <ol className={big ? 'space-y-1.5' : 'space-y-1.5'}>
      {rows.map((s) => {
        const t = teams.get(s.teamId)
        const mine = s.teamId === highlightId
        const top = s.rank <= 3 && s.played > 0
        return (
          <li
            key={s.teamId}
            className={`card-paper flex items-center gap-3 ${big ? 'px-4 py-2' : 'px-3 py-2'} ${s.withdrawn ? 'opacity-45' : ''} ${mine ? 'ring-2 ring-rb-brass' : ''}`}
          >
            <span className={`flex shrink-0 items-center justify-center rounded-md font-score ${big ? 'h-10 w-10 text-xl' : 'h-8 w-8 text-base'} ${top ? 'text-rb-ink' : 'bg-rb-ink/[0.06] text-rb-ink/70'}`}
              style={top ? { background: s.rank === 1 ? 'linear-gradient(180deg,#f0d77c,#c9a227)' : s.rank === 2 ? 'linear-gradient(180deg,#eceae4,#aaa59a)' : 'linear-gradient(180deg,#e7b48a,#a8693a)' } : undefined}>
              {s.rank}
            </span>
            {t && <SuitBadge suit={t.suit} color={t.color} size={big ? 38 : 30} />}
            <span className="min-w-0 flex-1">
              <span className={`flex items-center gap-2 ${big ? 'text-xl' : ''}`}>
                <span className="truncate font-bold">{teamName(t)}</span>
                {data.leaderId === s.teamId && <CarteMaitre key={s.teamId} className="shrink-0" />}
              </span>
              <span className="block text-xs text-rb-ink/55">
                {s.withdrawn ? 'Abandon · ' : ''}{s.played} partie{s.played > 1 ? 's' : ''}{s.byes ? ` · ${s.byes} exempt` : ''}{big ? '' : ` · Buchholz ${fmtWins(s.buchholz)}`}
              </span>
            </span>
            <span className={`shrink-0 text-right font-score ${big ? 'text-2xl' : 'text-lg'}`}>
              <span className="block leading-none">{fmtWins(s.wins)}<span className="text-[0.55em] text-rb-ink/50"> V</span></span>
              <span className={`block text-xs leading-tight ${s.diff > 0 ? 'text-[#11683a]' : s.diff < 0 ? 'text-rb-red' : 'text-rb-ink/50'}`}>{signed(s.diff)}</span>
            </span>
            {big && (
              <span className="hidden w-24 shrink-0 text-right font-score text-sm text-rb-ink/55 xl:block">
                {s.pointsFor} pts<br />Bh {fmtWins(s.buchholz)}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

// --- Une partie = une carte -------------------------------------------------------------

export function MatchCard({ m, teams, highlightId, staffInfo, onClick, big = false }: {
  m: LiveMatch; teams: Map<string, LiveTeam>; highlightId?: string | null; staffInfo?: React.ReactNode; onClick?: () => void; big?: boolean
}) {
  const a = m.teamAId ? teams.get(m.teamAId) : undefined
  const b = m.teamBId ? teams.get(m.teamBId) : undefined
  const winner = matchWinner(m)
  const mine = highlightId && (m.teamAId === highlightId || m.teamBId === highlightId)
  const suit = SUIT_CYCLE[((m.table ?? 1) - 1) % 4]
  if (m.isBye) {
    return (
      <div className="card-felt flex items-center gap-3 px-3 py-2 text-sm text-rb-paper/70">
        <span className="text-lg">☕</span>
        <span className="min-w-0 flex-1 truncate"><b className="text-rb-paper">{teamName(a ?? b)}</b> est exempte ce tour (victoire offerte)</span>
      </div>
    )
  }
  const line = (t: LiveTeam | undefined, score: number | null, isWinner: boolean) => (
    <div className={`flex items-center gap-2 ${winner && !isWinner ? 'opacity-50' : ''}`}>
      {t ? <SuitBadge suit={t.suit} color={t.color} size={big ? 34 : 26} /> : <span className="inline-block h-[26px] w-[26px] rounded-full border border-dashed border-rb-ink/30" />}
      <span className={`min-w-0 flex-1 truncate ${big ? 'text-xl' : ''} ${isWinner ? 'font-extrabold' : 'font-semibold'} ${t ? '' : 'italic text-rb-ink/40'}`}>{teamName(t)}</span>
      {score !== null && <span className={`font-score ${big ? 'text-2xl' : 'text-lg'} ${isWinner ? '' : 'text-rb-ink/60'}`}>{score}</span>}
    </div>
  )
  return (
    <div
      key={`${m.id}-${m.status === 'VALIDATED'}`}
      onClick={onClick}
      className={`card-paper flex items-center gap-3 px-3 py-2.5 ${m.status === 'VALIDATED' ? 'flip-in' : ''} ${mine ? 'ring-2 ring-rb-brass' : ''} ${m.status === 'DISPUTED' ? 'ring-2 ring-rb-red/60' : ''} ${onClick ? 'cursor-pointer active:scale-[0.99]' : ''}`}
    >
      <SuitCorner suit={suit} className="left-1.5 top-1" />
      {m.tableLabel ? <TablePlate label={m.tableLabel} size={big ? 'lg' : 'md'} /> : <span className="w-11" />}
      <div className="min-w-0 flex-1 space-y-1">
        {line(a, m.scoreA, winner === m.teamAId && !!winner)}
        {line(b, m.scoreB, winner === m.teamBId && !!winner)}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <StatusBadge status={m.status} />
        {m.isForfeit && <span className="text-[10px] font-bold uppercase text-rb-ink/50">Forfait</span>}
        {staffInfo}
      </div>
    </div>
  )
}

// --- Tableaux -----------------------------------------------------------------------------

export function BracketTree({ data, kind, highlightId }: { data: LiveState; kind: 'MAIN' | 'LOSERS'; highlightId?: string | null }) {
  const teams = useTeamMap(data)
  const info = data.brackets.find((b) => b.kind === kind)
  const matches = data.matches.filter((m) => m.bracket === kind)
  if (!info || matches.length === 0) return null
  const rounds = data.rounds.filter((r) => r.bracket === kind).sort((a, b) => a.number - b.number)
  const firstCount = matches.filter((m) => m.round === 1 && !m.isThirdPlace).length
  const boxH = 64
  const colH = Math.max(1, firstCount) * (boxH + 14)
  const third = matches.find((m) => m.isThirdPlace)
  const champion = info.championId ? teams.get(info.championId) : null

  const box = (m: LiveMatch) => {
    const w = matchWinner(m)
    const row = (id: string | null, seed: number | null, score: number | null) => {
      const t = id ? teams.get(id) : undefined
      const lost = w && id && w !== id
      return (
        <div className={`flex items-center gap-1.5 px-2 ${lost ? 'opacity-45' : ''} ${id && id === highlightId ? 'bg-rb-brass/25' : ''}`} style={{ height: (boxH - 2) / 2 }}>
          <span className="w-4 shrink-0 text-right font-score text-[10px] text-rb-ink/45">{seed ?? ''}</span>
          {t ? <SuitBadge suit={t.suit} color={t.color} size={16} /> : null}
          <span className={`min-w-0 flex-1 truncate text-[13px] ${w === id && id ? 'font-extrabold' : 'font-medium'} ${t ? '' : 'italic text-rb-ink/35'}`}>
            {t ? teamName(t) : m.isBye ? '—' : 'à venir'}
          </span>
          {score !== null && <span className="font-score text-sm">{score}</span>}
        </div>
      )
    }
    return (
      <div key={m.id} className={`card-paper w-52 overflow-hidden ${m.isBye ? 'opacity-60' : ''} ${m.status === 'DISPUTED' ? 'ring-2 ring-rb-red/60' : ''}`} style={{ height: boxH }}>
        <div className="flex h-full flex-col justify-center divide-y divide-rb-ink/10">
          {row(m.teamAId, m.seedA, m.scoreA)}
          {row(m.teamBId, m.seedB, m.scoreB)}
        </div>
        {m.tableLabel && m.playable && m.status !== 'VALIDATED' && (
          <span className="absolute right-1 top-0.5 rounded bg-rb-ink/80 px-1 font-score text-[9px] text-rb-paper">T{m.tableLabel}</span>
        )}
      </div>
    )
  }

  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="font-display text-2xl">{info.name}</h3>
        {champion && <span className="text-sm text-rb-brass2">🏆 {teamName(champion)}</span>}
      </div>
      <div className="no-scrollbar -mx-4 overflow-x-auto px-4 pb-2">
        <div className="flex gap-6">
          {rounds.map((r) => (
            <div key={r.number} className="shrink-0">
              <p className={`mb-2 text-center text-[11px] font-bold uppercase tracking-[0.14em] ${r.published ? 'text-rb-brass2' : 'text-rb-paper/40'}`}>{r.label}</p>
              <div className="flex flex-col justify-around" style={{ height: colH }}>
                {matches.filter((m) => m.round === r.number && !m.isThirdPlace).sort((x, y) => (x.slot ?? 0) - (y.slot ?? 0)).map(box)}
              </div>
              {third && r.number === info.depth && (
                <div className="mt-4">
                  <p className="mb-2 text-center text-[11px] font-bold uppercase tracking-[0.14em] text-rb-paper/50">Petite finale</p>
                  {box(third)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// --- Cagnotte et classement final ------------------------------------------------------------

export function PrizeBoard({ data, big = false }: { data: LiveState; big?: boolean }) {
  const teams = useTeamMap(data)
  const p = data.prizes
  const showWinners = data.brackets.length > 0 || data.tournament.phase === 'FINISHED'
  const winnerAt = (place: number) => (showWinners ? data.finalRanking[place - 1] : undefined)
  const rebeloteChamp = data.brackets.find((b) => b.kind === 'LOSERS')?.championId
  return (
    <div className="space-y-3">
      <div className="card-paper flex items-center justify-between px-4 py-3">
        <div>
          <p className="label-ink">Cagnotte</p>
          <p className={`font-display ${big ? 'text-6xl' : 'text-4xl'}`}>{p.pot} €</p>
        </div>
        <p className="text-right text-xs text-rb-ink/55">{data.teams.length} doublettes inscrites<br />{data.rules.matchMode === 'DONNES' ? '' : ''}</p>
      </div>
      <ul className="space-y-1.5">
        {p.lines.map((l) => {
          const row = winnerAt(l.place)
          const t = row ? teams.get(row.teamId) : undefined
          return (
            <li key={l.place} className={`card-paper flex items-center gap-3 px-3 ${big ? 'py-2.5' : 'py-2'}`}>
              <span className="w-10 font-score text-lg text-rb-ink/70">{l.place}<sup>{l.place === 1 ? 'er' : 'e'}</sup></span>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {t && !row?.provisional ? teamName(t) : <span className="text-rb-ink/45">{l.label || '—'}</span>}
                {t && !row?.provisional && l.label ? <span className="ml-2 text-sm text-rb-ink/55">· {l.label}</span> : null}
              </span>
              {l.amount > 0 && <span className={`font-score ${big ? 'text-2xl' : 'text-lg'}`}>{l.amount} €</span>}
            </li>
          )
        })}
        {p.rebelote && (
          <li className="card-paper flex items-center gap-3 border-l-4 border-rb-red px-3 py-2">
            <span className="w-10 text-lg">♥</span>
            <span className="min-w-0 flex-1 truncate font-semibold">
              Vainqueur de la Rebelote{rebeloteChamp ? ` : ${teamName(teams.get(rebeloteChamp))}` : ''}
              {p.rebelote.label ? <span className="ml-2 text-sm text-rb-ink/55">· {p.rebelote.label}</span> : null}
            </span>
            {p.rebelote.amount > 0 && <span className="font-score text-lg">{p.rebelote.amount} €</span>}
          </li>
        )}
      </ul>
    </div>
  )
}

const SOURCE: Record<string, string> = { MAIN: 'Atout', LOSERS: 'Rebelote', SWISS: 'Mêlée' }

export function FinalRankingList({ data, highlightId, limit }: { data: LiveState; highlightId?: string | null; limit?: number }) {
  const teams = useTeamMap(data)
  return (
    <ol className="space-y-1.5">
      {data.finalRanking.slice(0, limit).map((r) => {
        const t = teams.get(r.teamId)
        return (
          <li key={r.teamId} className={`card-paper flex items-center gap-3 px-3 py-2 ${r.teamId === highlightId ? 'ring-2 ring-rb-brass' : ''}`}>
            <span className="w-12 shrink-0 font-score text-base text-rb-ink/70">{r.placeLabel}</span>
            {t && <SuitBadge suit={t.suit} color={t.color} size={28} />}
            <span className="min-w-0 flex-1 truncate font-bold">{teamName(t)}</span>
            <span className="rounded bg-rb-ink/[0.06] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rb-ink/50">{SOURCE[r.source]}</span>
            {r.prize && <span className="font-score text-sm">{r.prize.amount > 0 ? `${r.prize.amount} €` : ''}{r.prize.label ? ` ${r.prize.label}` : ''}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** Partie jouable courante d'une doublette (vue publique). */
export function currentMatchOf(data: LiveState, teamId: string): LiveMatch | null {
  const mine = data.matches.filter((m) => m.playable && (m.teamAId === teamId || m.teamBId === teamId))
  const order = (m: LiveMatch) => (m.bracket === 'SWISS' ? 0 : 100) + m.round
  mine.sort((a, b) => order(a) - order(b))
  return [...mine].reverse().find((m) => !m.isBye && m.status !== 'VALIDATED') ?? mine.at(-1) ?? null
}

/** Parties du tour / de la vague en cours (pour l'écran et l'onglet Parties). */
export function currentMatches(data: LiveState): LiveMatch[] {
  const ms = data.tournament.phase === 'BRACKETS' || (data.tournament.phase === 'FINISHED' && data.stage.wave > 0)
    ? data.matches.filter((m) => m.bracket !== 'SWISS' && m.playable && !m.isBye && (m.round === data.stage.wave || m.status !== 'VALIDATED'))
    : data.matches.filter((m) => m.bracket === 'SWISS' && m.round === data.stage.swissRound)
  return ms.sort((a, b) => (a.isBye ? 1 : 0) - (b.isBye ? 1 : 0) || (a.table ?? 999) - (b.table ?? 999))
}
