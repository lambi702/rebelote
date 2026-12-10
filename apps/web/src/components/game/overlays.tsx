'use client'

import { useEffect, useMemo, useState } from 'react'
import type { DealResult, PlayerView, Seat, Trick } from '@rebelote/engine'
import { QUICK_CHATS, SUIT_NAME, type QuickChatId, type TableInfo } from '@rebelote/shared'
import { CardFace, SuitIcon, suitColor, suitColorOnFelt } from './cards'
import { Avatar, EUX, NOUS, Sheet, isUs, occupantName, posOf } from './common'

/** Points d'une équipe « relative » : us = équipe de `me`. */
const rel = <T,>(pair: [T, T], me: Seat): [T, T] => (me % 2 === 0 ? [pair[0], pair[1]] : [pair[1], pair[0]])

// ─── Fin de donne ────────────────────────────────────────────────────────────

export function DealRecap({ view, table, me, onContinue, fourColor }: { view: PlayerView; table: TableInfo; me: Seat; onContinue: () => void; fourColor: boolean }) {
  const r = view.lastDeal
  const [now, setNow] = useState(Date.now())
  const [showProof, setShowProof] = useState(false)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  if (!r) return null
  const takerUs = isUs(r.taker, me)
  const [cpUs, cpThem] = rel(r.cardPoints, me)
  const [scUs, scThem] = rel(r.scored, me)
  const [totUs, totThem] = rel(view.score, me)
  const belUs = r.beloteTeam !== null && r.beloteTeam === me % 2
  const belThem = r.beloteTeam !== null && r.beloteTeam !== me % 2
  const takerName = occupantName(table.seats[r.taker])
  const stamp =
    r.outcome === 'CAPOT'
      ? { text: 'Capot !', cls: 'stamp-brass' }
      : r.outcome === 'DEDANS'
        ? { text: 'Dedans !', cls: 'stamp-red' }
        : r.outcome === 'LITIGE'
          ? { text: 'Litige', cls: 'stamp-ink' }
          : { text: 'Contrat rempli', cls: 'stamp-green' }
  const who = r.taker === me ? 'Tu as' : `${takerName} a`
  const verdict =
    r.outcome === 'MADE'
      ? `${who} pris à ${SUIT_NAME[r.trump]} : c’est passé.`
      : r.outcome === 'DEDANS'
        ? `${who} pris à ${SUIT_NAME[r.trump]}… et c’est dedans : 162 points pour ${takerUs ? 'eux' : 'nous'}.`
        : r.outcome === 'CAPOT'
          ? `Tous les plis pour ${takerUs ? 'nous' : 'eux'} : 250 points !`
          : `Égalité 81 à 81 : ${r.reserve} points en réserve pour le gagnant de la prochaine donne.`
  const ready = table.continue?.ready ?? []
  const iAmReady = ready.includes(me)
  const left = table.continue ? Math.max(0, Math.ceil((table.continue.deadline - now) / 1000)) : 0
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1.5px]" role="dialog" aria-label="Fin de la donne">
      <div className="slide-up card-paper w-full max-w-sm p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="label-ink">Donne {view.dealNumber}</p>
            <p className={`stamp announce-in ${stamp.cls}`}>{stamp.text}</p>
          </div>
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rb-ink/5" aria-label={`Atout ${SUIT_NAME[r.trump]}`}>
            <SuitIcon suit={r.trump} size={30} color={suitColor(r.trump, fourColor)} />
          </span>
        </div>
        <p className="mt-2 text-sm text-rb-ink/70">{verdict}</p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.14em] text-rb-ink/50">
              <th className="py-1 text-left font-bold" />
              <th className="py-1 text-right font-extrabold" style={{ color: '#9a7a12' }}>Nous</th>
              <th className="py-1 text-right font-extrabold" style={{ color: '#c0392b' }}>Eux</th>
            </tr>
          </thead>
          <tbody className="tnum">
            <tr className="border-t border-rb-ink/10">
              <td className="py-1.5 font-sans text-rb-ink/70">Points des plis</td>
              <td className="py-1.5 text-right">{cpUs}</td>
              <td className="py-1.5 text-right">{cpThem}</td>
            </tr>
            {r.beloteTeam !== null && (
              <tr className="border-t border-rb-ink/10">
                <td className="py-1.5 font-sans text-rb-ink/70">Belote</td>
                <td className="py-1.5 text-right">{belUs ? '+20' : ''}</td>
                <td className="py-1.5 text-right">{belThem ? '+20' : ''}</td>
              </tr>
            )}
            <tr className="border-t border-rb-ink/10 text-base font-bold">
              <td className="py-1.5 font-sans">Marqué</td>
              <td className="py-1.5 text-right">{scUs}</td>
              <td className="py-1.5 text-right">{scThem}</td>
            </tr>
            <tr className="border-t-2 border-rb-ink/20 text-lg font-bold">
              <td className="py-1.5 font-sans">Total</td>
              <td className="py-1.5 text-right">{totUs}</td>
              <td className="py-1.5 text-right">{totThem}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-1 text-right text-[11px] text-rb-ink/45">Objectif : {view.rules.targetScore}</p>

        <button className="btn-brass mt-3 w-full py-3.5 text-lg" onClick={onContinue} disabled={iAmReady}>
          {iAmReady ? `On attend les autres… ${left} s` : `Continuer${left ? ` (${left} s)` : ''}`}
        </button>
        <div className="mt-2 flex items-center justify-center gap-2" aria-label={`${ready.length} joueurs sur 4 prêts`}>
          {([0, 1, 2, 3] as Seat[]).map((s) => (
            <span key={s} className={`relative rounded-full ring-2 ${ready.includes(s) ? 'ring-[#2f9e5d]' : 'ring-transparent opacity-40'}`} title={occupantName(table.seats[s])}>
              <Avatar o={table.seats[s]} size={26} />
            </span>
          ))}
        </div>
        <button className="mt-2 w-full text-center text-[11px] text-rb-ink/45 underline-offset-2 hover:underline" onClick={() => setShowProof((v) => !v)}>
          Donne vérifiable {table.deal?.seed ? '✓' : ''}
        </button>
        {showProof && table.deal && <Proof commitment={table.deal.commitment} seed={table.deal.seed} />}
      </div>
    </div>
  )
}

/** Mélange vérifiable : on recalcule sha256(graine) dans le navigateur. */
function Proof({ commitment, seed }: { commitment: string; seed: string | null }) {
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => {
    if (!seed || !crypto?.subtle) return
    const bytes = new Uint8Array(seed.match(/../g)!.map((h) => parseInt(h, 16)))
    void crypto.subtle.digest('SHA-256', bytes).then((d) => {
      const hex = Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
      setOk(hex === commitment)
    })
  }, [seed, commitment])
  return (
    <div className="mt-2 space-y-1 rounded-lg bg-rb-ink/5 p-2 text-[10px] leading-snug text-rb-ink/60">
      <p>Avant la donne, le serveur a publié l’empreinte du mélange ; maintenant il révèle la graine. Si elles correspondent, personne n’a triché sur la distribution.</p>
      <p className="font-score break-all">Empreinte : {commitment}</p>
      {seed && <p className="font-score break-all">Graine : {seed}</p>}
      {ok !== null && <p className={`font-bold ${ok ? 'text-[#2f7a4c]' : 'text-rb-red'}`}>{ok ? 'Vérifié dans ton navigateur ✓' : 'Ne correspond pas !'}</p>}
    </div>
  )
}

// ─── Fin de partie ───────────────────────────────────────────────────────────

export function GameOver({ view, table, me, onRematch, rematchAsked, onHome }: { view: PlayerView; table: TableInfo; me: Seat; onRematch: () => void; rematchAsked: boolean; onHome: () => void }) {
  const won = view.winner === me % 2
  const [us, them] = rel(view.score, me)
  const partner = occupantName(table.seats[((me + 2) % 4) as Seat])
  const opp = `${occupantName(table.seats[((me + 1) % 4) as Seat])} et ${occupantName(table.seats[((me + 3) % 4) as Seat])}`
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]" role="dialog" aria-label="Fin de la partie">
      {won && <Confetti />}
      <div className="announce-in card-paper relative w-full max-w-sm p-6 text-center">
        <p className="label-ink">Partie terminée</p>
        <p className={`font-display text-5xl leading-tight ${won ? 'text-[#9a7a12]' : 'text-rb-ink'}`}>{won ? 'Victoire !' : 'Perdu…'}</p>
        <p className="mt-1 text-sm text-rb-ink/65">{won ? `Bravo, toi et ${partner} !` : `${opp} l’emportent. La revanche ?`}</p>
        <div className="tnum mt-4 flex items-center justify-center gap-4 text-5xl font-extrabold">
          <span className="flex flex-col items-center">
            <span className="font-sans text-[11px] font-extrabold uppercase tracking-[0.14em]" style={{ color: '#9a7a12' }}>Nous</span>
            {us}
          </span>
          <span className="text-rb-ink/25">–</span>
          <span className="flex flex-col items-center">
            <span className="font-sans text-[11px] font-extrabold uppercase tracking-[0.14em]" style={{ color: '#c0392b' }}>Eux</span>
            {them}
          </span>
        </div>
        <p className="mt-1 text-xs text-rb-ink/45">en {view.dealNumber} donnes</p>
        <button className={`btn-brass mt-5 w-full py-4 text-lg ${table.rematchCode && !rematchAsked ? 'glow-amber' : ''}`} onClick={onRematch} disabled={rematchAsked && !table.rematchCode}>
          {table.rematchCode ? 'Rejoindre la revanche' : rematchAsked ? 'On installe la revanche…' : 'Revanche !'}
        </button>
        <p className="mt-1 text-[11px] text-rb-ink/45">Mêmes équipes, mêmes places.</p>
        <button className="btn-ink mt-3 w-full" onClick={onHome}>
          Retour à l’accueil
        </button>
      </div>
    </div>
  )
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.8,
        dur: 2.2 + Math.random() * 1.6,
        color: ['#e6c65c', '#c8102e', '#f3ead7', '#3ddc84', '#c9a227'][i % 5],
        rot: Math.random() * 360,
        w: 6 + Math.random() * 6,
      })),
    [],
  )
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {pieces.map((p, i) => (
        <span key={i} className="confetti" style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, background: p.color, width: p.w, height: p.w * 0.45, transform: `rotate(${p.rot}deg)` }} />
      ))}
    </div>
  )
}

// ─── Dernier pli ─────────────────────────────────────────────────────────────

export function LastTrickSheet({ trick, table, me, onClose, fourColor }: { trick: Trick | null; table: TableInfo; me: Seat; onClose: () => void; fourColor: boolean }) {
  return (
    <Sheet open onClose={onClose} title="Dernier pli">
      {!trick ? (
        <p className="text-sm text-rb-paper/60">Pas encore de pli dans cette donne.</p>
      ) : (
        <>
          <div className="relative mx-auto h-56 w-64">
            {trick.cards.map(({ seat, card }) => {
              const p = posOf(seat, me)
              const pos = { bottom: 'left-1/2 bottom-0 -translate-x-1/2', top: 'left-1/2 top-0 -translate-x-1/2', left: 'left-2 top-1/2 -translate-y-1/2', right: 'right-2 top-1/2 -translate-y-1/2' }[p]
              const win = seat === trick.winner
              return (
                <div key={seat} className={`absolute flex flex-col items-center ${pos}`}>
                  <CardFace card={card} fourColor={fourColor} className={`h-[84px] w-[60px] rounded-lg ${win ? 'ring-4 ring-rb-brass' : ''}`} />
                  <span className={`mt-0.5 text-[11px] font-bold ${win ? 'text-rb-brass2' : 'text-rb-paper/70'}`}>{occupantName(table.seats[seat])}</span>
                </div>
              )
            })}
          </div>
          <p className="mt-3 text-center text-sm text-rb-paper/75">
            Remporté par <strong style={{ color: isUs(trick.winner!, me) ? NOUS : EUX }}>{occupantName(table.seats[trick.winner!])}</strong> · {trick.points} points
          </p>
        </>
      )}
      <button className="btn-ghost mt-4 w-full" onClick={onClose}>
        Fermer
      </button>
    </Sheet>
  )
}

// ─── Feuille de marque ───────────────────────────────────────────────────────

export function ScoreSheet({ history, table, me, view, onClose }: { history: DealResult[]; table: TableInfo; me: Seat; view: PlayerView; onClose: () => void }) {
  let cu = 0
  let ct = 0
  const [us, them] = rel(view.score, me)
  return (
    <Sheet open onClose={onClose} title="Feuille de marque">
      <div className="max-h-[50vh] overflow-y-auto rounded-xl bg-black/20">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-[#123f33] text-[11px] uppercase tracking-[0.12em] text-rb-paper/50">
            <tr>
              <th className="px-3 py-2 text-left">Donne</th>
              <th className="px-3 py-2 text-right" style={{ color: NOUS }}>Nous</th>
              <th className="px-3 py-2 text-right" style={{ color: EUX }}>Eux</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {history.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-center font-sans text-rb-paper/50">Aucune donne terminée pour l’instant.</td>
              </tr>
            )}
            {history.map((h, i) => {
              const [a, b] = rel(h.scored, me)
              cu += a
              ct += b
              const tag = h.outcome === 'DEDANS' ? 'dedans' : h.outcome === 'CAPOT' ? 'capot' : h.outcome === 'LITIGE' ? 'litige' : ''
              return (
                <tr key={i} className="border-t border-white/5">
                  <td className="px-3 py-1.5 font-sans text-rb-paper/70">
                    {i + 1} <SuitIcon suit={h.trump} size={12} color={suitColorOnFelt(h.trump)} className="inline align-[-1px]" /> <span className="text-[11px] text-rb-paper/45">{tag}</span>
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {a} <span className="text-[11px] text-rb-paper/40">{cu}</span>
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    {b} <span className="text-[11px] text-rb-paper/40">{ct}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="tnum mt-3 text-center text-lg font-extrabold">
        <span style={{ color: NOUS }}>{us}</span> <span className="text-rb-paper/40">–</span> <span style={{ color: EUX }}>{them}</span>
        <span className="ml-2 font-sans text-xs text-rb-paper/50">sur {table.targetScore}</span>
      </p>
      <button className="btn-ghost mt-4 w-full" onClick={onClose}>
        Fermer
      </button>
    </Sheet>
  )
}

// ─── Messages rapides ────────────────────────────────────────────────────────

export function QuickChatSheet({ onPick, onClose }: { onPick: (id: QuickChatId) => void; onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title="Un petit mot">
      <p className="-mt-2 mb-3 text-xs text-rb-paper/50">Pas de chat libre pendant la partie : en belote, on ne parle pas de son jeu !</p>
      <div className="grid grid-cols-2 gap-2">
        {QUICK_CHATS.filter((q) => q.id.length && !/\p{Extended_Pictographic}/u.test(q.text)).map((q) => (
          <button key={q.id} className="btn-ghost min-h-[48px]" onClick={() => onPick(q.id)}>
            {q.text}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-6 gap-2">
        {QUICK_CHATS.filter((q) => /\p{Extended_Pictographic}/u.test(q.text)).map((q) => (
          <button key={q.id} className="btn-ghost min-h-[48px] px-0 text-2xl" onClick={() => onPick(q.id)} aria-label={q.text}>
            {q.text}
          </button>
        ))}
      </div>
    </Sheet>
  )
}

// ─── Menu ────────────────────────────────────────────────────────────────────

export function MenuSheet({
  prefs,
  setPrefs,
  onScores,
  onQuit,
  onClose,
  code,
}: {
  prefs: { sound: boolean; fourColor: boolean }
  setPrefs: (p: Partial<{ sound: boolean; fourColor: boolean }>) => void
  onScores: () => void
  onQuit: () => void
  onClose: () => void
  code: string
}) {
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [rules, setRules] = useState(false)
  return (
    <Sheet open onClose={onClose} title="Menu">
      <div className="space-y-2">
        <Row label="Sons" on={prefs.sound} onToggle={() => setPrefs({ sound: !prefs.sound })} />
        <Row label="Cartes 4 couleurs" hint="♠ noir, ♥ rouge, ♦ bleu, ♣ vert" on={prefs.fourColor} onToggle={() => setPrefs({ fourColor: !prefs.fourColor })} />
        <button className="btn-ghost w-full justify-start" onClick={onScores}>
          Feuille de marque
        </button>
        <button className="btn-ghost w-full justify-start" onClick={() => setRules((v) => !v)} aria-expanded={rules}>
          Règles express
        </button>
        {rules && (
          <div className="space-y-1.5 rounded-xl bg-black/20 p-3 text-sm leading-snug text-rb-paper/80">
            <p>On doit fournir la couleur demandée. Sinon, on coupe (on joue atout), sauf si son partenaire est maître du pli. À l’atout, on doit monter si on peut.</p>
            <p>Atout : Valet 20, 9 14, As 11, 10 10, Roi 4, Dame 3. Hors atout : As 11, 10 10, Roi 4, Dame 3, Valet 2. Dernier pli : +10.</p>
            <p>Le preneur doit faire plus de la moitié des points, sinon il est « dedans » et l’adversaire marque 162. Roi + Dame d’atout : belote, rebelote, +20.</p>
          </div>
        )}
        <p className="pt-1 text-center text-xs text-rb-paper/40">Table {code.toUpperCase()}</p>
        {confirmQuit ? (
          <div className="rounded-xl border border-rb-red/40 bg-rb-red/10 p-3">
            <p className="text-sm">Si tu quittes, Mémé Ginette jouera à ta place jusqu’à ton retour (lien de la table).</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className="btn-ghost" onClick={() => setConfirmQuit(false)}>
                Rester
              </button>
              <button className="btn-red" onClick={onQuit}>
                Quitter
              </button>
            </div>
          </div>
        ) : (
          <button className="btn-ghost w-full justify-start text-[#ff9a9a]" onClick={() => setConfirmQuit(true)}>
            Quitter la table
          </button>
        )}
      </div>
    </Sheet>
  )
}

function Row({ label, hint, on, onToggle }: { label: string; hint?: string; on: boolean; onToggle: () => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={onToggle} className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-left">
      <span>
        <span className="block font-bold">{label}</span>
        {hint && <span className="block text-xs text-rb-paper/50">{hint}</span>}
      </span>
      <span className={`flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition ${on ? 'bg-rb-brass' : 'bg-white/20'}`}>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition ${on ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  )
}

