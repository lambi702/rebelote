'use client'

/**
 * L'écran de jeu (handover v2 §5.6). Mobile portrait d'abord, sans scroll.
 * Moi en bas, partenaire en face, adversaires à gauche et à droite (sens de jeu
 * inverse des aiguilles d'une montre : le suivant est à droite).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { cardId, type Card, type PlayerView, type Seat, type Suit } from '@rebelote/engine'
import { PERSONAS, SUIT_NAME, explainIllegal, quickChatText, type PublicEvent, type SeatOccupant, type TableInfo } from '@rebelote/shared'
import { CardBack, CardFace, SuitIcon, suitColor } from './cards'
import { Avatar, EUX, NOUS, RobotBadge, isUs, occupantName, posOf, type Pos } from './common'
import { Hand } from './Hand'
import { DealRecap, GameOver, LastTrickSheet, MenuSheet, QuickChatSheet, ScoreSheet } from './overlays'
import type { ChatBubble, LinkState, Snapshot } from '@/lib/game/useGame'
import { sfx, usePrefs, useWakeLock, vibrate } from '@/lib/game/fx'

type Props = {
  snap: Snapshot & { view: PlayerView; mySeat: Seat }
  link: LinkState
  pending: boolean
  chats: ChatBubble[]
  api: {
    play: (c: Card) => void
    pass: () => void
    take: (s: Suit) => void
    cont: (n: number) => void
    chat: (id: import('@rebelote/shared').QuickChatId) => void
    rematch: () => void
  }
  /** Le parent branche ici les événements reçus et les rappels doux. */
  bindEvents: (fn: { onEvent: (e: PublicEvent, s: Snapshot) => void; onNudge: (seat: Seat) => void } | null) => void
  notice: { key: number; text: string } | null
}

const HOLD_MS = 1000
const COLLECT_MS = 380

type Held = { cards: { seat: Seat; card: Card }[]; winner: Seat; collecting: boolean }
type Bubble = { key: number; text: string; tone: 'bid' | 'take' | 'belote' | 'chat' }

export function GameTable({ snap, link, pending, chats, api, bindEvents, notice }: Props) {
  const router = useRouter()
  const { view, table, mySeat: me } = snap
  const [prefs, setPrefs] = usePrefs()
  const [held, setHeld] = useState<Held | null>(null)
  const [bubbles, setBubbles] = useState<Partial<Record<Seat, Bubble>>>({})
  const [selected, setSelected] = useState<string | null>(null)
  const [hint, setHint] = useState<{ key: number; text: string } | null>(null)
  const [sheet, setSheet] = useState<null | 'last' | 'scores' | 'chat' | 'menu'>(null)
  const [nudged, setNudged] = useState(false)
  const [rematchAsked, setRematchAsked] = useState(false)
  const holdTimers = useRef<ReturnType<typeof setTimeout>[]>([])

  useWakeLock(table.status === 'PLAYING')

  const bubble = useCallback((seat: Seat, text: string, tone: Bubble['tone'], ms = 1800) => {
    const key = Date.now() + Math.random()
    setBubbles((b) => ({ ...b, [seat]: { key, text, tone } }))
    setTimeout(() => setBubbles((b) => (b[seat]?.key === key ? { ...b, [seat]: undefined } : b)), ms)
  }, [])

  // Événements → sons, bulles, pli tenu puis ramassé.
  useEffect(() => {
    bindEvents({
      onEvent: (e, s) => {
        if (e.action === 'PLAY') sfx.card()
        if (e.action === 'TAKE' && e.seat !== undefined && e.suit) bubble(e.seat, `Je prends ${suitWord(e.suit)} !`, 'take', 2200)
        if (e.belote && e.seat !== undefined) {
          bubble(e.seat, e.belote === 'BELOTE' ? 'Belote !' : 'Rebelote !', 'belote', 2000)
          sfx.belote()
        }
        if (e.deal?.redeal) setHint({ key: Date.now(), text: 'Tout le monde a passé : on redistribue.' })
        if (e.kind === 'nextDeal') setSelected(null)
        if (e.trick) {
          holdTimers.current.forEach(clearTimeout)
          setHeld({ cards: e.trick.cards, winner: e.trick.winner, collecting: false })
          holdTimers.current = [
            setTimeout(() => {
              setHeld((h) => (h ? { ...h, collecting: true } : h))
              sfx.trick()
            }, HOLD_MS),
            setTimeout(() => setHeld(null), HOLD_MS + COLLECT_MS),
          ]
        }
        if (e.gameOver) setTimeout(() => (e.gameOver!.winner === s.mySeat! % 2 ? sfx.win() : sfx.lose()), HOLD_MS)
        setNudged(false)
        const v = s.view
        if (v && v.turn === s.mySeat && (v.phase === 'PLAYING' || v.phase.startsWith('BIDDING'))) {
          setTimeout(() => {
            sfx.myTurn()
            vibrate(25)
          }, e.trick ? HOLD_MS + COLLECT_MS : 150)
        }
      },
      onNudge: (seat) => {
        if (seat === me) {
          setNudged(true)
          vibrate([40, 80, 40])
          sfx.myTurn()
        }
      },
    })
    return () => bindEvents(null)
  }, [bindEvents, bubble, me])

  useEffect(() => () => holdTimers.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (notice) setHint({ key: notice.key, text: notice.text })
  }, [notice])
  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => setHint((h) => (h?.key === hint.key ? null : h)), 2600)
    return () => clearTimeout(t)
  }, [hint])
  useEffect(() => {
    if (rematchAsked && table.rematchCode) router.push(`/table/${table.rematchCode}`)
  }, [rematchAsked, table.rematchCode, router])
  // Chat rapide → bulles.
  useEffect(() => {
    for (const c of chats) bubble(c.seat, quickChatText(c.id), 'chat', 3000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chats.map((c) => c.key).join()])

  const bidding = view.phase === 'BIDDING_1' || view.phase === 'BIDDING_2'
  const myTurn = view.turn === me && !held && !pending
  const canPlay = view.phase === 'PLAYING' && myTurn
  const playable = useMemo(() => {
    if (!canPlay) return null
    return new Set(view.legal.flatMap((a) => (a.type === 'PLAY' ? [cardId(a.card)] : [])))
  }, [canPlay, view.legal])

  useEffect(() => {
    if (!canPlay) setSelected(null)
  }, [canPlay])

  const onTapCard = (c: Card) => {
    const id = cardId(c)
    if (bidding) return setHint({ key: Date.now(), text: 'Ce sont les enchères : prends ou passe d’abord.' })
    if (view.phase !== 'PLAYING') return
    if (view.turn !== me) return setHint({ key: Date.now(), text: `Patience : c’est à ${occupantName(table.seats[view.turn!])} de jouer.` })
    if (held) return
    const why = explainIllegal(view, c)
    if (why) {
      sfx.tap()
      vibrate(12)
      return setHint({ key: Date.now(), text: why })
    }
    if (selected === id) return playCard(c)
    sfx.tap()
    setSelected(id)
  }
  const playCard = (c: Card) => {
    if (!canPlay || explainIllegal(view, c)) return
    setSelected(null)
    setNudged(false)
    api.play(c)
  }

  // Pli affiché au centre.
  const trickCards = held?.cards ?? view.currentTrick?.cards ?? []
  // Ce qui est déjà sur la table à l'ouverture (ou à la reconnexion) n'est pas animé.
  const initialIds = useRef<Set<string> | null>(null)
  if (initialIds.current === null) initialIds.current = new Set([...trickCards.map((t) => cardId(t.card)), ...(view.turnedCard ? [`turned-${view.dealNumber}`] : [])])
  const animate = (id: string) => !initialIds.current!.has(id)
  const roundBids = useMemo(() => {
    const m: Partial<Record<Seat, { action: 'PASS' | 'TAKE'; suit?: Suit }>> = {}
    if (!bidding) return m
    const round = view.phase === 'BIDDING_1' ? 1 : 2
    for (const b of view.bids) if (b.round === round) m[b.seat] = { action: b.action, suit: b.suit }
    return m
  }, [bidding, view.bids, view.phase])

  const dealPoints = useMemo(() => {
    const p: [number, number] = [0, 0]
    for (const t of view.tricks ?? []) if (t.winner !== undefined) p[t.winner % 2] += t.points ?? 0
    return me % 2 === 0 ? p : ([p[1], p[0]] as [number, number])
  }, [view.tricks, me])

  const [usScore, themScore] = me % 2 === 0 ? view.score : [view.score[1], view.score[0]]
  const seatAt = (p: Pos) => ([0, 1, 2, 3] as Seat[]).find((s) => posOf(s, me) === p)!
  const overDeal = view.phase === 'DEAL_OVER' && !held
  const overGame = view.phase === 'GAME_OVER' && !held

  return (
    <div className="game-root mx-auto flex h-[100dvh] max-w-[640px] flex-col overflow-clip">
      <ConnectionBanner link={link} />

      {/* ── Bandeau : score, atout ── */}
      <header className="relative z-20 flex items-stretch gap-2 px-2 pt-[max(env(safe-area-inset-top),0.5rem)]">
        <button className="flex h-12 w-11 shrink-0 items-center justify-center rounded-xl bg-black/25 text-rb-paper/80" onClick={() => setSheet('menu')} aria-label="Menu">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
        <button className="flex min-w-0 flex-1 items-center justify-center gap-3 rounded-xl bg-black/25 px-3" onClick={() => setSheet('scores')} aria-label={`Score : nous ${usScore}, eux ${themScore}, objectif ${view.rules.targetScore}. Ouvrir la feuille de marque`}>
          <ScoreCell label="Nous" value={usScore} color={NOUS} sub={view.phase === 'PLAYING' && (view.tricks?.length ?? 0) > 0 ? dealPoints[0] : null} />
          <span className="flex flex-col items-center leading-none">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-rb-paper/40">sur</span>
            <span className="font-score text-xs text-rb-paper/60">{view.rules.targetScore}</span>
          </span>
          <ScoreCell label="Eux" value={themScore} color={EUX} sub={view.phase === 'PLAYING' && (view.tricks?.length ?? 0) > 0 ? dealPoints[1] : null} />
        </button>
        <TrumpBadge view={view} table={table} fourColor={prefs.fourColor} />
      </header>

      {/* ── La table ── */}
      <main className="relative min-h-0 flex-1" onClick={() => setSelected(null)}>
        <div className="table-felt absolute inset-x-1 inset-y-1 rounded-[2rem]" aria-hidden />
        {(['top', 'left', 'right'] as Pos[]).map((p) => {
          const s = seatAt(p)
          return (
            <PlayerSpot
              key={p}
              pos={p}
              seat={s}
              me={me}
              o={table.seats[s]}
              view={view}
              table={table}
              active={view.turn === s && !held && (bidding || view.phase === 'PLAYING')}
              bid={roundBids[s]}
              bubble={bubbles[s]}
            />
          )
        })}

        {/* Centre : retourne pendant les enchères, pli en cours ensuite. */}
        <div className="absolute left-1/2 top-[46%] h-0 w-0">
          {bidding && view.turnedCard && (
            <div className="absolute -translate-x-1/2 -translate-y-1/2 text-center">
              <div className={`turned-card mx-auto ${animate(`turned-${view.dealNumber}`) ? 'deal-in' : ''}`} style={{ width: 'var(--tw)', height: 'calc(var(--tw) * 1.4)' }}>
                <CardFace card={view.turnedCard} fourColor={prefs.fourColor} className="h-full w-full drop-shadow-2xl" />
              </div>
              <p className="mt-1.5 whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.14em] text-rb-paper/55">{view.phase === 'BIDDING_1' ? 'La retourne' : '2e tour : choisir l’atout'}</p>
            </div>
          )}
          {!bidding &&
            trickCards.map(({ seat, card }, i) => {
              const p = posOf(seat, me)
              const wp = held ? posOf(held.winner, me) : p
              return (
                <div
                  key={cardId(card)}
                  className={`trick-card absolute ${held?.collecting ? `collect collect-${wp}` : animate(cardId(card)) ? `fly-in from-${p}` : ''}`}
                  style={{ zIndex: i + 1, ['--tr' as string]: `${TRICK_ROT[p]}deg` }}
                >
                  <div className={`trick-pos pos-${p}`}>
                    <CardFace card={card} fourColor={prefs.fourColor} className={`h-full w-full drop-shadow-xl ${held && !held.collecting && seat === held.winner ? 'winner-glow' : ''}`} />
                  </div>
                </div>
              )
            })}
        </div>

        {/* Dernier pli : coin haut droit. */}
        {view.phase === 'PLAYING' && view.lastTrick && !held && (
          <button
            className="absolute right-2 top-2 z-10 flex h-11 items-center gap-1.5 rounded-xl bg-black/25 px-2.5 text-[11px] font-bold text-rb-paper/70"
            onClick={(e) => (e.stopPropagation(), setSheet('last'))}
            aria-label="Revoir le dernier pli"
          >
            <span className="relative block h-6 w-5">
              <CardBack className="absolute left-0 top-0 h-6 w-[17px] -rotate-12" />
              <CardBack className="absolute left-1 top-0 h-6 w-[17px] rotate-6" />
            </span>
            Dernier pli
          </button>
        )}

        {/* Ma bulle (chat, belote, prise) */}
        {bubbles[me] && (
          <div className="pointer-events-none absolute bottom-2 left-1/2 z-30 -translate-x-1/2">
            <SpeechBubble b={bubbles[me]!} dir="down" />
          </div>
        )}
      </main>

      {/* ── Zone d'action ── */}
      <section className="relative z-20 flex min-h-[64px] items-center justify-center px-3" aria-live="polite">
        {hint && (
          <div key={hint.key} className="hint-pop absolute bottom-full left-1/2 z-30 mb-1 -translate-x-1/2 whitespace-nowrap rounded-full bg-rb-paper px-4 py-2 text-sm font-bold text-rb-ink shadow-xl">
            {hint.text}
          </div>
        )}
        {bidding && view.turn === me && !pending ? (
          <BidPanel view={view} onPass={api.pass} onTake={api.take} fourColor={prefs.fourColor} />
        ) : (
          <StatusLine view={view} table={table} me={me} held={Boolean(held)} nudged={nudged} selected={selected !== null} />
        )}
      </section>

      {/* ── Moi ── */}
      <div className="relative z-10 flex items-center gap-2 px-3">
        <MeStrip o={table.seats[me]} seat={me} view={view} active={view.turn === me && !held && (bidding || view.phase === 'PLAYING')} />
        <div className="flex-1" />
        <button className="flex h-11 items-center gap-1.5 rounded-xl bg-black/25 px-3 text-sm font-bold text-rb-paper/80" onClick={() => setSheet('chat')} aria-label="Envoyer un message rapide">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
            <path d="M4 5h16v11H9l-5 4Z" />
          </svg>
          Message
        </button>
      </div>

      {/* ── Ma main ── */}
      <div className={`relative z-10 pb-safe ${canPlay ? 'hand-active' : ''}`}>
        <Hand
          cards={view.hand}
          playable={playable}
          selected={selected}
          disabled={false}
          fourColor={prefs.fourColor}
          dealKey={`${view.dealNumber}-${view.phase === 'BIDDING_1' ? 'b' : 'p'}`}
          onTap={onTapCard}
          onSwipePlay={playCard}
        />
      </div>

      {overDeal && <DealRecap view={view} table={table} me={me} fourColor={prefs.fourColor} onContinue={() => api.cont(view.dealNumber)} />}
      {overGame && (
        <GameOver
          view={view}
          table={table}
          me={me}
          rematchAsked={rematchAsked}
          onRematch={() => {
            if (table.rematchCode) return router.push(`/table/${table.rematchCode}`)
            setRematchAsked(true)
            api.rematch()
          }}
          onHome={() => router.push('/')}
        />
      )}
      {sheet === 'last' && <LastTrickSheet trick={view.lastTrick} table={table} me={me} fourColor={prefs.fourColor} onClose={() => setSheet(null)} />}
      {sheet === 'scores' && <ScoreSheet history={table.history} table={table} me={me} view={view} onClose={() => setSheet(null)} />}
      {sheet === 'chat' && (
        <QuickChatSheet
          onPick={(id) => {
            api.chat(id)
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'menu' && <MenuSheet code={table.code} prefs={prefs} setPrefs={setPrefs} onScores={() => setSheet('scores')} onQuit={() => router.push('/')} onClose={() => setSheet(null)} />}
    </div>
  )
}

const TRICK_ROT: Record<Pos, number> = { bottom: 3, top: -4, left: 8, right: -7 }
const suitWord = (s: Suit) => ({ S: '♠', H: '♥', D: '♦', C: '♣' })[s]

function ScoreCell({ label, value, color, sub }: { label: string; value: number; color: string; sub: number | null }) {
  return (
    <span className="flex min-w-[3.6rem] flex-col items-center leading-none">
      <span className="text-[10px] font-extrabold uppercase tracking-[0.16em]" style={{ color }}>
        {label}
      </span>
      <span className="tnum mt-0.5 text-[1.6rem] font-extrabold text-rb-paper">{value}</span>
      <span className="tnum h-3 text-[10px] font-semibold text-rb-paper/50">{sub !== null ? `+${sub} en cours` : ''}</span>
    </span>
  )
}

function TrumpBadge({ view, table, fourColor }: { view: PlayerView; table: TableInfo; fourColor: boolean }) {
  if (view.trump && view.taker !== null) {
    return (
      <div className="flex h-12 shrink-0 items-center gap-2 rounded-xl bg-rb-paper px-2.5 text-rb-ink shadow-lg" aria-label={`Atout ${SUIT_NAME[view.trump]}, pris par ${occupantName(table.seats[view.taker])}`}>
        <SuitIcon suit={view.trump} size={30} color={suitColor(view.trump, fourColor)} />
        <span className="flex flex-col leading-none">
          <span className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-rb-ink/50">Atout</span>
          <span className="max-w-[4.5rem] truncate text-xs font-bold">{occupantName(table.seats[view.taker])}</span>
        </span>
      </div>
    )
  }
  return (
    <div className="flex h-12 shrink-0 flex-col items-center justify-center rounded-xl bg-black/25 px-3 leading-none" aria-label={`Donne ${view.dealNumber}, enchères en cours`}>
      <span className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-rb-paper/45">Donne</span>
      <span className="font-score text-lg text-rb-paper/85">{view.dealNumber}</span>
    </div>
  )
}

function PlayerSpot({ pos, seat, me, o, view, table, active, bid, bubble }: { pos: Pos; seat: Seat; me: Seat; o: SeatOccupant | null; view: PlayerView; table: TableInfo; active: boolean; bid?: { action: 'PASS' | 'TAKE'; suit?: Suit }; bubble?: Bubble }) {
  const color = isUs(seat, me) ? NOUS : EUX
  const count = view.handCounts[seat]
  const taker = view.taker === seat
  const dealer = view.dealer === seat
  const human = o?.kind === 'human' ? o : null
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!human?.graceUntil) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [human?.graceUntil])
  const grace = human?.graceUntil ? Math.max(0, Math.ceil((human.graceUntil - now) / 1000)) : null
  const place = { top: 'left-1/2 top-2 -translate-x-1/2 flex-col', left: 'left-1.5 top-[38%] -translate-y-1/2 flex-col', right: 'right-1.5 top-[38%] -translate-y-1/2 flex-col' }[pos as 'top' | 'left' | 'right']
  const bubbleDir = pos === 'top' ? 'up' : pos === 'left' ? 'left' : 'right'
  const bidText = bid ? (bid.action === 'PASS' ? 'Passe' : `Je prends ${suitWord(bid.suit!)} !`) : null
  const name = occupantName(o)
  const status = human?.away ? `${PERSONAS.ginette.short} joue pour ${name}` : grace !== null ? `Déconnecté · ${grace} s` : active ? (view.phase === 'PLAYING' ? 'joue…' : 'réfléchit…') : null
  return (
    <div className={`absolute z-10 flex items-center gap-1 ${place}`} aria-label={`${name}, ${isUs(seat, me) ? 'ton partenaire' : 'adversaire'}${active ? ', à son tour' : ''}`}>
      <div className="relative">
        <span className={`block rounded-full p-[3px] ${active ? 'turn-halo' : ''}`} style={{ background: active ? color : `${color}55` }}>
          <Avatar o={o} size={pos === 'top' ? 50 : 46} className={`block rounded-full ${human && (!human.connected || human.away) ? 'opacity-55 grayscale' : ''}`} />
        </span>
        {human?.away && <RobotBadge className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full bg-[#0d3b2e] p-0.5" />}
        {taker && view.trump && (
          <span className="absolute -left-2 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-rb-paper shadow" title="Preneur">
            <SuitIcon suit={view.trump} size={15} color={view.trump === 'H' || view.trump === 'D' ? '#c8102e' : '#1b1b1b'} />
          </span>
        )}
        {dealer && <span className="absolute -right-1.5 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#2b1d14] text-[10px] font-extrabold text-rb-brass2 ring-1 ring-rb-brass/60" title="Donneur">D</span>}
        {(bubble || (bidText && view.phase !== 'PLAYING')) && (
          <div className={`pointer-events-none absolute z-30 ${{ up: 'left-1/2 top-full mt-1.5 -translate-x-1/2', left: 'left-full top-0 ml-2', right: 'right-full top-0 mr-2' }[bubbleDir]}`}>
            <SpeechBubble b={bubble ?? { key: 0, text: bidText!, tone: bid?.action === 'TAKE' ? 'take' : 'bid' }} dir={bubbleDir === 'up' ? 'up' : bubbleDir} />
          </div>
        )}
      </div>
      <span className={`max-w-[5.5rem] truncate rounded-full px-2 py-0.5 text-xs font-bold ${active ? 'bg-rb-paper text-rb-ink' : 'bg-black/30 text-rb-paper/90'}`}>{name}</span>
      {status ? (
        <span className={`max-w-[6.5rem] text-center text-[10px] leading-tight ${grace !== null || human?.away ? 'text-rb-amber' : 'text-rb-paper/60'}`}>{status}</span>
      ) : (
        <MiniBacks n={count} />
      )}
      {table.clocks && <Clock table={table} seat={seat} />}
    </div>
  )
}

function MiniBacks({ n }: { n: number }) {
  if (!n) return <span className="h-3" />
  return (
    <span className="flex h-4 items-center" aria-label={`${n} cartes`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="-ml-[7px] block h-4 w-[11px] rounded-[2px] border border-[#e6c65c]/50 bg-[#6b1424] first:ml-0" />
      ))}
    </span>
  )
}

function Clock({ table, seat }: { table: TableInfo; seat: Seat }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  const c = table.clocks!
  const ms = Math.max(0, c.remaining[seat] - (c.running === seat ? Math.max(0, now - c.since) : 0))
  const s = Math.ceil(ms / 1000)
  return <span className={`font-score text-[11px] ${c.running === seat ? (s < 20 ? 'text-[#ff8a8a]' : 'text-rb-paper') : 'text-rb-paper/45'}`}>{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>
}

function SpeechBubble({ b, dir }: { b: Bubble; dir: 'up' | 'down' | 'left' | 'right' }) {
  const tone = b.tone === 'belote' ? 'bg-rb-brass text-rb-ink font-display text-lg' : b.tone === 'take' ? 'bg-rb-paper text-rb-ink font-extrabold' : b.tone === 'chat' ? 'bg-white text-rb-ink font-bold' : 'bg-black/60 text-rb-paper/90 font-semibold'
  return (
    <span key={b.key} className={`bubble-in bubble bubble-${dir} block whitespace-nowrap rounded-2xl px-3 py-1.5 text-sm shadow-lg ${tone}`}>
      {b.text}
    </span>
  )
}

function MeStrip({ o, seat, view, active }: { o: SeatOccupant | null; seat: Seat; view: PlayerView; active: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className={`relative block rounded-full p-[3px] ${active ? 'turn-halo' : ''}`} style={{ background: active ? NOUS : `${NOUS}55` }}>
        <Avatar o={o} size={34} className="block rounded-full" />
        {view.taker === seat && view.trump && (
          <span className="absolute -right-2 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-rb-paper shadow" title="Tu as pris">
            <SuitIcon suit={view.trump} size={13} color={view.trump === 'H' || view.trump === 'D' ? '#c8102e' : '#1b1b1b'} />
          </span>
        )}
        {view.dealer === seat && <span className="absolute -bottom-1 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#2b1d14] text-[9px] font-extrabold text-rb-brass2 ring-1 ring-rb-brass/60">D</span>}
      </span>
      <span className="truncate text-sm font-bold">{occupantName(o)}</span>
    </div>
  )
}

function StatusLine({ view, table, me, held, nudged, selected }: { view: PlayerView; table: TableInfo; me: Seat; held: boolean; nudged: boolean; selected: boolean }) {
  let text: string
  let mine = false
  if (held) text = ''
  else if (view.phase === 'PLAYING' && view.turn === me) {
    mine = true
    text = selected ? 'Touche encore la carte pour la jouer' : nudged ? 'On t’attend… à toi de jouer !' : 'À toi de jouer'
  } else if (view.turn !== null && view.turn !== undefined && (view.phase === 'PLAYING' || view.phase.startsWith('BIDDING'))) {
    const who = occupantName(table.seats[view.turn])
    text = view.phase === 'PLAYING' ? `${who} joue…` : `${who} réfléchit…`
  } else text = ''
  if (!text) return <span className="h-10" />
  return (
    <p className={`rounded-full px-4 py-2 text-center text-sm font-bold ${mine ? `bg-rb-brass text-rb-ink ${nudged ? 'glow-amber' : 'your-turn'}` : 'text-rb-paper/65'}`}>
      {mine && <span aria-hidden>▾ </span>}
      {text}
    </p>
  )
}

function BidPanel({ view, onPass, onTake, fourColor }: { view: PlayerView; onPass: () => void; onTake: (s: Suit) => void; fourColor: boolean }) {
  const turned = view.turnedCard
  const takeSuits = view.legal.flatMap((a) => (a.type === 'TAKE' ? [a.suit] : []))
  if (view.phase === 'BIDDING_1' && turned) {
    return (
      <div className="slide-up grid w-full max-w-sm grid-cols-[1.4fr_1fr] gap-2">
        <button className="btn-brass min-h-[52px] text-lg" onClick={onTake.bind(null, turned.suit)} aria-label={`Prendre à ${SUIT_NAME[turned.suit]}`}>
          Prendre <SuitIcon suit={turned.suit} size={22} color={suitColor(turned.suit, fourColor)} />
        </button>
        <button className="btn-ghost min-h-[52px] text-lg" onClick={onPass}>
          Passer
        </button>
      </div>
    )
  }
  return (
    <div className="slide-up flex w-full max-w-sm items-stretch gap-2">
      {takeSuits.map((s) => (
        <button key={s} className="flex min-h-[52px] flex-1 flex-col items-center justify-center rounded-lg bg-rb-paper text-rb-ink shadow-lg active:scale-95" onClick={() => onTake(s)} aria-label={`Prendre à ${SUIT_NAME[s]}`}>
          <SuitIcon suit={s} size={24} color={suitColor(s, fourColor)} />
          <span className="text-[11px] font-bold">{SUIT_NAME[s]}</span>
        </button>
      ))}
      <button className="btn-ghost min-h-[52px] flex-1" onClick={onPass}>
        Passer
      </button>
    </div>
  )
}

function ConnectionBanner({ link }: { link: LinkState }) {
  if (link === 'open') return null
  const text = link === 'offline' ? 'Pas de réseau : on reprend dès qu’il revient.' : 'Reconnexion…'
  return (
    <div className="fixed inset-x-0 top-0 z-[60] flex justify-center pt-[max(env(safe-area-inset-top),0.25rem)]" role="status">
      <span className="slide-up mt-1 flex items-center gap-2 rounded-full bg-rb-amber px-4 py-1.5 text-sm font-bold text-rb-ink shadow-xl">
        <span className="pulse-dot h-2 w-2 rounded-full bg-rb-ink" />
        {text}
      </span>
    </div>
  )
}
