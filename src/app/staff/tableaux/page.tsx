'use client'

import { useEffect, useState } from 'react'
import { teamName, type LiveState } from '@/lib/live-types'
import { Spinner, SuitBadge, fmtWins, ordinal, signed } from '@/components/ui'
import { BracketTree, useTeamMap } from '@/components/tournament'
import { useStaff } from '@/components/staff/StaffContext'
import { PrimaryAction, Section } from '@/components/staff/widgets'

export default function BracketsPage() {
  const { live, overview } = useStaff()
  if (!live || !overview) return <Spinner />
  const phase = overview.tournament.phase

  if (phase === 'BRACKETS' || phase === 'FINISHED') {
    return (
      <div className="space-y-8">
        <PrimaryAction />
        {/* L'arbre porte déjà son titre. */}
        {live.brackets.map((b) => <BracketTree key={b.kind} data={live} kind={b.kind} />)}
      </div>
    )
  }
  return <Compose live={live} />
}

function Compose({ live }: { live: LiveState }) {
  const { overview, isAdmin, act } = useStaff()
  const teams = useTeamMap(live)
  const s = overview!.suggestions
  const active = live.standings.filter((x) => !x.withdrawn)
  const [q, setQ] = useState(s.effectiveMainSize)
  const [l, setL] = useState<number>(s.effectiveLosersSize)
  useEffect(() => { setQ(s.effectiveMainSize); setL(s.effectiveLosersSize) }, [s.effectiveMainSize, s.effectiveLosersSize])

  const R = live.rules.swissRounds
  const swissOpen = live.matches.filter((m) => m.bracket === 'SWISS' && m.status !== 'VALIDATED').length
  const ready = overview!.tournament.phase === 'SWISS' && live.stage.swissRound >= R && swissOpen === 0
  const draft = overview!.draft
  const rankOf = new Map(live.standings.map((x) => [x.teamId, x]))

  const qChoices = [0, 2, 4, 8, 16, 32, 64].filter((n) => n <= active.length)
  const restAfterQ = Math.max(0, active.length - q)
  const lChoices = Array.from(new Set([0, Math.min(q, restAfterQ), restAfterQ])).filter((n) => n !== 1 && n <= restAfterQ)

  const swap = async (list: 'main' | 'losers', index: number, teamId: string) => {
    if (!draft) return
    const next = { main: [...draft.main], losers: [...draft.losers] }
    const current = next[list][index]
    for (const k of ['main', 'losers'] as const) {
      const j = next[k].indexOf(teamId)
      if (j >= 0) next[k][j] = current
    }
    next[list][index] = teamId
    await act('/api/brackets', 'POST', { action: 'update', draft: next }, 'Composition modifiée')
  }

  return (
    <div className="space-y-6">
      {!ready && (
        <div className="card-felt p-4 text-sm text-rb-paper/80">
          <p className="font-semibold text-rb-paper">Les tableaux se composent quand la Mêlée est finie.</p>
          <p className="mt-1">Tour {live.stage.swissRound}/{R}{swissOpen ? ` · ${swissOpen} partie(s) encore à valider` : ''}. En attendant, voici ce qui est prévu : Tableau d’Atout à <b>{s.effectiveMainSize}</b>, Tableau de la Rebelote à <b>{s.effectiveLosersSize}</b> (modifiable dans Config).</p>
        </div>
      )}

      <Section title="Format">
        <div className="card-felt space-y-4 p-4">
          <div>
            <p className="label">Tableau d’Atout : les {q} premiers</p>
            <div className="flex flex-wrap gap-2">
              {qChoices.map((n) => <button key={n} disabled={!isAdmin} onClick={() => { setQ(n); if (l > active.length - n) setL(Math.max(0, active.length - n)) }} className={`chip ${q === n ? 'chip-on' : ''}`}>{n === 0 ? 'Aucun' : n}{n === s.mainSize ? ' ★' : ''}</button>)}
            </div>
          </div>
          <div>
            <p className="label">Tableau de la Rebelote : les {l} suivants</p>
            <div className="flex flex-wrap gap-2">
              {lChoices.map((n) => <button key={n} disabled={!isAdmin || q === 0} onClick={() => setL(n)} className={`chip ${l === n ? 'chip-on' : ''}`}>{n === 0 ? 'Aucun' : n === restAfterQ && n !== Math.min(q, restAfterQ) ? `Tout le reste (${n})` : n}</button>)}
            </div>
            <p className="mt-2 text-xs text-rb-paper/55">Tailles non puissance de 2 : les meilleures têtes de série sont exemptées du 1er tour.</p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap gap-2">
              <button disabled={!ready || q < 2} onClick={() => act('/api/brackets', 'POST', { action: 'compose', mainSize: q, losersSize: l }, 'Tableaux proposés')} className="btn-brass px-5 py-2.5">
                {draft ? 'Recomposer' : 'Composer les tableaux'}
              </button>
              {ready && q === 0 && (
                <button onClick={() => confirm('Terminer le tournoi sans tableaux ? Le classement final sera celui de la Mêlée.') && act('/api/tournament/actions', 'POST', { action: 'finish' }, 'Tournoi terminé')} className="btn-red px-5 py-2.5">Terminer sans tableaux</button>
              )}
            </div>
          )}
        </div>
      </Section>

      {draft && draft.main.length > 0 && (
        <>
          {([['main', 'Tableau d’Atout', draft.main], ['losers', 'Tableau de la Rebelote', draft.losers]] as const).map(([key, title, ids]) => ids.length > 0 && (
            <Section key={key} title={title} right={<span className="text-sm text-rb-paper/60">{ids.length} doublettes</span>}>
              <ol className="space-y-1.5">
                {ids.map((id, i) => {
                  const t = teams.get(id)
                  const st = rankOf.get(id)
                  return (
                    <li key={id} className="card-paper flex items-center gap-3 px-3 py-2">
                      <span className="w-8 text-center font-mono text-sm text-rb-ink/55">#{i + 1}</span>
                      {t && <SuitBadge suit={t.suit} color={t.color} size={26} />}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{teamName(t)}</p>
                        {st && <p className="text-xs text-rb-ink/55">{ordinal(st.rank)} de la Mêlée · {fmtWins(st.wins)} V · {signed(st.diff)}</p>}
                      </div>
                      {isAdmin && (
                        <select value="" onChange={(e) => e.target.value && swap(key, i, e.target.value)} className="h-9 w-10 shrink-0 cursor-pointer appearance-none rounded-lg border border-rb-ink/20 bg-white/60 text-center text-lg" aria-label="Échanger avec une autre doublette" title="Échanger avec…">
                          <option value="">⇄</option>
                          {active.filter((x) => x.teamId !== id).map((x) => <option key={x.teamId} value={x.teamId}>{x.rank}. {teamName(teams.get(x.teamId)).slice(0, 22)}</option>)}
                        </select>
                      )}
                    </li>
                  )
                })}
              </ol>
            </Section>
          ))}
          {isAdmin && (
            <button onClick={() => confirm('Publier les tableaux ? La 1re vague sera appelée aux tables.') && act('/api/tournament/actions', 'POST', { action: 'brackets' }, 'Tableaux publiés')} className="btn-brass w-full text-lg">
              Publier les tableaux
            </button>
          )}
        </>
      )}
    </div>
  )
}
