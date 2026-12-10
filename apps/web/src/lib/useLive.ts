'use client'

import { useEffect, useRef, useState } from 'react'
import type { LiveState } from './live-types'
import { useConcours } from '@/components/ConcoursContext'

/**
 * État live partagé (classement, parties, tableaux, annonces) : SSE sur
 * /api/live/stream, repli automatique sur du polling de /api/live si
 * EventSource échoue (proxy, réseau mobile capricieux...). Reconnexion SSE
 * retentée périodiquement.
 */
export function useLive(pollMs = 5000): { data: LiveState | null; live: boolean; stale: boolean; missing: boolean } {
  const { slug } = useConcours()
  const [missing, setMissing] = useState(false)
  const [data, setData] = useState<LiveState | null>(null)
  const [live, setLive] = useState(false)
  const [lastAt, setLastAt] = useState(0)
  const [now, setNow] = useState(Date.now())
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    let es: EventSource | null = null
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | null = null

    const accept = (state: LiveState) => {
      if (cancelled) return
      setData(state)
      setLastAt(Date.now())
    }
    const poll = async () => {
      try {
        const res = await fetch(`/api/concours/${slug}/live`, { cache: 'no-store' })
        if (res.ok) accept(await res.json())
        else if (res.status === 404 && !cancelled) setMissing(true)
      } catch { /* prochain tick */ }
    }
    const startPolling = () => {
      setLive(false)
      if (pollRef.current) return
      poll()
      pollRef.current = setInterval(poll, pollMs)
    }
    const stopPolling = () => {
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = null
    }
    const connect = () => {
      if (cancelled) return
      try {
        es = new EventSource(`/api/concours/${slug}/live/stream`)
        es.onmessage = (event) => {
          setLive(true)
          stopPolling()
          accept(JSON.parse(event.data))
        }
        es.onerror = () => {
          es?.close()
          startPolling()
          retry = setTimeout(connect, 15000)
        }
      } catch {
        startPolling()
      }
    }
    connect()
    const tick = setInterval(() => setNow(Date.now()), 5000)

    return () => {
      cancelled = true
      es?.close()
      stopPolling()
      if (retry) clearTimeout(retry)
      clearInterval(tick)
    }
  }, [pollMs, slug])

  return { data, live, stale: lastAt > 0 && now - lastAt > 30000, missing }
}

/** Re-render toutes les `ms` (horloges, "il y a 2 min"). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** Mémorise "ma doublette" sur ce téléphone, PAR CONCOURS (simple confort, rien de sensible). */
export function useMyTeam(): [string | null, (slug: string | null) => void] {
  const key = `rb_my_team_${useConcours().slug}`
  const [slug, setSlug] = useState<string | null>(null)
  useEffect(() => {
    try { setSlug(localStorage.getItem(key)) } catch { /* navigation privée */ }
  }, [key])
  const update = (next: string | null) => {
    setSlug(next)
    try {
      if (next) localStorage.setItem(key, next)
      else localStorage.removeItem(key)
    } catch { /* ignore */ }
  }
  return [slug, update]
}
