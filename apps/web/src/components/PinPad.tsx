'use client'

import { useState } from 'react'
import { NumPad, api } from './ui'
import { useConcours } from './ConcoursContext'

/** Déverrouillage par PIN 5 chiffres, pavé géant, envoi automatique au 5e chiffre. */
export default function PinPad({ slug, title, hint, onUnlocked }: {
  slug?: string; title: string; hint?: string; onUnlocked: (res: { id: string; slug: string }) => void
}) {
  const concours = useConcours()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (value: string) => {
    setBusy(true)
    setError('')
    const res = await api<{ id: string; slug: string }>(concours.api('/team/unlock'), 'POST', { slug, pin: value })
    setBusy(false)
    if (res.ok) return onUnlocked(res.data)
    setPin('')
    setError(res.status === 0 ? 'Pas de réseau — réessaie' : res.data.error ?? 'PIN incorrect')
  }

  const onKey = (k: string) => {
    if (busy) return
    setError('')
    if (k === '⌫') return setPin((p) => p.slice(0, -1))
    if (k === 'C') return setPin('')
    const next = (pin + k).slice(0, 5)
    setPin(next)
    if (next.length === 5) submit(next)
  }

  return (
    <div className="mx-auto w-full max-w-xs space-y-4">
      <div className="text-center">
        <p className="font-display text-2xl">{title}</p>
        {hint && <p className="mt-1 text-sm text-rb-paper/60">{hint}</p>}
      </div>
      <div className="flex justify-center gap-2.5" aria-label="PIN">
        {Array.from({ length: 5 }).map((_, i) => (
          <span key={i} className={`flex h-12 w-10 items-center justify-center rounded-lg font-score text-2xl ${i < pin.length ? 'bg-rb-paper text-rb-ink' : 'border-2 border-white/20'}`}>
            {i < pin.length ? '•' : ''}
          </span>
        ))}
      </div>
      <p className={`h-5 text-center text-sm ${error ? 'text-[#ff8a8a]' : 'text-rb-paper/40'}`}>{busy ? 'Vérification…' : error || 'Le PIN est sur votre fiche'}</p>
      <NumPad onKey={onKey} disabled={busy} />
    </div>
  )
}
