'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useLive, useMyTeam } from '@/lib/useLive'
import { teamName, type LiveState } from '@/lib/live-types'
import { Empty, Header, Spinner, StatusBadge, SuitBadge, TablePlate, fmtWins, ordinal } from '@/components/ui'
import { BracketTree, FinalRankingList, MatchCard, PrizeBoard, StandingsList, currentMatchOf, currentMatches, useTeamMap } from '@/components/tournament'

type Tab = 'classement' | 'parties' | 'tableaux' | 'cagnotte'

export default function PublicPage() {
  const { data, live, stale } = useLive()
  const [mySlug, setMySlug] = useMyTeam()
  const [tab, setTab] = useState<Tab | null>(null)

  const myTeam = data?.teams.find((t) => t.slug === mySlug) ?? null
  const defaultTab: Tab = !data ? 'classement'
    : data.tournament.phase === 'BRACKETS' ? 'tableaux'
      : data.tournament.phase === 'SWISS' && data.progress.total > data.progress.validated ? 'parties'
        : data.tournament.phase === 'FINISHED' ? 'cagnotte' : 'classement'
  const current = tab ?? defaultTab

  if (!data) return <><Header data={null} live={live} stale={stale} /><Spinner /></>

  const tabs: Array<[Tab, string]> = [['classement', 'Classement'], ['parties', 'Parties'], ['tableaux', 'Tableaux'], ['cagnotte', 'Cagnotte']]
  return (
    <>
      <Header data={data} live={live} stale={stale} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pb-24 pt-4">
        <MyTeamCard data={data} slug={mySlug} onPick={setMySlug} />

        <nav className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {tabs.map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} className={`chip shrink-0 ${current === k ? 'chip-on' : ''}`}>{label}</button>
          ))}
        </nav>

        {current === 'classement' && <RankingTab data={data} highlightId={myTeam?.id} />}
        {current === 'parties' && <MatchesTab data={data} highlightId={myTeam?.id} />}
        {current === 'tableaux' && (
          data.brackets.length === 0
            ? <Empty icon="♠" title="Les tableaux arrivent après la Mêlée" hint={`Le top ${data.rules.mainSize} ira dans le Tableau d'Atout${data.rules.losersSize ? `, les ${data.rules.losersSize} suivantes dans le Tableau de la Rebelote` : ''}.`} />
            : <div className="space-y-8">{data.brackets.map((b) => <BracketTree key={b.kind} data={data} kind={b.kind} highlightId={myTeam?.id} />)}</div>
        )}
        {current === 'cagnotte' && <PrizeBoard data={data} />}
      </main>
      <footer className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-rb-wood/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-2 text-xs text-rb-paper/50">
          <span>{data.teams.length} doublettes · {data.rules.matchMode === 'DONNES' ? `${data.rules.donnes} donnes` : `${data.rules.target} points`}</span>
          <span className="flex gap-4"><Link href="/ecran" className="hover:text-rb-paper">Écran</Link><Link href="/staff" className="hover:text-rb-paper">Staff</Link></span>
        </div>
      </footer>
    </>
  )
}

function MyTeamCard({ data, slug, onPick }: { data: LiveState; slug: string | null; onPick: (s: string | null) => void }) {
  const teams = useTeamMap(data)
  const team = data.teams.find((t) => t.slug === slug)
  const [picking, setPicking] = useState(false)
  const [q, setQ] = useState('')
  const match = team ? currentMatchOf(data, team.id) : null
  const standing = team ? data.standings.find((s) => s.teamId === team.id) : null
  const opponentId = match ? (match.teamAId === team?.id ? match.teamBId : match.teamAId) : null
  const sorted = useMemo(() => [...data.teams].sort((a, b) => teamName(a).localeCompare(teamName(b), 'fr')), [data.teams])

  useEffect(() => { if (slug && data && !team) onPick(null) }, [slug, data, team, onPick])

  if (!team || picking) {
    const list = sorted.filter((t) => !q || teamName(t).toLowerCase().includes(q.toLowerCase()))
    return (
      <section className="card-felt p-4">
        <p className="font-display text-xl">Ma doublette</p>
        <p className="mb-3 text-sm text-rb-paper/60">Choisis ta doublette pour voir ta table et encoder vos scores.</p>
        {data.teams.length > 8 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher…" className="input mb-2" />}
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {list.map((t) => (
            <button key={t.id} onClick={() => { onPick(t.slug); setPicking(false) }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5">
              <SuitBadge suit={t.suit} color={t.color} size={26} /><span className="truncate font-semibold">{teamName(t)}</span>
            </button>
          ))}
          {data.teams.length === 0 && <p className="text-sm text-rb-paper/50">Aucune doublette inscrite pour l’instant.</p>}
        </div>
        {team && <button onClick={() => setPicking(false)} className="mt-2 text-sm text-rb-paper/50 underline">Annuler</button>}
      </section>
    )
  }

  const opp = opponentId ? teams.get(opponentId) : null
  return (
    <section className="card-paper overflow-hidden">
      <div className="flex items-center gap-3 px-4 pb-2 pt-3">
        <SuitBadge suit={team.suit} color={team.color} size={44} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-2xl leading-tight">{teamName(team)}</p>
          <p className="text-xs text-rb-ink/55">
            {standing && standing.played > 0 ? `${ordinal(standing.rank)} de la Mêlée · ${fmtWins(standing.wins)} V · diff ${standing.diff > 0 ? '+' : ''}${standing.diff}` : 'Ma doublette'}
            {team.withdrawn ? ' · abandon' : ''}
          </p>
        </div>
        <button onClick={() => setPicking(true)} className="text-xs text-rb-ink/45 underline">changer</button>
      </div>
      {match && !match.isBye ? (
        <div className="flex items-center gap-3 border-t border-rb-ink/10 bg-rb-paper2/60 px-4 py-3">
          {match.tableLabel && <TablePlate label={match.tableLabel} size="lg" />}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wider text-rb-ink/50">{match.bracket === 'SWISS' ? `Tour ${match.round}` : match.bracket === 'MAIN' ? "Tableau d'Atout" : 'Tableau de la Rebelote'}</p>
            <p className="truncate font-semibold">contre {teamName(opp)}</p>
          </div>
          <StatusBadge status={match.status} />
        </div>
      ) : match?.isBye ? (
        <p className="border-t border-rb-ink/10 bg-rb-paper2/60 px-4 py-3 text-sm">☕ Exempte ce tour : victoire offerte. Profitez du bar !</p>
      ) : (
        <p className="border-t border-rb-ink/10 bg-rb-paper2/60 px-4 py-3 text-sm text-rb-ink/60">Pas de partie en cours. Le prochain tour arrive bientôt.</p>
      )}
      <Link href={`/d/${team.slug}`} className="btn-brass m-3 flex">
        {match && !match.isBye && match.status !== 'VALIDATED' ? 'Encoder le score' : 'Ma page doublette'}
      </Link>
    </section>
  )
}

function RankingTab({ data, highlightId }: { data: LiveState; highlightId?: string }) {
  const [view, setView] = useState<'final' | 'melee'>(data.brackets.length ? 'final' : 'melee')
  if (data.teams.length === 0) return <Empty title="Pas encore d'inscrits" hint="Les doublettes s'inscrivent au comptoir." />
  return (
    <div className="space-y-3">
      {data.brackets.length > 0 && (
        <div className="flex gap-2">
          <button onClick={() => setView('final')} className={`chip ${view === 'final' ? 'chip-on' : ''}`}>Classement final{data.tournament.phase !== 'FINISHED' ? ' (provisoire)' : ''}</button>
          <button onClick={() => setView('melee')} className={`chip ${view === 'melee' ? 'chip-on' : ''}`}>La Mêlée</button>
        </div>
      )}
      {view === 'final' && data.brackets.length > 0 ? <FinalRankingList data={data} highlightId={highlightId} /> : (
        <>
          {data.stage.swissRound === 0 && <p className="text-sm text-rb-paper/60">Le classement se remplit dès les premiers scores validés. Départage : victoires, puis différence de points.</p>}
          <StandingsList data={data} highlightId={highlightId} />
        </>
      )}
    </div>
  )
}

function MatchesTab({ data, highlightId }: { data: LiveState; highlightId?: string }) {
  const teams = useTeamMap(data)
  const swissRounds = data.rounds.filter((r) => r.bracket === 'SWISS')
  const [round, setRound] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const list = round === null ? currentMatches(data) : data.matches.filter((m) => m.bracket === 'SWISS' && m.round === round).sort((a, b) => (a.table ?? 999) - (b.table ?? 999))
  const filtered = list.filter((m) => !q || [m.teamAId, m.teamBId].some((id) => id && teamName(teams.get(id)).toLowerCase().includes(q.toLowerCase())) || m.tableLabel === q)
  const p = data.progress
  return (
    <div className="space-y-3">
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        <button onClick={() => setRound(null)} className={`chip shrink-0 ${round === null ? 'chip-on' : ''}`}>En cours</button>
        {swissRounds.map((r) => (
          <button key={r.number} onClick={() => setRound(r.number)} className={`chip shrink-0 ${round === r.number ? 'chip-on' : ''}`}>{r.label}</button>
        ))}
      </div>
      {round === null && p.total > 0 && (
        <p className="text-sm text-rb-paper/65">{p.validated}/{p.total} parties validées{p.submitted ? ` · ${p.submitted} à confirmer` : ''}{p.disputed ? ` · ${p.disputed} litige${p.disputed > 1 ? 's' : ''}` : ''}</p>
      )}
      {list.length > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une doublette ou une table…" className="input" />}
      {filtered.length === 0 ? <Empty icon="♦" title="Pas de partie en cours" hint="Les tables s'affichent dès que l'organisation publie le tour." /> : (
        <div className="space-y-2">{filtered.map((m) => <MatchCard key={m.id} m={m} teams={teams} highlightId={highlightId} />)}</div>
      )}
    </div>
  )
}
