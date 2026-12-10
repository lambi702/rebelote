'use client'

import { useEffect, useState } from 'react'
import { teamName, type LiveMatch, type LiveTeam, type MatchStatus } from '@/lib/live-types'
import { Empty, Spinner, StatusBadge, SuitBadge, TablePlate } from '@/components/ui'
import { currentMatches, useTeamMap } from '@/components/tournament'
import { useStaff, type Proposal } from '@/components/staff/StaffContext'
import { ProgressBar } from '@/components/staff/widgets'

type Filter = 'ALL' | MatchStatus
const FILTERS: Array<[Filter, string]> = [['ALL', 'Toutes'], ['DISPUTED', 'Litiges'], ['SUBMITTED', 'À confirmer'], ['PENDING', 'En jeu'], ['VALIDATED', 'Validées']]

export default function MatchesPage() {
  const { live, overview } = useStaff()
  const teams = useTeamMap(live)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [scope, setScope] = useState<string>('current')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get('f') as Filter | null
    if (f && FILTERS.some(([k]) => k === f)) setFilter(f)
  }, [])

  if (!live || !overview) return <Spinner />
  const scopes: Array<[string, string]> = [['current', 'En cours'], ...live.rounds.filter((r) => r.bracket === 'SWISS').map((r) => [`S${r.number}`, r.label] as [string, string]), ...(live.brackets.length ? [['B', 'Tableaux'] as [string, string]] : [])]
  const base = scope === 'current' ? currentMatches(live)
    : scope === 'B' ? live.matches.filter((m) => m.bracket !== 'SWISS' && m.playable)
      : live.matches.filter((m) => m.bracket === 'SWISS' && `S${m.round}` === scope)
  const list = base
    .filter((m) => !m.isBye)
    .filter((m) => filter === 'ALL' || m.status === filter)
    .filter((m) => !q || m.tableLabel === q.trim() || [m.teamAId, m.teamBId].some((id) => id && teamName(teams.get(id)).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => rankStatus(a.status) - rankStatus(b.status) || (a.table ?? 999) - (b.table ?? 999))

  return (
    <div className="space-y-4">
      <ProgressBar data={live} />
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {scopes.map(([k, label]) => <button key={k} onClick={() => setScope(k)} className={`chip shrink-0 ${scope === k ? 'chip-on' : ''}`}>{label}</button>)}
      </div>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
        {FILTERS.map(([k, label]) => {
          const n = base.filter((m) => !m.isBye && (k === 'ALL' || m.status === k)).length
          return <button key={k} onClick={() => setFilter(k)} className={`chip shrink-0 ${filter === k ? 'chip-on' : ''}`}>{label} <span className="opacity-60">{n}</span></button>
        })}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Table ou doublette…" className="input" />
      {list.length === 0 ? <Empty icon="♦" title="Rien ici" /> : (
        <div className="space-y-2">
          {list.map((m) => (
            <StaffMatch key={m.id} m={m} teams={teams} proposals={overview.proposals[m.id]} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} />
          ))}
        </div>
      )}
    </div>
  )
}

const rankStatus = (s: MatchStatus) => ({ DISPUTED: 0, SUBMITTED: 1, PENDING: 2, VALIDATED: 3 })[s]

function StaffMatch({ m, teams, proposals, open, onToggle }: {
  m: LiveMatch; teams: Map<string, LiveTeam>; proposals?: { A: Proposal | null; B: Proposal | null }; open: boolean; onToggle: () => void
}) {
  const { act, live } = useStaff()
  const a = m.teamAId ? teams.get(m.teamAId) : undefined
  const b = m.teamBId ? teams.get(m.teamBId) : undefined
  const [sa, setSa] = useState('')
  const [sb, setSb] = useState('')
  const post = (body: Record<string, unknown>, msg: string) => act(`/api/matches/${m.id}/score`, 'POST', body, msg)
  const proposal = (side: 'A' | 'B', p: Proposal | null | undefined) => p && (
    <div className="flex items-center gap-2 rounded-lg bg-rb-ink/[0.05] p-2">
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate text-xs text-rb-ink/55">Encodé par {teamName(side === 'A' ? a : b)}</p>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2">
          <span className="truncate">{teamName(a)}</span><b className="font-score text-right">{p.scoreA}</b>
          <span className="truncate">{teamName(b)}</span><b className="font-score text-right">{p.scoreB}</b>
        </div>
      </div>
      <button onClick={() => post({ action: 'STAFF_SET', scoreA: p.scoreA, scoreB: p.scoreB }, 'Validé')} className="btn-green px-3 py-2 text-sm">Valider ce score</button>
    </div>
  )
  const knockout = m.bracket !== 'SWISS'
  const rules = knockout ? `${live?.rules.bracketMatchMode === 'DONNES' ? `${live?.rules.bracketDonnes} donnes` : `${live?.rules.bracketTarget} pts`}` : `${live?.rules.matchMode === 'DONNES' ? `${live?.rules.donnes} donnes` : `${live?.rules.target} pts`}`
  return (
    <div className={`card-paper overflow-hidden ${m.status === 'DISPUTED' ? 'ring-2 ring-rb-red/70' : m.status === 'SUBMITTED' ? 'ring-1 ring-rb-amber/70' : ''}`}>
      <button onClick={onToggle} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        {m.tableLabel ? <TablePlate label={m.tableLabel} /> : <span className="w-11" />}
        <div className="min-w-0 flex-1 space-y-0.5">
          {[[a, m.scoreA], [b, m.scoreB]].map(([t, s], i) => (
            <div key={i} className="flex items-center gap-2">
              {t ? <SuitBadge suit={(t as LiveTeam).suit} color={(t as LiveTeam).color} size={22} /> : null}
              <span className="min-w-0 flex-1 truncate font-semibold">{teamName(t as LiveTeam | undefined)}</span>
              {s !== null && <span className="font-score">{s as number}</span>}
            </div>
          ))}
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusBadge status={m.status} />
          {m.isRematch && <span className="text-[10px] font-bold uppercase text-rb-red">revanche</span>}
          {m.isForfeit && <span className="text-[10px] font-bold uppercase text-rb-ink/50">forfait</span>}
        </div>
      </button>
      {open && (
        <div className="space-y-3 border-t border-rb-ink/10 bg-rb-paper2/50 p-3">
          {proposal('A', proposals?.A)}
          {proposal('B', proposals?.B)}
          <div>
            <p className="label-ink">Saisie directe ({rules}{knockout ? ', pas de nul' : ''})</p>
            <div className="flex items-center gap-2">
              <input value={sa} onChange={(e) => setSa(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder={teamName(a).slice(0, 12)} className="input-ink font-score" />
              <span>–</span>
              <input value={sb} onChange={(e) => setSb(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder={teamName(b).slice(0, 12)} className="input-ink font-score" />
              <button disabled={!sa || !sb} onClick={async () => { const r = await post({ action: 'STAFF_SET', scoreA: Number(sa), scoreB: Number(sb) }, 'Score saisi'); if (r.ok) { setSa(''); setSb('') } }} className="btn-brass px-4 py-2.5">OK</button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <button onClick={() => confirm(`Forfait de ${teamName(a)} ? Victoire à ${teamName(b)}.`) && post({ action: 'FORFEIT', winner: 'B' }, 'Forfait enregistré')} className="btn-ink px-3 py-2">Forfait de {teamName(a).slice(0, 16)}</button>
            <button onClick={() => confirm(`Forfait de ${teamName(b)} ? Victoire à ${teamName(a)}.`) && post({ action: 'FORFEIT', winner: 'A' }, 'Forfait enregistré')} className="btn-ink px-3 py-2">Forfait de {teamName(b).slice(0, 16)}</button>
            {m.status !== 'PENDING' && (
              <button onClick={() => confirm('Rouvrir cette partie ? Les scores encodés seront annulés (gardés dans l’historique).') && post({ action: 'REOPEN' }, 'Partie rouverte')} className="btn-ink px-3 py-2">Rouvrir</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
