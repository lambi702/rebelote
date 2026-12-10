'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { formatClock, RED_SUITS, teamName, timerRemainingMs, type LiveState, type LiveTeam, type LiveTimer, type MatchStatus } from '@/lib/live-types'
import { useNow } from '@/lib/useLive'

// --- Couleurs -----------------------------------------------------------------------

/** Encre ou papier selon la luminance du fond. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#f3ead7'
  const n = parseInt(m[1], 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.6 ? '#1b1b1b' : '#f3ead7'
}

// --- Identité des doublettes ------------------------------------------------------------

/** Rond couleur de la doublette avec son symbole (équivalent du TeamBadge de FT). */
export function SuitBadge({ suit, color, size = 36, className = '' }: { suit: string; color: string; size?: number; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full leading-none ${className}`}
      style={{
        width: size, height: size, fontSize: size * 0.58, color: textOn(color),
        background: `radial-gradient(circle at 32% 28%, ${color}, ${color} 55%, color-mix(in srgb, ${color} 70%, black))`,
        boxShadow: `inset 0 0 0 ${Math.max(1.5, size / 18)}px rgba(255,255,255,0.35), 0 2px 6px -2px rgba(0,0,0,0.6)`,
      }}
      aria-hidden
    >
      {suit}
    </span>
  )
}

export function TeamLine({
  team, size = 32, className = '', sub, bold = true,
}: { team: LiveTeam | undefined | null; size?: number; className?: string; sub?: React.ReactNode; bold?: boolean }) {
  return (
    <span className={`flex min-w-0 items-center gap-2.5 ${className}`}>
      {team ? <SuitBadge suit={team.suit} color={team.color} size={size} /> : <span className="inline-block shrink-0 rounded-full border border-dashed border-current opacity-30" style={{ width: size, height: size }} />}
      <span className="min-w-0">
        <span className={`block truncate ${bold ? 'font-bold' : ''} ${team ? '' : 'italic opacity-50'}`}>{teamName(team)}</span>
        {sub && <span className="block truncate text-xs opacity-60">{sub}</span>}
      </span>
    </span>
  )
}

/** Numéro de table façon plaque laiton gravée (équivalent du NumberPlate de FT). */
export function TablePlate({ label, size = 'md', className = '' }: { label: string; size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const dims = { sm: 'min-w-[2.2rem] px-1.5 py-0.5 text-sm', md: 'min-w-[2.8rem] px-2 py-1 text-lg', lg: 'min-w-[3.6rem] px-2.5 py-1.5 text-2xl', xl: 'min-w-[5rem] px-3 py-2 text-4xl' }[size]
  if (!label) return null
  return (
    <span
      className={`inline-flex flex-col items-center justify-center rounded-md font-score leading-none text-rb-ink ${dims} ${className}`}
      style={{
        background: 'linear-gradient(160deg, #f3dc8a, #c9a227 45%, #9c7a16 80%, #d9b84a)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.6), inset 0 -2px 3px rgba(0,0,0,0.25), 0 3px 8px -3px rgba(0,0,0,0.7)',
        textShadow: '0 1px 0 rgba(255,255,255,0.45)',
      }}
      title={`Table ${label}`}
    >
      {size !== 'sm' && <span className="mb-0.5 text-[0.38em] font-bold uppercase tracking-[0.2em] opacity-60">Table</span>}
      {label}
    </span>
  )
}

/** Symbole en coin de carte (♠ ♥ ♦ ♣). */
export function SuitCorner({ suit, className = '' }: { suit: string; className?: string }) {
  return (
    <span className={`pointer-events-none absolute select-none text-sm leading-none ${RED_SUITS.has(suit) ? 'text-rb-red' : 'text-rb-ink'} ${className}`} aria-hidden>
      {suit}
    </span>
  )
}

export function CarteMaitre({ className = '' }: { className?: string }) {
  return (
    <span className={`badge-in inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rb-ink ${className}`}
      style={{ background: 'linear-gradient(180deg, #f0d77c, #c9a227)' }} title="Leader de la Mêlée">
      ♛ Carte maître
    </span>
  )
}

// --- États ------------------------------------------------------------------------------

const STATUS: Record<MatchStatus, { label: string; cls: string }> = {
  PENDING: { label: 'En jeu', cls: 'bg-rb-ink/10 text-rb-ink/60' },
  SUBMITTED: { label: 'À confirmer', cls: 'bg-rb-amber/25 text-[#8a5a00]' },
  DISPUTED: { label: 'Litige', cls: 'bg-rb-red/15 text-rb-red' },
  VALIDATED: { label: 'Validé ✓', cls: 'bg-rb-green/25 text-[#11683a]' },
}

export function StatusBadge({ status, className = '' }: { status: MatchStatus; className?: string }) {
  const s = STATUS[status]
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${s.cls} ${className}`}>{s.label}</span>
}

export function LiveDot({ live, stale }: { live: boolean; stale?: boolean }) {
  if (stale) return <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rb-paper/50">Hors ligne</span>
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${live ? 'bg-rb-green/15 text-rb-green' : 'bg-white/10 text-rb-paper/50'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${live ? 'pulse-dot bg-rb-green' : 'bg-rb-paper/40'}`} />
      {live ? 'Live' : 'Sync'}
    </span>
  )
}

export function useTimer(timer: LiveTimer | null) {
  const now = useNow(1000)
  const ms = timerRemainingMs(timer, now)
  return {
    ms,
    text: ms === null ? '' : ms <= 0 ? 'Dernière donne !' : formatClock(ms),
    urgent: ms !== null && ms <= 5 * 60 * 1000,
    over: ms !== null && ms <= 0,
    paused: Boolean(timer?.pausedAt),
  }
}

export function TimerPill({ timer, className = '' }: { timer: LiveTimer | null; className?: string }) {
  const t = useTimer(timer)
  if (!timer || t.ms === null) return null
  return (
    <span className={`inline-flex items-baseline gap-1.5 rounded-md px-2 py-0.5 ${t.urgent ? 'bg-rb-red/90 text-white' : 'bg-black/30 text-rb-paper'} ${className}`}>
      <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">{timer.label}{t.paused ? ' · pause' : ''}</span>
      <span className="font-score text-base">{t.text}</span>
    </span>
  )
}

// --- En-tête bois -------------------------------------------------------------------------

export function Header({ data, live, stale, right, compact = false }: {
  data: LiveState | null; live: boolean; stale?: boolean; right?: React.ReactNode; compact?: boolean
}) {
  return (
    <header className="sticky top-0 z-30">
      <div className="wood-band">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2.5">
          <Link href={data ? `/concours/${data.tournament.slug}` : '/'} className="min-w-0 flex-1">
            <p className={`font-display truncate leading-tight text-rb-paper ${compact ? 'text-xl' : 'text-2xl'}`}>{data?.tournament.name ?? 'La Rebelote'}</p>
            <p className="truncate text-xs text-rb-paper/60">
              {data?.stage.label ?? '…'}{data?.tournament.subtitle ? ` · ${data.tournament.subtitle}` : ''}
            </p>
          </Link>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <TimerPill timer={data?.timer ?? null} />
            <div className="flex items-center gap-2">{right}<LiveDot live={live} stale={stale} /></div>
          </div>
        </div>
      </div>
      <div className="brass-rule" />
    </header>
  )
}

// --- Pavé numérique géant ---------------------------------------------------------------------

export function NumPad({ onKey, disabled = false, okLabel, onOk }: { onKey: (k: string) => void; disabled?: boolean; okLabel?: string; onOk?: () => void }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', okLabel ? 'OK' : 'C']
  return (
    <div className="grid grid-cols-3 gap-2">
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          disabled={disabled}
          onClick={() => (k === 'OK' ? onOk?.() : onKey(k))}
          className={`h-14 rounded-lg text-2xl font-bold transition active:scale-95 disabled:opacity-40 ${
            k === 'OK' ? 'btn-brass h-14 text-lg' : k === '⌫' || k === 'C' ? 'bg-black/25 text-rb-paper/70' : 'bg-rb-paper text-rb-ink shadow-[0_3px_0_#c9b994]'
          }`}
        >
          {k === 'OK' ? okLabel : k}
        </button>
      ))}
    </div>
  )
}

// --- Toast ------------------------------------------------------------------------------------

type ToastState = { id: number; message: string; kind: 'ok' | 'error' } | null

export function useToast() {
  const [toast, setToast] = useState<ToastState>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const show = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    if (timer.current) clearTimeout(timer.current)
    setToast({ id: Date.now(), message, kind })
    timer.current = setTimeout(() => setToast(null), kind === 'error' ? 5000 : 3000)
  }, [])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const node = toast ? (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4">
      <div key={toast.id} className={`slide-up pointer-events-auto max-w-md rounded-xl px-4 py-3 text-sm font-bold shadow-2xl ${toast.kind === 'ok' ? 'bg-rb-paper text-rb-ink' : 'bg-rb-red text-white'}`}>
        {toast.message}
      </div>
    </div>
  ) : null
  return { show, node }
}

// --- Divers -----------------------------------------------------------------------------------

export function Empty({ icon = '♣', title, hint }: { icon?: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-2 text-4xl opacity-60">{icon}</span>
      <p className="font-display text-xl text-rb-paper/85">{title}</p>
      {hint && <p className="mt-1 max-w-xs text-sm text-rb-paper/50">{hint}</p>}
    </div>
  )
}

export function Spinner({ label = 'On bat les cartes…' }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center gap-3 text-rb-paper/50">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-rb-brass" />
      {label}
    </div>
  )
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

export type ApiResult<T> = { ok: boolean; status: number; network: boolean; data: T & { error?: string } }

/** fetch JSON. `network: true` = la requête n'a pas abouti (réseau du bar) → réessayable. */
export async function api<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<ApiResult<T>> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })
  } catch {
    return { ok: false, status: 0, network: true, data: { error: 'Réseau indisponible' } as T & { error?: string } }
  }
  let data: T & { error?: string }
  try {
    data = await res.json()
  } catch {
    data = { error: `Erreur ${res.status}` } as T & { error?: string }
  }
  return { ok: res.ok, status: res.status, network: res.status >= 502, data }
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n > 1 ? many : one}`
}

export function signed(n: number) {
  return n > 0 ? `+${n}` : String(n)
}

export function fmtWins(w: number) {
  return Number.isInteger(w) ? String(w) : w.toFixed(1).replace('.', ',')
}

/** 1er, 2e, 3e… */
export function ordinal(n: number) {
  return n === 1 ? '1er' : `${n}e`
}
