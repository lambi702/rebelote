'use client'

/**
 * Petits effets : sons synthétisés (WebAudio, aucun fichier), vibration,
 * écran allumé (Wake Lock), préférences locales (son, 4 couleurs).
 */
import { useCallback, useEffect, useState } from 'react'

type Prefs = { sound: boolean; fourColor: boolean }
const KEY = 'rb.game.prefs'
const DEFAULT: Prefs = { sound: true, fourColor: false }

export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) setPrefs({ ...DEFAULT, ...JSON.parse(raw) })
    } catch {}
  }, [])
  const update = useCallback((p: Partial<Prefs>) => {
    setPrefs((cur) => {
      const next = { ...cur, ...p }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {}
      soundOn = next.sound
      return next
    })
  }, [])
  useEffect(() => {
    soundOn = prefs.sound
  }, [prefs.sound])
  return [prefs, update] as const
}

let soundOn = true
let ctx: AudioContext | null = null
function audio(): AudioContext | null {
  if (!soundOn || typeof window === 'undefined') return null
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

/** Bruit filtré très court : une carte posée sur le feutre. */
function thump(gain = 0.18, freq = 1800, dur = 0.07) {
  const a = audio()
  if (!a) return
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2
  const src = a.createBufferSource()
  src.buffer = buf
  const f = a.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = freq
  f.Q.value = 0.8
  const g = a.createGain()
  g.gain.value = gain
  src.connect(f).connect(g).connect(a.destination)
  src.start()
}

function tone(freq: number, start = 0, dur = 0.18, gain = 0.06, type: OscillatorType = 'sine') {
  const a = audio()
  if (!a) return
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.value = freq
  const t = a.currentTime + start
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(a.destination)
  o.start(t)
  o.stop(t + dur + 0.02)
}

export const sfx = {
  card: () => thump(0.22, 1600, 0.06),
  trick: () => {
    thump(0.12, 900, 0.12)
    setTimeout(() => thump(0.08, 700, 0.1), 60)
  },
  myTurn: () => {
    tone(880, 0, 0.16, 0.045)
    tone(1320, 0.09, 0.22, 0.035)
  },
  belote: () => {
    tone(660, 0, 0.2, 0.05, 'triangle')
    tone(990, 0.1, 0.3, 0.05, 'triangle')
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, 0.05, 'triangle')),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.16, 0.4, 0.04, 'sine')),
  tap: () => thump(0.08, 2400, 0.03),
}

export function vibrate(pattern: number | number[] = 30) {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern)
  } catch {}
}

/** Garde l'écran allumé tant que `active` (re-demandé au retour au premier plan). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let cancelled = false
    const request = async () => {
      try {
        if (document.visibilityState !== 'visible') return
        lock = await navigator.wakeLock.request('screen')
        if (cancelled) void lock.release()
      } catch {}
    }
    void request()
    const onVis = () => void request()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
      void lock?.release().catch(() => {})
    }
  }, [active])
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReduced(m.matches)
    const on = () => setReduced(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return reduced
}
