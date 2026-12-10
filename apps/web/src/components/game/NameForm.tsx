'use client'

import { useEffect, useRef, useState } from 'react'

export const NAME_KEY = 'rb.name'

export type GamePlayer = { id: string; name: string; kind: 'user' | 'guest' }

/** Enregistre le prénom (invité) côté serveur + navigateur. */
export async function saveName(name: string): Promise<GamePlayer> {
  const r = await fetch('/api/jeu/invite', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'Impossible d’enregistrer ton prénom.')
  try {
    localStorage.setItem(NAME_KEY, j.player.name)
  } catch {}
  return j.player
}

export async function fetchPlayer(): Promise<GamePlayer | null> {
  const r = await fetch('/api/jeu/me', { cache: 'no-store' }).catch(() => null)
  if (!r?.ok) return null
  return (await r.json()).player ?? null
}

/** Champ « Ton prénom » + bouton, pré-rempli depuis le navigateur. */
export function NameForm({ cta, onDone, autoFocus = true, dark = false }: { cta: string; onDone: (p: GamePlayer) => void; autoFocus?: boolean; dark?: boolean }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(NAME_KEY)
      if (saved) setName(saved)
    } catch {}
    if (autoFocus) setTimeout(() => input.current?.focus(), 50)
  }, [autoFocus])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setErr('Ton prénom, juste pour qu’on sache qui joue.')
    setBusy(true)
    setErr(null)
    try {
      onDone(await saveName(name))
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <label htmlFor="rb-name" className={dark ? 'label-ink' : 'label'}>
        Ton prénom
      </label>
      <input
        id="rb-name"
        ref={input}
        className={dark ? 'input-ink text-lg' : 'input text-lg'}
        value={name}
        maxLength={16}
        autoComplete="given-name"
        autoCapitalize="words"
        enterKeyHint="go"
        placeholder="Ex. Romain"
        onChange={(e) => setName(e.target.value)}
      />
      {err && <p className={dark ? 'text-sm font-semibold text-rb-red' : 'text-sm font-semibold text-[#ff8a8a]'} role="alert">{err}</p>}
      <button className="btn-brass w-full py-4 text-lg" disabled={busy}>
        {busy ? 'Un instant…' : cta}
      </button>
    </form>
  )
}
