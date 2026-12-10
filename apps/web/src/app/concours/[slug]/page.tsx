'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useLive, useMyTeam } from '@/lib/useLive'
import { teamName, type LiveState } from '@/lib/live-types'
import { Empty, Header, Spinner, StatusBadge, SuitBadge, TablePlate, fmtWins, ordinal } from '@/components/ui'
import { BracketTree, FinalRankingList, MatchCard, PrizeBoard, StandingsList, currentMatchOf, currentMatches, useTeamMap } from '@/components/tournament'
import { CLink, useConcours } from '@/components/ConcoursContext'
import { QRCodeSVG } from 'qrcode.react'
import { api } from '@/components/ui'
import type { ConcoursSummary } from '@/lib/concours'

type Tab = 'classement' | 'parties' | 'tableaux' | 'cagnotte'

export default function PublicPage() {
  const { data, live, stale, missing } = useLive()
  const [mySlug, setMySlug] = useMyTeam()
  const [tab, setTab] = useState<Tab | null>(null)

  const myTeam = data?.teams.find((t) => t.slug === mySlug) ?? null
  const defaultTab: Tab = !data ? 'classement'
    : data.tournament.phase === 'BRACKETS' ? 'tableaux'
      : data.tournament.phase === 'SWISS' && data.progress.total > data.progress.validated ? 'parties'
        : data.tournament.phase === 'FINISHED' ? 'cagnotte' : 'classement'
  const current = tab ?? defaultTab

  if (missing) return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="font-display text-3xl">Concours privé</p>
      <p className="text-sm text-rb-paper/60">Réservé aux doublettes inscrites et au staff.</p>
      <CLink href="/staff" className="btn-ghost">Accès staff</CLink>
      <Link href="/" className="text-sm underline">Accueil</Link>
    </main>
  )
  if (!data) return <><Header data={null} live={live} stale={stale} /><Spinner /></>

  const tabs: Array<[Tab, string]> = [['classement', 'Classement'], ['parties', 'Parties'], ['tableaux', 'Tableaux'], ['cagnotte', 'Cagnotte']]
  return (
    <>
      <Header data={data} live={live} stale={stale} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pb-24 pt-4">
        <InfoCard phase={data.tournament.phase} onRegistered={(slug) => setMySlug(slug)} />
        {(data.teams.length > 0 || data.tournament.phase !== 'SETUP') && <MyTeamCard data={data} slug={mySlug} onPick={setMySlug} />}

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
          <span className="flex gap-4"><Link href="/concours" className="hover:text-rb-paper">Concours</Link><CLink href="/affiche" className="hover:text-rb-paper">Affiche</CLink><CLink href="/ecran" className="hover:text-rb-paper">Écran</CLink><CLink href="/staff" className="hover:text-rb-paper">Staff</CLink></span>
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

const REG_LABEL = { ONSITE: 'Inscriptions sur place', ONLINE: 'Inscriptions en ligne', BOTH: 'Inscriptions en ligne ou sur place' } as const

function formatDate(iso: string | null, withTime = true) {
  if (!iso) return null
  return new Date(iso).toLocaleString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) })
}

/** Infos pratiques + inscription en ligne (sans compte) si le mode le permet. */
function InfoCard({ phase, onRegistered }: { phase: string; onRegistered: (teamSlug: string) => void }) {
  const concours = useConcours()
  const [info, setInfo] = useState<(ConcoursSummary & { viewer: { staff: { isOrganizer: boolean } | null; teamSlug: string | null } }) | null>(null)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', player1: '', player2: '' })
  const [done, setDone] = useState<{ slug: string; pin: string; name: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  useEffect(() => { setUrl(window.location.href.split('?')[0]) }, [])
  useEffect(() => { api<typeof info>(concours.api()).then((r) => r.ok && setInfo(r.data)) }, [concours, phase])
  if (!info) return null
  const full = info.maxTeams !== null && (info.teamCount ?? 0) >= info.maxTeams
  const canRegister = info.registrationMode !== 'ONSITE' && phase === 'SETUP' && !full
  const register = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    const r = await api<{ slug: string; pin: string; name: string }>(concours.api('/register'), 'POST', form)
    setBusy(false)
    if (r.ok) { setDone(r.data); onRegistered(r.data.slug) } else setError(r.data.error ?? 'Erreur')
  }
  return (
    <section className="card-felt space-y-3 p-4">
      <div className="flex gap-4">
        <div className="min-w-0 flex-1 space-y-1 text-sm">
          {info.startsAt && <p className="font-semibold capitalize">{formatDate(info.startsAt)}</p>}
          {(info.venueName || info.venueAddress) && <p>{info.venueName}{info.venueName && info.venueAddress ? ' · ' : ''}<span className="text-rb-paper/60">{info.venueAddress}</span></p>}
          <p className="text-rb-paper/60">{REG_LABEL[info.registrationMode]} · {info.teamCount ?? 0}{info.maxTeams ? ` / ${info.maxTeams}` : ''} doublettes{full ? ' · complet' : ''}</p>
          {info.viewer.staff && <CLink href="/staff" className="inline-block pt-1 text-rb-brass2 underline">Ouvrir le comptoir (staff) →</CLink>}
        </div>
        {url && <div className="hidden shrink-0 rounded-lg bg-white p-1.5 sm:block"><QRCodeSVG value={url} size={84} /></div>}
      </div>
      {done ? (
        <div className="card-paper space-y-2 p-4">
          <p className="font-display text-xl">Inscrits !</p>
          <p className="text-sm">Votre code doublette, à garder précieusement (il sert à encoder vos scores) :</p>
          <p className="select-all font-mono text-4xl font-bold tracking-[0.25em]">{done.pin}</p>
          <Link href={`/d/${done.slug}`} className="btn-brass flex">Notre page doublette</Link>
        </div>
      ) : canRegister && (open ? (
        <form onSubmit={register} className="card-paper space-y-3 p-4">
          <p className="font-display text-xl">Inscrire ma doublette</p>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom de la doublette" className="input-ink" maxLength={40} required />
          <div className="grid grid-cols-2 gap-2">
            <input value={form.player1} onChange={(e) => setForm({ ...form, player1: e.target.value })} placeholder="Joueur 1 (facultatif)" className="input-ink" maxLength={40} />
            <input value={form.player2} onChange={(e) => setForm({ ...form, player2: e.target.value })} placeholder="Joueur 2 (facultatif)" className="input-ink" maxLength={40} />
          </div>
          {error && <p className="text-sm font-bold text-rb-red">{error}</p>}
          <button disabled={busy || form.name.trim().length < 2} className="btn-brass w-full">Valider l’inscription</button>
          <p className="text-xs text-rb-ink/50">Pas besoin de compte. Le paiement éventuel se fait sur place, auprès de l’organisation.</p>
        </form>
      ) : <button onClick={() => setOpen(true)} className="btn-brass w-full">S’inscrire en ligne</button>)}
    </section>
  )
}
