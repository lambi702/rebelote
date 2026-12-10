'use client'

/** Avatars : les Habitués du Café (illustrations maison) et pastilles pour les humains. */
import type { BotLevel } from '@rebelote/shared'

const SKIN = '#f2cfa6'

function Ginette() {
  return (
    <>
      <rect width="100" height="100" fill="#7a4a6e" />
      <circle cx="50" cy="30" r="13" fill="#e9e4dc" />
      <path d="M22 100c2-22 13-32 28-32s26 10 28 32Z" fill="#b5838d" />
      <path d="M38 70l12 12 12-12" fill="none" stroke="#fbf5e6" strokeWidth="3" />
      <ellipse cx="50" cy="52" rx="19" ry="21" fill={SKIN} />
      <path d="M30 50c-1-14 8-22 20-22s21 8 20 22c-4-7-11-10-20-10s-16 3-20 10Z" fill="#e9e4dc" />
      <circle cx="42" cy="53" r="6" fill="none" stroke="#5a3d26" strokeWidth="1.6" />
      <circle cx="58" cy="53" r="6" fill="none" stroke="#5a3d26" strokeWidth="1.6" />
      <path d="M48 53h4" stroke="#5a3d26" strokeWidth="1.6" />
      <circle cx="42" cy="53" r="1.6" fill="#1b1b1b" />
      <circle cx="58" cy="53" r="1.6" fill="#1b1b1b" />
      <path d="M44 63q6 4 12 0" fill="none" stroke="#a0453a" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="37" cy="61" r="3" fill="#e8988a" opacity=".5" />
      <circle cx="63" cy="61" r="3" fill="#e8988a" opacity=".5" />
    </>
  )
}

function Dede() {
  return (
    <>
      <rect width="100" height="100" fill="#2e5a7a" />
      <path d="M20 100c2-22 14-32 30-32s28 10 30 32Z" fill="#3d2a1c" />
      <path d="M42 68h16l-8 10Z" fill="#c8102e" />
      <ellipse cx="50" cy="52" rx="19" ry="21" fill={SKIN} />
      <path d="M29 43c0-12 10-18 22-18s20 6 20 14c0 3-2 5-5 5H33c-3 0-4-0.5-4-1Z" fill="#1f2a33" />
      <rect x="48" y="21" width="4" height="6" rx="1.5" fill="#1f2a33" />
      <circle cx="43" cy="52" r="1.8" fill="#1b1b1b" />
      <circle cx="57" cy="52" r="1.8" fill="#1b1b1b" />
      <path d="M38 48l8-1M54 47l8 1" stroke="#5a3d26" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M36 62c4-5 10-5 14-1 4-4 10-4 14 1-5 3-10 3-14 0-4 3-9 3-14 0Z" fill="#5a3d26" />
      <ellipse cx="50" cy="57" rx="3.2" ry="2.6" fill="#e0a98a" />
      <circle cx="36" cy="58" r="3" fill="#e8988a" opacity=".55" />
      <circle cx="64" cy="58" r="3" fill="#e8988a" opacity=".55" />
    </>
  )
}

function Josiane() {
  return (
    <>
      <rect width="100" height="100" fill="#8a5a1e" />
      <path d="M26 66c-8-22 0-44 24-44s32 22 24 44Z" fill="#b0432f" />
      <path d="M22 100c2-22 13-32 28-32s26 10 28 32Z" fill="#0d3b2e" />
      <path d="M40 70q10 8 20 0" fill="none" stroke="#e6c65c" strokeWidth="2.5" />
      <ellipse cx="50" cy="52" rx="18" ry="20" fill={SKIN} />
      <path d="M31 47c2-14 10-20 19-20s18 6 19 20c-6-8-12-11-19-11s-14 3-19 11Z" fill="#b0432f" />
      <circle cx="31" cy="58" r="3" fill="#e6c65c" />
      <circle cx="69" cy="58" r="3" fill="#e6c65c" />
      <path d="M40 50q3-2 6 0M54 50q3-2 6 0" fill="none" stroke="#1b1b1b" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M38 46l7-2M55 44l7 2" stroke="#5a3d26" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M45 62q5 2 10 0" fill="none" stroke="#b5172e" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="38" cy="58" r="3" fill="#e8988a" opacity=".5" />
      <circle cx="62" cy="58" r="3" fill="#e8988a" opacity=".5" />
    </>
  )
}

export function BotAvatar({ level, size = 48, className }: { level: BotLevel; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden>
      <clipPath id={`clip-${level}`}>
        <circle cx="50" cy="50" r="50" />
      </clipPath>
      <g clipPath={`url(#clip-${level})`}>{level === 'ginette' ? <Ginette /> : level === 'dede' ? <Dede /> : <Josiane />}</g>
    </svg>
  )
}

const HUES = ['#c9a227', '#3d8b6e', '#b0432f', '#5b6bbf', '#8a5a9e', '#2e7f9a', '#b8693a', '#6d8b3d']

export function HumanAvatar({ name, size = 48, className }: { name: string; size?: number; className?: string }) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const bg = HUES[h % HUES.length]
  const initial = (name.trim()[0] ?? '?').toUpperCase()
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden>
      <circle cx="50" cy="50" r="50" fill={bg} />
      <circle cx="50" cy="50" r="46" fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="2" />
      <text x="50" y="66" textAnchor="middle" fontFamily="'Abril Fatface', Georgia, serif" fontSize="46" fill="#fbf5e6">
        {initial}
      </text>
    </svg>
  )
}
