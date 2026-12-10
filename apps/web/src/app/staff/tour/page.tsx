'use client'

import { useState } from 'react'
import { teamName } from '@/lib/live-types'
import { tableLabel } from '@rebelote/tournament/config'
import { Empty, Spinner, SuitBadge, TablePlate } from '@/components/ui'
import { MatchCard, currentMatches, useTeamMap } from '@/components/tournament'
import { useStaff } from '@/components/staff/StaffContext'
import { PrimaryAction, ProgressBar, Section, TimerControls } from '@/components/staff/widgets'

export default function TourPage() {
  const { live, overview, isAdmin, act } = useStaff()
  const teams = useTeamMap(live)
  const [picked, setPicked] = useState<string | null>(null)
  if (!live || !overview) return <Spinner />
  const preview = overview.preview
  const rank = new Map(live.standings.map((s) => [s.teamId, s.rank]))

  if (preview) {
    const rematches = preview.matches.filter((m) => m.isRematch).length
    const widened = (preview.windowUsed ?? 0) > overview.config.window
    const swap = async (id: string) => {
      if (!isAdmin) return
      if (!picked) return setPicked(id)
      if (picked === id) return setPicked(null)
      await act(`/api/rounds/${preview.id}`, 'POST', { action: 'swap', x: picked, y: id }, 'Échangées')
      setPicked(null)
    }
    const teamBtn = (id: string | null) => {
      const t = id ? teams.get(id) : undefined
      return (
        <button disabled={!id || !isAdmin} onClick={() => id && swap(id)}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${picked === id ? 'bg-rb-brass/40 ring-2 ring-rb-brass' : picked ? 'hover:bg-rb-brass/15' : 'hover:bg-rb-ink/5'}`}>
          {t && <SuitBadge suit={t.suit} color={t.color} size={26} />}
          <span className="min-w-0 flex-1 truncate font-semibold">{teamName(t)}</span>
          {preview.number > 1 && id && <span className="font-score text-xs text-rb-ink/45">#{rank.get(id)}</span>}
        </button>
      )
    }
    return (
      <div className="space-y-5">
        <Section title={`Tour ${preview.number} · prévisualisation`} right={<span className="text-sm text-rb-paper/55">invisible du public</span>}>
          <div className="space-y-1 text-sm text-rb-paper/75">
            {preview.number === 1 ? <p>Tirage au sort effectué (il fixe aussi l’ordre de départage final). Régénérer = nouveau tirage.</p>
              : <p>Appariement par fenêtre glissante : chacun joue un voisin de classement (écart ≤ {overview.config.window}), jamais deux fois le même adversaire.</p>}
            {widened && <p className="text-rb-amber">Fenêtre élargie à {preview.windowUsed} pour éviter une revanche.</p>}
            {rematches > 0 && <p className="font-bold text-[#ff8a8a]">⚠ {rematches} revanche{rematches > 1 ? 's' : ''} inévitable{rematches > 1 ? 's' : ''} (toutes les autres paires ont déjà joué).</p>}
            {isAdmin && <p className="text-rb-paper/55">Échange manuel : touchez une doublette, puis celle avec qui l’échanger.</p>}
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {preview.matches.map((m) => (
              <div key={m.id} className={`card-paper flex items-center gap-2 px-2 py-2 ${m.isRematch ? 'ring-2 ring-rb-red/60' : ''}`}>
                {m.isBye ? <span className="w-12 text-center text-xl">☕</span> : <TablePlate label={tableLabel(overview.config, m.table)} />}
                <div className="min-w-0 flex-1">
                  {teamBtn(m.teamAId)}
                  {m.isBye ? <p className="px-2 text-xs text-rb-ink/55">Exempte ce tour (victoire offerte)</p> : teamBtn(m.teamBId)}
                </div>
                {m.isRematch && <span className="rounded bg-rb-red/15 px-1.5 text-[10px] font-bold uppercase text-rb-red">Revanche</span>}
              </div>
            ))}
          </div>
          {isAdmin && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button onClick={() => act(`/api/rounds/${preview.id}`, 'POST', { action: 'publish' }, `Tour ${preview.number} publié : chrono lancé`)} className="btn-brass text-lg sm:col-span-1">Publier le tour</button>
              <button onClick={() => act('/api/tournament/actions', 'POST', { action: 'generate' }, 'Régénéré')} className="btn-ghost">{preview.number === 1 ? 'Nouveau tirage' : 'Régénérer'}</button>
              <button onClick={() => act(`/api/rounds/${preview.id}`, 'DELETE', undefined, 'Prévisualisation annulée')} className="btn-ghost">Annuler</button>
            </div>
          )}
        </Section>
      </div>
    )
  }

  const ms = currentMatches(live)
  return (
    <div className="space-y-6">
      <Section title={live.stage.label}>
        <ProgressBar data={live} />
        <PrimaryAction />
      </Section>
      <TimerControls />
      {ms.length === 0 ? <Empty icon="♠" title="Aucun tour en cours" hint="Générez le prochain tour : vous verrez les paires avant de publier." /> : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">{ms.map((m) => <MatchCard key={m.id} m={m} teams={teams} />)}</div>
      )}
    </div>
  )
}
