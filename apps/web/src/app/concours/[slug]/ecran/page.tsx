'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useLive, useNow } from '@/lib/useLive'
import { teamName, type LiveActivity, type LiveState } from '@/lib/live-types'
import { LiveDot, SuitBadge, useTimer } from '@/components/ui'
import { BracketTree, FinalRankingList, MatchCard, PrizeBoard, StandingsList, currentMatches, useTeamMap } from '@/components/tournament'

/**
 * Grand écran TV du bar. Rotation automatique des panneaux, figée sur les
 * appariements pendant les 3 premières minutes d'un tour. Annonces plein
 * écran (carte maître, capot, exploit, vainqueurs). Double-clic = plein écran.
 */
type Panel = 'pairings' | 'standings' | 'brackets' | 'prizes' | 'podium'
const ANNOUNCE = new Set(['LEADER', 'CAPOT', 'UPSET', 'WINNER', 'ROUND'])
const PER_PAGE_MATCHES = 24
const PER_PAGE_STANDINGS = 20

export default function ScreenPage() {
  const { data, live, stale } = useLive(4000)
  const now = useNow(1000)
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])

  const panels = useMemo<Panel[]>(() => {
    if (!data) return []
    const p: Panel[] = []
    if (data.tournament.phase === 'FINISHED') p.push('podium')
    if (currentMatches(data).length) p.push('pairings')
    if (data.standings.some((s) => s.played > 0) || data.tournament.phase === 'SETUP') p.push('standings')
    if (data.brackets.length) p.push('brackets')
    if (data.prizes.pot > 0 || data.prizes.lines.some((l) => l.label)) p.push('prizes')
    return p.length ? p : ['standings']
  }, [data])

  // Rotation : (panneau, page) avancent à chaque tick, figés sur les appariements en début de tour.
  const [step, setStep] = useState(0)
  const rotateMs = (data?.rules.screenRotateSec ?? 14) * 1000
  useEffect(() => {
    const t = setInterval(() => setStep((s) => s + 1), rotateMs)
    return () => clearInterval(t)
  }, [rotateMs])
  const startedAt = data?.timer ? new Date(data.timer.startedAt).getTime() : 0
  const frozen = Boolean(data?.timer && panels.includes('pairings') && now - startedAt < 3 * 60 * 1000)
  const sequence = useMemo(() => {
    if (!data) return [] as Array<{ panel: Panel; page: number }>
    const seq: Array<{ panel: Panel; page: number }> = []
    for (const panel of panels) {
      const pages = panel === 'pairings' ? Math.ceil(currentMatches(data).length / PER_PAGE_MATCHES)
        : panel === 'standings' ? Math.ceil(data.standings.length / PER_PAGE_STANDINGS)
          : panel === 'brackets' ? data.brackets.length : 1
      for (let i = 0; i < Math.max(1, pages); i++) seq.push({ panel, page: i })
    }
    return seq
  }, [data, panels])
  const pairingPages = sequence.filter((s) => s.panel === 'pairings')
  const view = frozen && pairingPages.length ? pairingPages[step % pairingPages.length] : sequence[step % Math.max(1, sequence.length)]

  const announcement = useAnnouncements(data?.activity)

  if (!data) return <div className="flex h-screen items-center justify-center font-display text-4xl text-rb-paper/60">La Rebelote…</div>

  return (
    <div
      className="flex h-screen flex-col overflow-hidden"
      onDoubleClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}))}
    >
      <ScreenHeader data={data} now={now} origin={origin} live={live} stale={stale} />
      <main className="relative min-h-0 flex-1 px-8 py-6">
        {view?.panel === 'pairings' && <Pairings data={data} page={view.page} />}
        {view?.panel === 'standings' && <Standings data={data} page={view.page} />}
        {view?.panel === 'brackets' && <div className="h-full overflow-hidden [zoom:1.15]"><BracketTree data={data} kind={data.brackets[view.page % data.brackets.length].kind} /></div>}
        {view?.panel === 'prizes' && <div className="mx-auto max-w-3xl"><PanelTitle>Cagnotte & lots</PanelTitle><PrizeBoard data={data} big /></div>}
        {view?.panel === 'podium' && <Podium data={data} />}
      </main>
      <Ticker items={data.activity} />
      {announcement && <Announcement item={announcement} data={data} />}
    </div>
  )
}

function ScreenHeader({ data, now, origin, live, stale }: { data: LiveState; now: number; origin: string; live: boolean; stale: boolean }) {
  const t = useTimer(data.timer)
  return (
    <header className="shrink-0">
      <div className="wood-band flex items-center gap-8 px-8 py-4">
        <div className="min-w-0 flex-1">
          <h1 className="font-display truncate text-6xl leading-none text-rb-paper">{data.tournament.name}</h1>
          <p className="mt-2 truncate text-2xl text-rb-paper/65">{data.stage.label}{data.tournament.subtitle ? ` · ${data.tournament.subtitle}` : ''}</p>
        </div>
        {data.timer && t.ms !== null && (
          <div className={`rounded-xl px-6 py-2 text-center ${t.urgent ? 'bg-rb-red text-white' : 'bg-black/30'}`}>
            <p className="text-sm font-bold uppercase tracking-[0.2em] opacity-75">{data.timer.label}{t.paused ? ' · pause' : ''}</p>
            <p className={`font-score leading-none ${t.over ? 'text-5xl' : 'text-7xl'}`}>{t.text}</p>
          </div>
        )}
        <div className="text-right">
          <p className="font-score text-5xl leading-none">{new Date(now).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}</p>
          <div className="mt-2 flex justify-end"><LiveDot live={live} stale={stale} /></div>
        </div>
        {origin && (
          <div className="flex items-center gap-3 rounded-xl bg-rb-paper p-2 text-rb-ink">
            <QRCodeSVG value={`${origin}/concours/${data.tournament.slug}`} size={92} bgColor="#f3ead7" fgColor="#1b1b1b" />
            <p className="w-24 text-sm font-bold leading-tight">Scores & classement sur votre téléphone</p>
          </div>
        )}
      </div>
      <div className="brass-rule" />
    </header>
  )
}

function PanelTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-baseline justify-between">
      <h2 className="font-display text-5xl text-rb-paper">{children}</h2>
      {right && <p className="text-2xl text-rb-paper/60">{right}</p>}
    </div>
  )
}

function Pairings({ data, page }: { data: LiveState; page: number }) {
  const teams = useTeamMap(data)
  const all = currentMatches(data)
  const pages = Math.ceil(all.length / PER_PAGE_MATCHES)
  const list = all.slice(page * PER_PAGE_MATCHES, (page + 1) * PER_PAGE_MATCHES)
  const p = data.progress
  const title = data.tournament.phase === 'SWISS' ? `Tour ${data.stage.swissRound} · Appariements` : data.stage.label.replace('Tableaux · ', '')
  return (
    <div className="h-full">
      <PanelTitle right={`${p.validated}/${p.total} validées${pages > 1 ? ` · page ${page + 1}/${pages}` : ''}`}>{title}</PanelTitle>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${list.length > 16 ? 3 : list.length > 6 ? 2 : 1}, minmax(0, 1fr))` }}>
        {list.map((m) => <MatchCard key={m.id} m={m} teams={teams} big={list.length <= 16} />)}
      </div>
    </div>
  )
}

function Standings({ data, page }: { data: LiveState; page: number }) {
  const pages = Math.ceil(data.standings.length / PER_PAGE_STANDINGS)
  const from = page * PER_PAGE_STANDINGS
  const half = PER_PAGE_STANDINGS / 2
  return (
    <div className="h-full">
      <PanelTitle right={pages > 1 ? `${from + 1}–${Math.min(data.standings.length, from + PER_PAGE_STANDINGS)} / ${data.standings.length}` : `${data.teams.length} doublettes`}>Classement de la Mêlée</PanelTitle>
      {data.standings.length === 0 ? <p className="text-3xl text-rb-paper/60">Inscriptions en cours…</p> : (
        <div className="grid grid-cols-2 gap-6">
          <StandingsList data={data} big from={from} to={from + half} />
          <StandingsList data={data} big from={from + half} to={from + PER_PAGE_STANDINGS} />
        </div>
      )}
    </div>
  )
}

function Podium({ data }: { data: LiveState }) {
  const teams = useTeamMap(data)
  const top = data.finalRanking.slice(0, 3)
  const order = [top[1], top[0], top[2]].filter(Boolean)
  // Hauteurs en vh : tient sur une TV 720p comme 1080p (le titre reste en haut, rien ne déborde sur l'en-tête).
  return (
    <div className="flex h-full gap-8">
      <div className="flex min-w-0 flex-1 flex-col">
        <PanelTitle>Le podium</PanelTitle>
        <div className="flex min-h-0 flex-1 items-end justify-center gap-6">
          {order.map((r) => {
            const t = teams.get(r.teamId)
            const h = r.place === 1 ? 'h-[24vh]' : r.place === 2 ? 'h-[17vh]' : 'h-[12vh]'
            return (
              <div key={r.teamId} className="flex min-w-0 max-w-72 flex-1 flex-col items-center gap-2">
                {t && <SuitBadge suit={t.suit} color={t.color} size={r.place === 1 ? 96 : 72} />}
                <p className="line-clamp-2 text-center font-display text-3xl leading-tight">{teamName(t)}</p>
                {r.prize && <p className="font-score text-2xl text-rb-brass2">{r.prize.amount ? `${r.prize.amount} €` : ''} {r.prize.label}</p>}
                <div className={`card-paper flex w-full items-start justify-center pt-3 ${h}`}><span className="font-display text-6xl">{r.place}</span></div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="w-[30rem] shrink-0 overflow-hidden"><PanelTitle>Classement final</PanelTitle><FinalRankingList data={data} limit={14} /></div>
    </div>
  )
}

function Ticker({ items }: { items: LiveActivity[] }) {
  const shown = items.filter((a) => a.kind !== 'DISPUTE').slice(0, 4)
  if (!shown.length) return null
  return (
    <footer className="wood-band flex shrink-0 items-center gap-8 overflow-hidden whitespace-nowrap px-8 py-3 text-xl">
      {shown.map((a) => (
        <span key={a.id} className="flex items-center gap-2 text-rb-paper/80">
          <span className="text-rb-brass2">{ICON[a.kind] ?? '♣'}</span><b>{a.title}</b><span className="text-rb-paper/55">{a.detail}</span>
        </span>
      ))}
    </footer>
  )
}

const ICON: Record<string, string> = { LEADER: '♛', CAPOT: '💥', UPSET: '⚡', WINNER: '🏆', ROUND: '♠', INFO: '♦', DISPUTE: '⚠' }

/** File d'annonces : seules les nouveautés arrivées après l'ouverture de la page. */
function useAnnouncements(activity: LiveActivity[] | undefined) {
  const seen = useRef<Set<string> | null>(null)
  const [queue, setQueue] = useState<LiveActivity[]>([])
  const [current, setCurrent] = useState<LiveActivity | null>(null)
  useEffect(() => {
    if (!activity) return
    if (!seen.current) { seen.current = new Set(activity.map((a) => a.id)); return }
    const fresh = activity.filter((a) => !seen.current!.has(a.id)).reverse()
    fresh.forEach((a) => seen.current!.add(a.id))
    const wanted = fresh.filter((a) => ANNOUNCE.has(a.kind))
    if (wanted.length) setQueue((q) => [...q, ...wanted].slice(-6))
  }, [activity])
  useEffect(() => {
    if (current || queue.length === 0) return
    setCurrent(queue[0])
    setQueue((q) => q.slice(1))
  }, [queue, current])
  useEffect(() => {
    if (!current) return
    const t = setTimeout(() => setCurrent(null), current.kind === 'WINNER' ? 8000 : 4000)
    return () => clearTimeout(t)
  }, [current])
  return current
}

function Announcement({ item, data }: { item: LiveActivity; data: LiveState }) {
  const team = item.teamId ? data.teams.find((t) => t.id === item.teamId) : undefined
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="announce-in card-paper flex max-w-5xl flex-col items-center gap-6 px-20 py-14 text-center">
        <span className="text-8xl">{ICON[item.kind] ?? '♠'}</span>
        <p className={`font-display text-8xl ${item.kind === 'CAPOT' ? 'text-rb-red' : ''}`}>{item.title}</p>
        {team && <SuitBadge suit={team.suit} color={team.color} size={96} />}
        <p className="text-4xl text-rb-ink/75">{item.detail}</p>
      </div>
    </div>
  )
}
