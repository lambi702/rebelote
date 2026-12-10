'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { LiveState } from '@/lib/live-types'
import type { TournamentConfig } from '@rebelote/tournament/config'
import { api } from '@/components/ui'
import { useConcours } from '@/components/ConcoursContext'

/** role : « admin » = organisateur (OWNER / CO_ORGANIZER), « referee » = arbitre (compte REFEREE ou PIN). */
export type StaffUser = { role: 'admin' | 'referee'; id: string; name: string; kind?: 'user' | 'pin'; tournamentRole?: 'OWNER' | 'CO_ORGANIZER' | 'REFEREE' }
export type Proposal = { scoreA: number; scoreB: number; at: string }
export type Overview = {
  staff: StaffUser
  tournament: {
    id: string; slug: string; name: string; subtitle: string; phase: LiveState['tournament']['phase']
    visibility: 'PUBLIC' | 'UNLISTED' | 'PRIVATE'; registrationMode: 'ONSITE' | 'ONLINE' | 'BOTH'
    venueName: string; venueAddress: string; startsAt: string | null; maxTeams: number | null
  }
  config: TournamentConfig
  simulation: boolean
  preview: { id: string; number: number; windowUsed: number | null; matches: Array<{ id: string; table: number | null; teamAId: string | null; teamBId: string | null; isBye: boolean; isRematch: boolean }> } | null
  proposals: Record<string, { A: Proposal | null; B: Proposal | null }>
  draft: { main: string[]; losers: string[] } | null
  counts: { teams: number; active: number; admins: number; referees: number }
  suggestions: { swissRounds: number; mainSize: number; effectiveSwissRounds: number; effectiveMainSize: number; effectiveLosersSize: number; estimatedMin: number }
}

type Ctx = {
  staff: StaffUser
  isAdmin: boolean
  live: LiveState | null
  overview: Overview | null
  refresh: () => Promise<void>
  /** Action API (chemin relatif au concours : '/actions', '/teams'…) avec toast d'erreur/succès et rafraîchissement. */
  act: (url: string, method: string, body?: unknown, okMsg?: string) => Promise<{ ok: boolean; data: Record<string, unknown> }>
  toast: (m: string, k?: 'ok' | 'error') => void
}

const StaffCtx = createContext<Ctx | null>(null)

export function useStaff(): Ctx {
  const c = useContext(StaffCtx)
  if (!c) throw new Error('useStaff hors StaffProvider')
  return c
}

export function StaffProvider({ staff, live, toast, children }: { staff: StaffUser; live: LiveState | null; toast: Ctx['toast']; children: React.ReactNode }) {
  const concours = useConcours()
  const [overview, setOverview] = useState<Overview | null>(null)
  const refresh = useCallback(async () => {
    const res = await api<Overview>(concours.api('/staff/overview'))
    if (res.ok) setOverview(res.data)
  }, [concours.slug]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { refresh() }, [refresh, live?.generatedAt])

  const act = useCallback<Ctx['act']>(async (url, method, body, okMsg) => {
    const res = await api<Record<string, unknown>>(concours.api(url), method, body)
    if (!res.ok) toast(res.data.error ?? 'Erreur', 'error')
    else if (okMsg) toast(okMsg)
    await refresh()
    return { ok: res.ok, data: res.data }
  }, [refresh, toast, concours.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <StaffCtx.Provider value={{ staff, isAdmin: staff.role === 'admin', live, overview, refresh, act, toast }}>
      {children}
    </StaffCtx.Provider>
  )
}
