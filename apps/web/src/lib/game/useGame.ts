'use client'

/**
 * Connexion WebSocket au serveur de jeu, côté navigateur.
 * - Ticket court demandé à /api/jeu/ticket à CHAQUE (re)connexion.
 * - Reconnexion automatique (backoff 0,5 → 5 s), immédiate au retour au premier
 *   plan ou du réseau. Le serveur renvoie la vue complète à la reconnexion.
 * - Séquencement : un trou de seq → `resync` (état complet).
 * - `actionSeq` = dernier seq connu : un double tap ou un renvoi ne joue jamais deux fois.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Card, PlayerView, Seat, Suit } from '@rebelote/engine'
import type { BotLevel, ClientMsg, PublicEvent, QuickChatId, ServerMsg, TableInfo } from '@rebelote/shared'

export type Snapshot = { seq: number; mySeat: Seat | null; view: PlayerView | null; table: TableInfo }
export type LinkState = 'connecting' | 'open' | 'reconnecting' | 'offline'
export type ChatBubble = { key: number; seat: Seat; id: QuickChatId }

export function useGame(code: string, handlers: { onEvent?: (e: PublicEvent, snap: Snapshot) => void; onNudge?: (seat: Seat) => void } = {}) {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [link, setLink] = useState<LinkState>('connecting')
  const [fatal, setFatal] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ key: number; text: string } | null>(null)
  const [chats, setChats] = useState<ChatBubble[]>([])
  const [pending, setPending] = useState(false)
  const [me, setMe] = useState<{ playerId: string; name: string } | null>(null)
  const [latency, setLatency] = useState<number | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const snapRef = useRef<Snapshot | null>(null)
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers
  const attempt = useRef(0)
  const stopped = useRef(false)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const apply = useCallback((s: Snapshot) => {
    snapRef.current = s
    setSnap(s)
  }, [])

  const clearPending = useCallback(() => {
    setPending(false)
    if (pendingTimer.current) clearTimeout(pendingTimer.current)
  }, [])

  const rawSend = useCallback((msg: ClientMsg) => {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg))
      return true
    }
    return false
  }, [])

  const gen = useRef(0)
  const connect = useCallback(async () => {
    if (stopped.current) return
    const myGen = ++gen.current
    if (retryTimer.current) clearTimeout(retryTimer.current)
    const prev = wsRef.current
    if (prev && (prev.readyState === WebSocket.OPEN || prev.readyState === WebSocket.CONNECTING)) return
    setLink(snapRef.current ? 'reconnecting' : 'connecting')
    let ticket: string, wsUrl: string
    try {
      const r = await fetch('/api/jeu/ticket', { method: 'POST', cache: 'no-store' })
      if (r.status === 401) return setFatal('NO_IDENTITY')
      if (!r.ok) throw new Error(String(r.status))
      ;({ ticket, wsUrl } = await r.json())
    } catch {
      return scheduleRetry()
    }
    // Une connexion plus récente a été lancée entre-temps (ou le composant est démonté).
    if (myGen !== gen.current || stopped.current) return
    const base = wsUrl || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    const ws = new WebSocket(`${base}?ticket=${encodeURIComponent(ticket)}`)
    wsRef.current = ws
    ws.onopen = () => {
      attempt.current = 0
      ws.send(JSON.stringify({ t: 'join', code } satisfies ClientMsg))
    }
    ws.onmessage = (m) => {
      let msg: ServerMsg
      try {
        msg = JSON.parse(String(m.data))
      } catch {
        return
      }
      onMessage(msg)
    }
    ws.onclose = () => {
      if (wsRef.current === ws) wsRef.current = null
      clearPending()
      if (!stopped.current) scheduleRetry()
    }
    ws.onerror = () => ws.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  const scheduleRetry = useCallback(() => {
    if (stopped.current) return
    setLink(navigator.onLine === false ? 'offline' : snapRef.current ? 'reconnecting' : 'connecting')
    const delay = Math.min(5000, 500 * 2 ** attempt.current++)
    if (retryTimer.current) clearTimeout(retryTimer.current)
    retryTimer.current = setTimeout(() => void connect(), delay)
  }, [connect])

  const onMessage = (msg: ServerMsg) => {
    switch (msg.t) {
      case 'welcome':
        setMe(msg.me)
        return
      case 'state':
        clearPending()
        setLink('open')
        apply({ seq: msg.seq, mySeat: msg.mySeat, view: msg.view, table: msg.table })
        return
      case 'event': {
        const cur = snapRef.current
        if (cur && msg.seq <= cur.seq) return // déjà vu
        if (!cur || msg.seq !== cur.seq + 1) {
          rawSend({ t: 'resync' })
          return
        }
        clearPending()
        const next = { seq: msg.seq, mySeat: cur.mySeat, view: msg.view, table: msg.table }
        apply(next)
        handlersRef.current.onEvent?.(msg.event, next)
        return
      }
      case 'table': {
        const cur = snapRef.current
        if (cur) apply({ ...cur, mySeat: msg.mySeat, table: msg.table })
        return
      }
      case 'chat': {
        const key = Date.now() + Math.random()
        setChats((c) => [...c.filter((x) => x.seat !== msg.seat), { key, seat: msg.seat, id: msg.id }])
        setTimeout(() => setChats((c) => c.filter((x) => x.key !== key)), 3200)
        return
      }
      case 'nudge':
        handlersRef.current.onNudge?.(msg.seat)
        return
      case 'pong':
        setLatency(Date.now() - msg.ts)
        return
      case 'error':
        clearPending()
        if (msg.code === 'NOT_FOUND') return setFatal('NOT_FOUND')
        if (msg.code === 'STALE') return // l'état complet suit
        setNotice({ key: Date.now(), text: msg.message })
        return
    }
  }

  useEffect(() => {
    stopped.current = false
    void connect()
    const wake = () => {
      if (document.visibilityState === 'visible' && !wsRef.current) {
        attempt.current = 0
        void connect()
      }
    }
    const online = () => {
      attempt.current = 0
      void connect()
    }
    const offline = () => setLink('offline')
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    const ping = setInterval(() => rawSend({ t: 'ping', ts: Date.now() }), 15000)
    return () => {
      stopped.current = true
      gen.current++
      clearInterval(ping)
      if (retryTimer.current) clearTimeout(retryTimer.current)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      wsRef.current?.close()
      wsRef.current = null
    }
  }, [connect, rawSend])

  const act = useCallback(
    (msg: ClientMsg) => {
      if (pending) return
      if (!rawSend(msg)) return setNotice({ key: Date.now(), text: 'Connexion en cours… réessaie dans un instant.' })
      setPending(true)
      if (pendingTimer.current) clearTimeout(pendingTimer.current)
      pendingTimer.current = setTimeout(() => {
        setPending(false)
        rawSend({ t: 'resync' })
      }, 6000)
    },
    [pending, rawSend],
  )

  const seq = () => snapRef.current?.seq ?? 0
  return {
    snap,
    link,
    fatal,
    notice,
    chats,
    pending,
    me,
    latency,
    play: (card: Card) => act({ t: 'play', actionSeq: seq(), card }),
    pass: () => act({ t: 'bid', actionSeq: seq(), bid: { type: 'PASS' } }),
    take: (suit: Suit) => act({ t: 'bid', actionSeq: seq(), bid: { type: 'TAKE', suit } }),
    sit: (seat: Seat) => rawSend({ t: 'sit', seat }),
    stand: () => rawSend({ t: 'stand' }),
    setBot: (seat: Seat, level: BotLevel | null) => rawSend({ t: 'setBot', seat, level }),
    start: () => rawSend({ t: 'start' }),
    cont: (dealNumber: number) => rawSend({ t: 'continue', dealNumber }),
    chat: (id: QuickChatId) => rawSend({ t: 'quickChat', id }),
    rematch: () => rawSend({ t: 'rematch' }),
  }
}
