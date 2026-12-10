'use client'

/**
 * Jeu de cartes maison « bistrot » en SVG (handover v2 §16). Figures originales
 * simples (pas de reproduction d'un jeu commercial), indices très lisibles,
 * symboles dessinés en chemins (jamais de glyphes : iOS les transforme parfois
 * en emoji). Option 4 couleurs : ♠ noir, ♥ rouge, ♦ bleu, ♣ vert.
 */
import { memo } from 'react'
import type { Card, Suit } from '@rebelote/engine'
import { RANK_LABEL, cardName } from '@rebelote/shared'

export const SUIT_PATH: Record<Suit, string> = {
  H: 'M50 90C22 68 5 52 5 31 5 16 16 6 29 6c9 0 17 5 21 13 4-8 12-13 21-13 13 0 24 10 24 25 0 21-17 37-45 59Z',
  D: 'M50 3Q68 27 89 50 68 73 50 97 32 73 11 50 32 27 50 3Z',
  S: 'M50 4c11 17 46 35 46 58 0 14-10 22-22 22-9 0-16-4-20-11 1 10 5 17 13 23H33c8-6 12-13 13-23-4 7-11 11-20 11C14 84 4 76 4 62 4 39 39 21 50 4Z',
  C: 'M50 8a20 20 0 0 1 17 30 20 20 0 1 1-12 36c1 9 5 16 12 22H33c7-6 11-13 12-22a20 20 0 1 1-12-36A20 20 0 0 1 50 8Z',
}

export function suitColor(s: Suit, fourColor = false): string {
  if (fourColor) return { S: '#1b1b1b', H: '#c8102e', D: '#1f5fbf', C: '#16823a' }[s]
  return s === 'H' || s === 'D' ? '#c8102e' : '#1b1b1b'
}
/** Couleur des symboles posés sur le tapis (fond sombre). */
export function suitColorOnFelt(s: Suit, fourColor = false): string {
  if (fourColor) return { S: '#f3ead7', H: '#ff5a6e', D: '#6fa8ff', C: '#5fd68a' }[s]
  return s === 'H' || s === 'D' ? '#ff5a6e' : '#f3ead7'
}

export function SuitIcon({ suit, size = 18, color, className, title }: { suit: Suit; size?: number | string; color?: string; className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      <path d={SUIT_PATH[suit]} fill={color ?? 'currentColor'} />
    </svg>
  )
}

/** Un symbole à (x, y) centré, taille `s`, dans le repère 100 × 140 de la carte. */
function Pip({ suit, x, y, s, color, flip }: { suit: Suit; x: number; y: number; s: number; color: string; flip?: boolean }) {
  return (
    <g transform={`translate(${x - s / 2} ${y - s / 2}) scale(${s / 100})${flip ? ' rotate(180 50 50)' : ''}`}>
      <path d={SUIT_PATH[suit]} fill={color} />
    </g>
  )
}

const L = 38, R = 62, C = 50
const PIPS: Record<string, [number, number][]> = {
  '7': [[L, 34], [R, 34], [C, 53], [L, 72], [R, 72], [L, 110], [R, 110]],
  '8': [[L, 34], [R, 34], [C, 53], [L, 72], [R, 72], [C, 91], [L, 110], [R, 110]],
  '9': [[L, 34], [R, 34], [L, 59], [R, 59], [C, 72], [L, 85], [R, 85], [L, 110], [R, 110]],
  '10': [[L, 34], [R, 34], [C, 47], [L, 59], [R, 59], [L, 85], [R, 85], [C, 97], [L, 110], [R, 110]],
}

const SKIN = '#f2cfa6'
const LINE = '#5a3d26'

/** Figures maison : buste simple, un accessoire par rang (couronne, chignon, béret). */
function Figure({ rank, suit, color }: { rank: 'J' | 'Q' | 'K'; suit: Suit; color: string }) {
  const cx = 62
  return (
    <g>
      <rect x="31" y="9" width="62" height="122" rx="6" fill="#f7eed9" stroke={color} strokeWidth="1.6" />
      <rect x="34.5" y="12.5" width="55" height="115" rx="4" fill="none" stroke={color} strokeOpacity=".35" strokeWidth="0.8" />
      {/* Fond : petits motifs de la couleur */}
      <Pip suit={suit} x={41} y={22} s={9} color={color} />
      <Pip suit={suit} x={83} y={118} s={9} color={color} flip />
      {/* Corps */}
      <path d={`M36 128c2-20 12-30 26-32 14 2 24 12 26 32Z`} fill={color} />
      <path d={`M${cx - 9} 96l9 13 9-13Z`} fill="#fbf5e6" />
      {rank === 'J' && <path d={`M${cx - 10} 97l10 9 10-9-4 13h-12Z`} fill="#c9a227" />}
      <Pip suit={suit} x={cx} y={118} s={12} color="#fbf5e6" />
      {/* Cou + tête */}
      <rect x={cx - 5} y="80" width="10" height="16" rx="3" fill={SKIN} />
      {rank === 'Q' && <path d={`M${cx - 19} 70c-3-18 6-30 19-30s22 12 19 30c-2 10-4 16-8 20H${cx - 11}c-4-4-6-10-8-20Z`} fill="#4a2c1a" />}
      <ellipse cx={cx} cy="66" rx="14" ry="16" fill={SKIN} stroke={LINE} strokeWidth=".8" />
      <circle cx={cx - 5.5} cy="64" r="1.6" fill="#1b1b1b" />
      <circle cx={cx + 5.5} cy="64" r="1.6" fill="#1b1b1b" />
      <circle cx={cx - 8} cy="71" r="2.6" fill="#e8988a" opacity=".55" />
      <circle cx={cx + 8} cy="71" r="2.6" fill="#e8988a" opacity=".55" />
      {rank === 'K' && (
        <>
          <path d={`M${cx - 15} 54l-2-16 8 7 9-11 9 11 8-7-2 16Z`} fill="#c9a227" stroke="#8a6d14" strokeWidth=".8" />
          <circle cx={cx} cy="40" r="2" fill="#c8102e" />
          <path d={`M${cx - 13} 72c3 14 8 19 13 19s10-5 13-19c-4 4-8 5-13 5s-9-1-13-5Z`} fill="#8b8178" />
          <path d={`M${cx - 10} 72c3-3 7-3 10 0 3-3 7-3 10 0-3 2-7 2-10 0-3 2-7 2-10 0Z`} fill="#6e655d" />
        </>
      )}
      {rank === 'Q' && (
        <>
          <circle cx={cx} cy="45" r="7" fill="#4a2c1a" />
          <path d={`M${cx - 14} 58c4-8 10-11 14-11s10 3 14 11c-6-4-10-5-14-5s-8 1-14 5Z`} fill="#4a2c1a" />
          <circle cx={cx - 14} cy="72" r="2" fill="#c9a227" />
          <circle cx={cx + 14} cy="72" r="2" fill="#c9a227" />
          <path d={`M${cx - 3.5} 74.5q3.5 2.5 7 0q-3.5 3.5-7 0Z`} fill="#c8102e" />
        </>
      )}
      {rank === 'J' && (
        <>
          <path d={`M${cx - 17} 56c0-9 8-14 18-14s17 4 17 10c0 3-3 5-6 5H${cx - 14}c-2 0-3-0.5-3-1Z`} fill="#2b2b33" />
          <rect x={cx - 1} y="38" width="3" height="5" rx="1" fill="#2b2b33" />
          <path d={`M${cx - 7} 73c2-2 5-2 7 0 2-2 5-2 7 0-2 1.5-5 1.5-7 0-2 1.5-5 1.5-7 0Z`} fill="#4a2c1a" />
        </>
      )}
    </g>
  )
}

type CardFaceProps = {
  card: Card
  fourColor?: boolean
  className?: string
  /** Pour les lecteurs d'écran ; false si un parent porte déjà le label. */
  label?: boolean
}

export const CardFace = memo(function CardFace({ card, fourColor = false, className, label = true }: CardFaceProps) {
  const color = suitColor(card.suit, fourColor)
  const r = RANK_LABEL[card.rank]
  const isFig = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K'
  const ten = r === '10'
  return (
    <svg viewBox="0 0 100 140" className={className} role={label ? 'img' : undefined} aria-label={label ? cardName(card) : undefined} aria-hidden={label ? undefined : true}>
      <rect x="0.75" y="0.75" width="98.5" height="138.5" rx="9" fill="#fbf5e6" stroke="#cdbf9f" strokeWidth="1.5" />
      {/* Indice : gros et gras, lisible dans la bande visible de l'éventail. */}
      <text
        x={ten ? 3 : 15.5}
        y="31"
        textAnchor={ten ? 'start' : 'middle'}
        fontFamily="'DM Sans', system-ui, sans-serif"
        fontWeight={800}
        fontSize={ten ? 27 : 31}
        letterSpacing={ten ? -2.5 : 0}
        fill={color}
      >
        {r}
      </text>
      <Pip suit={card.suit} x={15.5} y={47} s={21} color={color} />
      {isFig ? (
        <Figure rank={card.rank as 'J' | 'Q' | 'K'} suit={card.suit} color={color} />
      ) : card.rank === 'A' ? (
        <>
          <circle cx="58" cy="72" r="27" fill="none" stroke={color} strokeOpacity=".25" strokeWidth="1.2" />
          <Pip suit={card.suit} x={58} y={72} s={40} color={color} />
        </>
      ) : (
        PIPS[card.rank].map(([x, y], i) => <Pip key={i} suit={card.suit} x={x + 8} y={y} s={17} color={color} flip={y > 75} />)
      )}
      {!isFig && (
        <g transform="rotate(180 50 70)">
          <text x={ten ? 4 : 12} y="20" textAnchor={ten ? 'start' : 'middle'} fontFamily="'DM Sans', system-ui, sans-serif" fontWeight={800} fontSize={ten ? 16 : 18} letterSpacing={ten ? -1.5 : 0} fill={color}>
            {r}
          </text>
        </g>
      )}
    </svg>
  )
})

/** Dos de carte : feutrine bordeaux, croisillons laiton, monogramme R. */
export const CardBack = memo(function CardBack({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 140" className={className} aria-hidden>
      <defs>
        <pattern id="rb-lattice" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 5h10M5 0v10" stroke="#c9a227" strokeOpacity=".28" strokeWidth="1.2" />
        </pattern>
      </defs>
      <rect x="0.75" y="0.75" width="98.5" height="138.5" rx="9" fill="#fbf5e6" stroke="#cdbf9f" strokeWidth="1.5" />
      <rect x="6" y="6" width="88" height="128" rx="6" fill="#6b1424" />
      <rect x="6" y="6" width="88" height="128" rx="6" fill="url(#rb-lattice)" />
      <rect x="10" y="10" width="80" height="120" rx="4" fill="none" stroke="#e6c65c" strokeOpacity=".7" strokeWidth="1" />
      <circle cx="50" cy="70" r="17" fill="#6b1424" stroke="#e6c65c" strokeWidth="1.5" />
      <text x="50" y="79" textAnchor="middle" fontFamily="'Abril Fatface', Georgia, serif" fontSize="26" fill="#e6c65c">R</text>
    </svg>
  )
})
