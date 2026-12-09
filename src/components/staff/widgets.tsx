'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useNow } from '@/lib/useLive'
import type { LiveState } from '@/lib/live-types'
import { useTimer } from '@/components/ui'
import { useStaff } from './StaffContext'

export function Section({ title, right, children, className = '' }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`space-y-3 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-2xl">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

export function ProgressBar({ data }: { data: LiveState }) {
  const p = data.progress
  if (p.total === 0) return null
  const pct = (n: number) => `${(100 * n) / p.total}%`
  return (
    <div className="space-y-1.5">
      <div className="flex h-3 overflow-hidden rounded-full bg-black/30">
        <span className="bg-rb-green" style={{ width: pct(p.validated) }} />
        <span className="bg-rb-amber" style={{ width: pct(p.submitted) }} />
        <span className="bg-rb-red" style={{ width: pct(p.disputed) }} />
      </div>
      <p className="text-sm text-rb-paper/75">
        <b className="text-rb-paper">{p.validated}/{p.total}</b> parties validées
        {p.submitted ? <> · <span className="text-rb-amber">{p.submitted} en attente de confirmation</span></> : null}
        {p.disputed ? <> · <span className="text-[#ff8a8a]">{p.disputed} litige{p.disputed > 1 ? 's' : ''}</span></> : null}
      </p>
    </div>
  )
}

export function TimerControls() {
  const { live, act } = useStaff()
  const t = useTimer(live?.timer ?? null)
  const op = (o: string, minutes?: number) => act('/api/tournament/actions', 'POST', { action: 'timer', op: o, minutes })
  if (!live) return null
  return (
    <div className="card-felt flex flex-wrap items-center gap-2 p-3">
      <div className="mr-auto">
        <p className="label mb-0">{live.timer ? `Chrono · ${live.timer.label}` : 'Chrono'}</p>
        <p className={`font-score text-3xl ${t.urgent ? 'text-[#ff8a8a]' : ''}`}>{live.timer ? t.text : '—'}</p>
      </div>
      {live.timer && (t.paused
        ? <button onClick={() => op('resume')} className="btn-green py-2">▶ Reprendre</button>
        : <button onClick={() => op('pause')} className="btn-ghost py-2">⏸ Pause</button>)}
      {live.timer && <button onClick={() => op('add', 5)} className="btn-ghost py-2">+5 min</button>}
      <button onClick={() => op('restart')} className="btn-ghost py-2">{live.timer ? '↺ Relancer' : 'Démarrer'}</button>
      {live.timer && <button onClick={() => op('stop')} className="btn-ghost py-2">■ Arrêter</button>}
    </div>
  )
}

/** Le gros bouton du moment : ce que l'organisation doit faire maintenant. */
export function PrimaryAction() {
  const { live, overview, isAdmin, act } = useStaff()
  const router = useRouter()
  if (!live || !overview) return null
  const p = live.progress
  const done = p.total > 0 && p.validated === p.total
  const phase = live.tournament.phase
  const R = live.rules.swissRounds
  const nextWave = live.rounds.some((r) => r.bracket !== 'SWISS' && r.number === live.stage.wave + 1)

  const generate = async () => {
    const res = await act('/api/tournament/actions', 'POST', { action: 'generate' })
    if (res.ok) router.push('/staff/tour')
  }
  let node: React.ReactNode = null
  if (overview.preview) node = <Link href="/staff/tour" className="btn-brass w-full text-lg">Vérifier et publier le tour {overview.preview.number}</Link>
  else if (phase === 'SETUP') {
    node = overview.counts.active >= 2
      ? <button onClick={generate} disabled={!isAdmin} className="btn-brass w-full text-lg">Tirer au sort le tour 1</button>
      : <Link href="/staff/doublettes" className="btn-brass w-full text-lg">Inscrire les doublettes</Link>
  } else if (phase === 'SWISS') {
    if (!done) node = <Link href="/staff/parties" className="btn-ghost w-full text-lg">Suivre les parties du tour {live.stage.swissRound}</Link>
    else if (live.stage.swissRound < R) node = <button onClick={generate} disabled={!isAdmin} className="btn-brass w-full text-lg">Générer le tour {live.stage.swissRound + 1}</button>
    else node = <Link href="/staff/tableaux" className="btn-brass w-full text-lg">Composer les tableaux</Link>
  } else if (phase === 'BRACKETS') {
    if (done && nextWave) node = <button onClick={() => act('/api/tournament/actions', 'POST', { action: 'wave' }, 'Vague publiée')} disabled={!isAdmin} className="btn-brass w-full text-lg">Publier la vague {live.stage.wave + 1}</button>
    else node = <Link href="/staff/parties" className="btn-ghost w-full text-lg">Suivre les parties des tableaux</Link>
  } else node = <Link href="/" className="btn-ghost w-full text-lg">Voir les résultats</Link>

  return (
    <div className="space-y-1">
      {node}
      {!isAdmin && phase !== 'FINISHED' && <p className="text-center text-xs text-rb-paper/45">Génération et publication : réservées aux organisateurs.</p>}
    </div>
  )
}

/** Parties à surveiller : litiges, et propositions non confirmées depuis plus de 5 minutes. */
export function Alerts() {
  const { live } = useStaff()
  const now = useNow(15000)
  if (!live) return null
  const teams = new Map(live.teams.map((t) => [t.id, t]))
  const name = (id: string | null) => (id ? teams.get(id)?.name || `n°${teams.get(id)?.seedOrder}` : '?')
  const disputes = live.matches.filter((m) => m.status === 'DISPUTED')
  const slow = live.matches.filter((m) => m.status === 'SUBMITTED' && m.submittedAt && now - new Date(m.submittedAt).getTime() > 5 * 60 * 1000)
  if (!disputes.length && !slow.length) return null
  return (
    <div className="space-y-2">
      {disputes.map((m) => (
        <Link key={m.id} href={`/staff/parties?f=DISPUTED`} className="flex items-center gap-3 rounded-lg bg-rb-red/20 px-3 py-2 text-sm ring-1 ring-rb-red/50">
          <span className="text-lg">⚠</span><span className="flex-1"><b>Litige{m.tableLabel ? ` table ${m.tableLabel}` : ''}</b> · {name(m.teamAId)} – {name(m.teamBId)}</span><span className="underline">Trancher</span>
        </Link>
      ))}
      {slow.map((m) => (
        <Link key={m.id} href={`/staff/parties?f=SUBMITTED`} className="flex items-center gap-3 rounded-lg bg-rb-amber/15 px-3 py-2 text-sm ring-1 ring-rb-amber/50">
          <span className="text-lg">⏳</span><span className="flex-1"><b>Table {m.tableLabel}</b> attend une confirmation depuis {Math.floor((now - new Date(m.submittedAt!).getTime()) / 60000)} min</span>
        </Link>
      ))}
    </div>
  )
}
