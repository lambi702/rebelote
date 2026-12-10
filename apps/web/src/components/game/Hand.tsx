'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cardId, type Card } from '@rebelote/engine'
import { cardName } from '@rebelote/shared'
import { CardFace } from './cards'

type Props = {
  cards: Card[]
  /** Cartes jouables (null = pas mon tour de jouer : rien n'est grisé). */
  playable: Set<string> | null
  selected: string | null
  disabled: boolean
  fourColor: boolean
  dealKey: string
  onTap: (c: Card) => void
  onSwipePlay: (c: Card) => void
}

/**
 * Main en éventail. Jouer : 1er tap = la carte se lève (sélection), 2e tap =
 * elle part ; ou glisser la carte vers le haut. Aucune carte ne part sur un seul
 * tap : pas d'erreur de doigt.
 */
export function Hand({ cards, playable, selected, disabled, fourColor, dealKey, onTap, onSwipePlay }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360)
  const [cw, setCw] = useState(74)
  const drag = useRef<{ id: string; y0: number; x0: number; moved: boolean } | null>(null)
  const [dragY, setDragY] = useState<{ id: string; dy: number } | null>(null)
  const seen = useRef<Set<string>>(new Set())
  const [fresh, setFresh] = useState<Set<string>>(new Set())

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      setW(el.clientWidth)
      const v = getComputedStyle(el).getPropertyValue('--cw')
      const probe = document.createElement('div')
      probe.style.width = v || '74px'
      el.appendChild(probe)
      setCw(probe.getBoundingClientRect().width || 74)
      el.removeChild(probe)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Cartes nouvellement reçues (distribution, complément après la prise) : animation d'arrivée.
  useEffect(() => {
    const ids = cards.map(cardId)
    const added = ids.filter((id) => !seen.current.has(id))
    seen.current = new Set(ids)
    if (added.length) {
      setFresh(new Set(added))
      const t = setTimeout(() => setFresh(new Set()), 900)
      return () => clearTimeout(t)
    }
  }, [cards, dealKey])

  const n = cards.length
  // Les cartes des bords sont inclinées : on garde une marge pour que leurs coins restent à l'écran.
  const spacing = n > 1 ? Math.min(cw * 0.64, (w - cw * 1.5 - 4) / (n - 1)) : 0
  const total = cw + spacing * (n - 1)
  const left0 = (w - total) / 2
  const ch = cw * 1.4

  return (
    <div ref={box} className="hand-box relative w-full select-none overflow-x-clip" style={{ height: ch + 34 }} role="group" aria-label="Ta main">
      {cards.map((c, i) => {
        const id = cardId(c)
        const mid = (n - 1) / 2
        const off = i - mid
        const isPlayable = playable ? playable.has(id) : true
        const dim = playable !== null && !isPlayable
        const isSel = selected === id
        const lift = isSel ? 30 : playable && isPlayable ? 12 : 0
        const dy = dragY?.id === id ? Math.min(0, dragY.dy) : 0
        const rot = off * (n > 6 ? 2.4 : 3.5)
        const arc = off * off * 1.2
        const freshIdx = fresh.has(id) ? [...fresh].indexOf(id) : -1
        return (
          <button
            key={id}
            type="button"
            aria-label={`${cardName(c)}${dim ? ', pas jouable' : isSel ? ', sélectionnée : touche encore pour la jouer' : ''}`}
            aria-pressed={isSel}
            aria-disabled={disabled || dim}
            className={`hand-card absolute bottom-3 origin-bottom touch-none ${freshIdx >= 0 ? 'deal-in' : ''}`}
            style={{
              left: left0 + i * spacing,
              width: cw,
              height: ch,
              zIndex: i + 1,
              transform: `translateY(${arc - lift + dy}px) rotate(${rot}deg)`,
              animationDelay: freshIdx >= 0 ? `${freshIdx * 70}ms` : undefined,
            }}
            onPointerDown={(e) => {
              if (disabled) return
              drag.current = { id, y0: e.clientY, x0: e.clientX, moved: false }
              ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d || d.id !== id) return
              const dyy = e.clientY - d.y0
              if (Math.abs(dyy) > 8 || Math.abs(e.clientX - d.x0) > 8) d.moved = true
              if (isPlayable && playable) setDragY({ id, dy: dyy })
            }}
            onPointerUp={(e) => {
              const d = drag.current
              drag.current = null
              setDragY(null)
              if (!d || d.id !== id || disabled) return
              const dyy = e.clientY - d.y0
              if (dyy < -50 && playable && isPlayable) return onSwipePlay(c)
              if (!d.moved) onTap(c)
            }}
            onPointerCancel={() => {
              drag.current = null
              setDragY(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onTap(c)
              }
            }}
          >
            <span className={`block h-full w-full rounded-[9%] transition-[filter,box-shadow] duration-200 ${isSel ? 'card-selected' : ''} ${dim ? 'card-dim' : 'card-shadow'}`}>
              <CardFace card={c} fourColor={fourColor} className="h-full w-full" label={false} />
            </span>
          </button>
        )
      })}
    </div>
  )
}
