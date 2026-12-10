'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { QRCodeSVG } from 'qrcode.react'
import type { Seat } from '@rebelote/engine'
import { BOT_LEVELS, PERSONAS, type BotLevel, type SeatOccupant, type TableInfo } from '@rebelote/shared'
import { Avatar, EUX, NOUS, Sheet, isUs, posOf, type Pos } from './common'
import { BotAvatar } from './avatars'

type Props = {
  table: TableInfo
  mySeat: Seat | null
  meId: string | null
  sit: (s: Seat) => boolean
  setBot: (s: Seat, l: BotLevel | null) => unknown
  start: () => unknown
  notice?: { key: number; text: string } | null
}

/** Salle d'attente : 4 sièges en face-à-face, invitation (lien, QR, Partager), lancement. */
export function Lobby({ table, mySeat, meId, sit, setBot, start, notice }: Props) {
  const isHost = meId === table.hostId
  const [picker, setPicker] = useState<Seat | null>(null)
  const [copied, setCopied] = useState(false)
  const [url, setUrl] = useState('')
  const autoSat = useRef(false)
  const [toast, setToast] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    setToast(notice.text)
    const t = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(t)
  }, [notice])

  useEffect(() => setUrl(`${location.origin}/table/${table.code}`), [table.code])

  // L'invité qui arrive par le lien s'assoit tout seul à la première place libre.
  useEffect(() => {
    if (autoSat.current || mySeat !== null) return
    const free = ([0, 1, 2, 3] as Seat[]).find((s) => !table.seats[s])
    if (free !== undefined && sit(free)) autoSat.current = true
  }, [mySeat, table.seats, sit])

  const bottom: Seat = mySeat ?? 0
  const bySeatPos = useMemo(() => {
    const m: Record<Pos, Seat> = { bottom: 0, right: 1, top: 2, left: 3 }
    for (const s of [0, 1, 2, 3] as Seat[]) m[posOf(s, bottom)] = s
    return m
  }, [bottom])

  const filled = table.seats.filter(Boolean).length
  const hostSeat = table.seats.findIndex((o) => o?.kind === 'human' && o.playerId === table.hostId)
  const hostName = hostSeat >= 0 ? (table.seats[hostSeat] as Extract<SeatOccupant, { kind: 'human' }>).name : 'l’hôte'

  const share = async () => {
    const text = `Viens jouer à la belote avec nous ! Table ${table.code.toUpperCase()}`
    try {
      if (navigator.share) return await navigator.share({ title: 'La Rebelote', text, url })
    } catch {
      return
    }
    void copy()
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {}
  }

  const onSeat = (s: Seat) => {
    const o = table.seats[s]
    if (o?.kind === 'human') return
    if (isHost) return setPicker(s)
    if (s !== mySeat) sit(s)
  }

  const fillBots = () => {
    const free = ([0, 1, 2, 3] as Seat[]).filter((s) => !table.seats[s])
    free.forEach((s, i) => setBot(s, BOT_LEVELS[i % BOT_LEVELS.length]))
  }

  const seated = mySeat !== null
  const label = (s: Seat) => (seated ? (isUs(s, bottom) ? 'Nous' : 'Eux') : s % 2 === 0 ? 'Équipe 1' : 'Équipe 2')
  const color = (s: Seat) => (isUs(s, bottom) ? NOUS : EUX)

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 pb-safe pt-3">
      <header className="flex items-center justify-between gap-3">
        <Link href="/" className="flex h-11 items-center gap-1 text-sm font-semibold text-rb-paper/60" aria-label="Retour à l’accueil">
          <span aria-hidden className="text-lg">‹</span> Accueil
        </Link>
        <span className="font-score rounded-full bg-black/25 px-3 py-1 text-sm tracking-[0.2em] text-rb-paper/80" aria-label={`Code de la table ${table.code.split('').join(' ')}`}>
          {table.code.toUpperCase()}
        </span>
      </header>

      <div className="mt-2 text-center">
        <h1 className="font-display text-[2rem] leading-tight">{isHost ? 'Ta table' : `La table de ${hostName}`}</h1>
        <p className="text-sm text-rb-paper/60">
          {table.targetScore} points · {table.timed ? 'avec chrono' : 'sans chrono'} · tape un siège pour t’y asseoir
        </p>
      </div>

      {/* La table vue de dessus : on choisit son partenaire en s'asseyant en face. */}
      <div className="relative mx-auto mt-4 grid w-full max-w-[23rem] grid-cols-3 grid-rows-[auto_auto_auto] items-center gap-2">
        <div className="col-start-2 row-start-1">
          <SeatTile seat={bySeatPos.top} o={table.seats[bySeatPos.top]} me={mySeat} hostId={table.hostId} color={color(bySeatPos.top)} team={label(bySeatPos.top)} onTap={onSeat} />
        </div>
        <div className="col-start-1 row-start-2">
          <SeatTile seat={bySeatPos.left} o={table.seats[bySeatPos.left]} me={mySeat} hostId={table.hostId} color={color(bySeatPos.left)} team={label(bySeatPos.left)} onTap={onSeat} />
        </div>
        <div className="felt-oval col-start-2 row-start-2 mx-auto flex aspect-square w-full max-w-[7rem] flex-col items-center justify-center rounded-[2rem] text-center">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: NOUS }}>{seated ? 'Nous' : 'Équipe 1'}</span>
          <span className="font-display text-lg leading-none text-rb-paper/40">contre</span>
          <span className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: EUX }}>{seated ? 'Eux' : 'Équipe 2'}</span>
        </div>
        <div className="col-start-3 row-start-2">
          <SeatTile seat={bySeatPos.right} o={table.seats[bySeatPos.right]} me={mySeat} hostId={table.hostId} color={color(bySeatPos.right)} team={label(bySeatPos.right)} onTap={onSeat} />
        </div>
        <div className="col-start-2 row-start-3">
          <SeatTile seat={bySeatPos.bottom} o={table.seats[bySeatPos.bottom]} me={mySeat} hostId={table.hostId} color={color(bySeatPos.bottom)} team={label(bySeatPos.bottom)} onTap={onSeat} />
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-rb-paper/50">Ton partenaire est assis en face de toi.</p>

      {/* Invitation */}
      <section className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4" aria-label="Inviter des amis">
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-xl bg-[#fbf5e6] p-2">{url && <QRCodeSVG value={url} size={96} bgColor="#fbf5e6" fgColor="#1b1b1b" />}</div>
          <div className="min-w-0 flex-1">
            <p className="font-bold">Invite tes amis</p>
            <p className="text-xs leading-snug text-rb-paper/60">Ils scannent ou ouvrent le lien, tapent leur prénom, et s’assoient. Pas de compte à créer.</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <button className="btn-brass min-h-[48px]" onClick={share}>
            <ShareIcon /> Partager le lien
          </button>
          <button className="btn-ghost min-h-[48px] px-3" onClick={copy} aria-live="polite">
            {copied ? 'Copié ✓' : 'Copier'}
          </button>
        </div>
      </section>

      <div className="flex-1" />

      {/* Lancement */}
      {/* Fond plein (pas de dégradé transparent) : sinon le QR et le texte se voient à travers les boutons. */}
      <div className="sticky bottom-0 z-20 -mx-4 mt-4 bg-[#0b3328] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-18px_24px_-4px_#0b3328]">
        {isHost ? (
          <>
            <button className="btn-green w-full py-4 text-lg" disabled={filled < 4} onClick={start}>
              {filled < 4 ? `En attente de ${4 - filled} joueur${4 - filled > 1 ? 's' : ''}` : 'Lancer la partie'}
            </button>
            {filled < 4 && (
              <button className="btn-ghost mt-2 w-full" onClick={fillBots}>
                Compléter avec des bots
              </button>
            )}
          </>
        ) : (
          <p className="rounded-xl bg-black/25 px-4 py-4 text-center text-sm text-rb-paper/75" role="status">
            <span className="pulse-dot mr-2 inline-block h-2 w-2 rounded-full bg-rb-amber align-middle" />
            {filled < 4 ? `On attend encore ${4 - filled} joueur${4 - filled > 1 ? 's' : ''}…` : `Tout le monde est là : ${hostName} va lancer la partie.`}
          </p>
        )}
      </div>

      {toast && (
        <div className="hint-pop fixed bottom-24 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-rb-paper px-4 py-2 text-sm font-bold text-rb-ink shadow-xl" role="alert">
          {toast}
        </div>
      )}
      <Sheet open={picker !== null} onClose={() => setPicker(null)} title="Qui s’assoit ici ?">
        {picker !== null && (
          <div className="space-y-2">
            {mySeat !== picker && (
              <button className="btn-brass w-full justify-start py-3.5" onClick={() => (sit(picker), setPicker(null))}>
                M’asseoir ici
              </button>
            )}
            {BOT_LEVELS.map((lvl) => {
              const p = PERSONAS[lvl]
              const current = table.seats[picker]?.kind === 'bot' && (table.seats[picker] as { level: BotLevel }).level === lvl
              return (
                <button
                  key={lvl}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition active:scale-[0.98] ${current ? 'border-rb-brass bg-rb-brass/15' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'}`}
                  onClick={() => (setBot(picker, lvl), setPicker(null))}
                >
                  <BotAvatar level={lvl} size={52} />
                  <span className="min-w-0">
                    <span className="block font-bold">{p.name}</span>
                    <span className="block text-sm italic text-rb-paper/75">{p.tagline}</span>
                    <span className="block text-xs text-rb-paper/50">{p.style}</span>
                  </span>
                </button>
              )
            })}
            {table.seats[picker]?.kind === 'bot' && (
              <button className="btn-ghost w-full" onClick={() => (setBot(picker, null), setPicker(null))}>
                Libérer le siège
              </button>
            )}
          </div>
        )}
      </Sheet>
    </div>
  )
}

function SeatTile({ seat, o, me, hostId, color, team, onTap }: { seat: Seat; o: SeatOccupant | null; me: Seat | null; hostId: string; color: string; team: string; onTap: (s: Seat) => void }) {
  const mine = me === seat
  const sub = !o
    ? 'Libre'
    : o.kind === 'bot'
      ? 'Bot'
      : mine
        ? o.playerId === hostId
          ? 'Toi · hôte'
          : 'Toi'
        : o.playerId === hostId
          ? 'Hôte'
          : o.connected
            ? 'Prêt'
            : 'Hors ligne'
  const name = !o ? 'S’asseoir ici' : o.kind === 'bot' ? PERSONAS[o.level].short : o.name
  return (
    <button
      onClick={() => onTap(seat)}
      className={`relative flex w-full flex-col items-center gap-1 rounded-2xl border-2 px-2 pb-2 pt-3 text-center transition active:scale-[0.97] ${o ? 'bg-black/25' : 'border-dashed bg-white/[0.03] hover:bg-white/[0.07]'}`}
      style={{ borderColor: o ? color : `${color}66` }}
      aria-label={`${team}, siège ${seat + 1} : ${o ? name : 'libre, tape pour t’y asseoir'}`}
    >
      <span className="absolute -top-2.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-rb-ink" style={{ background: color }}>
        {team}
      </span>
      <span className="relative">
        <Avatar o={o} size={52} className={o?.kind === 'human' && !o.connected ? 'opacity-50' : ''} />
        {o?.kind === 'human' && <span className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-[#0d3b2e] ${o.connected ? 'bg-rb-green' : 'bg-white/30'}`} aria-hidden />}
      </span>
      <span className={`max-w-full truncate text-[13px] font-bold leading-tight ${o ? '' : 'text-rb-paper/60'}`}>{name}</span>
      <span className="text-[11px] text-rb-paper/50">{sub}</span>
    </button>
  )
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  )
}
