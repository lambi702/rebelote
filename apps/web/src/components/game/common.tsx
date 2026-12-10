'use client'

import type { Seat } from '@rebelote/engine'
import { PERSONAS, type SeatOccupant } from '@rebelote/shared'
import { BotAvatar, HumanAvatar } from './avatars'

/** Couleurs d'équipe : « Nous » laiton, « Eux » corail. */
export const NOUS = '#e6c65c'
export const EUX = '#ff8170'

/**
 * Position à l'écran d'un siège vu depuis `me` (toujours en bas). La belote se
 * joue dans le sens inverse des aiguilles d'une montre : le joueur suivant est
 * à droite, le partenaire en face.
 */
export type Pos = 'bottom' | 'right' | 'top' | 'left'
const POS: Pos[] = ['bottom', 'right', 'top', 'left']
export const posOf = (seat: Seat, me: Seat) => POS[(seat - me + 4) % 4]
export const isUs = (seat: Seat, me: Seat) => seat % 2 === me % 2

export function occupantName(o: SeatOccupant | null): string {
  if (!o) return 'Libre'
  return o.kind === 'bot' ? PERSONAS[o.level].short : o.name
}

export function Avatar({ o, size = 48, className }: { o: SeatOccupant | null; size?: number; className?: string }) {
  if (!o) return <span className={`inline-block rounded-full border-2 border-dashed border-white/25 ${className ?? ''}`} style={{ width: size, height: size }} aria-hidden />
  return o.kind === 'bot' ? <BotAvatar level={o.level} size={size} className={className} /> : <HumanAvatar name={o.name} size={size} className={className} />
}

/** Petit robot : « un bot joue à sa place ». */
export function RobotBadge({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="4" y="7" width="16" height="12" rx="3" fill="#f3ead7" />
      <rect x="11" y="3" width="2" height="4" fill="#f3ead7" />
      <circle cx="12" cy="3" r="1.6" fill="#ffb020" />
      <circle cx="9" cy="13" r="1.7" fill="#0d3b2e" />
      <circle cx="15" cy="13" r="1.7" fill="#0d3b2e" />
    </svg>
  )
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" aria-label="Fermer" onClick={onClose} />
      <div className="sheet-in relative w-full max-w-md rounded-t-2xl border border-white/10 bg-[#123f33] p-5 pb-safe shadow-2xl sm:rounded-2xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/20 sm:hidden" />
        {title && <p className="font-display mb-3 text-2xl">{title}</p>}
        {children}
      </div>
    </div>
  )
}
