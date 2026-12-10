'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { NameForm, fetchPlayer, type GamePlayer } from './NameForm'
import { CardFace } from './cards'

/** Accueil : le gros bouton « Jouer avec des amis » (table privée en un tap). */
export function PlayWithFriends() {
  const router = useRouter()
  const [player, setPlayer] = useState<GamePlayer | null | undefined>(undefined)
  const [askName, setAskName] = useState(false)
  const [quick, setQuick] = useState(false)
  const [timed, setTimed] = useState(false)
  const [showOptions, setShowOptions] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    void fetchPlayer().then(setPlayer)
  }, [])

  const create = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await fetch('/api/jeu/tables', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ targetScore: quick ? 501 : 1001, timed }),
      })
      const j = await r.json().catch(() => ({}))
      if (r.status === 401) {
        setBusy(false)
        return setAskName(true)
      }
      if (!r.ok) throw new Error(j.error ?? 'Impossible de créer la table.')
      router.push(`/table/${j.code}`)
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  const onPlay = async () => {
    const p = player === undefined ? await fetchPlayer() : player
    if (p) {
      setPlayer(p)
      void create()
    } else setAskName(true)
  }

  return (
    <section className="relative overflow-hidden rounded-2xl border border-rb-brass/30 bg-gradient-to-b from-[#145240] to-[#0d3b2e] p-5 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)]">
      <div className="pointer-events-none absolute right-3 top-5 flex" aria-hidden>
        <CardFace card={{ rank: 'J', suit: 'H' }} className="h-[88px] w-[63px] -rotate-[10deg] drop-shadow-xl" label={false} />
        <CardFace card={{ rank: 'K', suit: 'S' }} className="-ml-7 mt-1 h-[88px] w-[63px] rotate-[8deg] drop-shadow-xl" label={false} />
      </div>
      <p className="font-display max-w-[12.5rem] text-[2rem] leading-[1.05]">Une belote entre amis, ce soir ?</p>
      <p className="mt-2 max-w-[15rem] text-sm text-rb-paper/70">Crée une table, envoie le lien, et c’est parti. Pas besoin de compte.</p>

      {askName ? (
        <div className="mt-5 rounded-xl bg-black/20 p-4">
          <NameForm
            cta="Créer la table"
            onDone={(p) => {
              setPlayer(p)
              setAskName(false)
              void create()
            }}
          />
        </div>
      ) : (
        <button onClick={onPlay} disabled={busy} className="btn-brass mt-5 w-full py-4 text-xl">
          {busy ? 'On installe la table…' : 'Jouer avec des amis'}
        </button>
      )}
      {err && <p className="mt-2 text-sm font-semibold text-[#ff8a8a]" role="alert">{err}</p>}

      <button className="mt-3 text-sm font-semibold text-rb-paper/60 underline-offset-4 hover:underline" onClick={() => setShowOptions((v) => !v)} aria-expanded={showOptions}>
        {showOptions ? 'Masquer les options' : `Options : ${quick ? '501 points' : '1001 points'}${timed ? ', avec chrono' : ''}`}
      </button>
      {showOptions && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Toggle on={quick} onChange={setQuick} title="Partie rapide" desc="En 501 points au lieu de 1001 (environ 20 minutes)." />
          <Toggle on={timed} onChange={setTimed} title="Avec chrono" desc="3 minutes par joueur + 5 secondes par coup." />
        </div>
      )}
      {player && !askName && (
        <p className="mt-3 text-xs text-rb-paper/45">
          Tu joues sous le nom <strong className="text-rb-paper/70">{player.name}</strong>
          {player.kind === 'guest' && (
            <>
              {' · '}
              <button className="underline underline-offset-2" onClick={() => setAskName(true)}>changer</button>
            </>
          )}
        </p>
      )}
    </section>
  )
}

function Toggle({ on, onChange, title, desc }: { on: boolean; onChange: (v: boolean) => void; title: string; desc: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`flex min-h-[44px] items-start gap-3 rounded-xl border p-3 text-left transition ${on ? 'border-rb-brass bg-rb-brass/15' : 'border-white/10 bg-black/15'}`}
    >
      <span className={`mt-0.5 flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition ${on ? 'bg-rb-brass' : 'bg-white/20'}`}>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition ${on ? 'translate-x-4' : ''}`} />
      </span>
      <span>
        <span className="block font-bold">{title}</span>
        <span className="block text-xs text-rb-paper/60">{desc}</span>
      </span>
    </button>
  )
}
