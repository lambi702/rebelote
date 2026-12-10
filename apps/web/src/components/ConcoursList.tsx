import Link from 'next/link'
import type { ConcoursSummary } from '@/lib/concours'

const PHASE: Record<string, string> = { SETUP: 'Inscriptions', SWISS: 'En cours', BRACKETS: 'Tableaux', FINISHED: 'Terminé' }

export function fmtDay(iso: string | null) {
  if (!iso) return 'Date à préciser'
  return new Date(iso).toLocaleString('fr-BE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' })
}

export function ConcoursList({ items, empty, extra }: { items: Array<ConcoursSummary & { role?: string }>; empty: string; extra?: (c: ConcoursSummary & { role?: string }) => React.ReactNode }) {
  if (items.length === 0) return <p className="text-sm text-rb-paper/55">{empty}</p>
  return (
    <ul className="space-y-2">
      {items.map((c) => (
        <li key={c.slug}>
          <Link href={`/concours/${c.slug}`} className="card-paper flex items-center gap-3 px-4 py-3 hover:ring-2 hover:ring-rb-brass">
            <div className="w-16 shrink-0 text-center font-score text-xs leading-tight text-rb-ink/60">{fmtDay(c.startsAt)}</div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{c.name}</p>
              <p className="truncate text-xs text-rb-ink/55">{[c.venueName, c.venueAddress].filter(Boolean).join(' · ') || 'Lieu à préciser'}</p>
            </div>
            <div className="shrink-0 text-right text-xs text-rb-ink/55">
              <p>{PHASE[c.phase] ?? c.phase}</p>
              <p>{c.teamCount ?? 0}{c.maxTeams ? `/${c.maxTeams}` : ''} dbl.</p>
              {extra?.(c)}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
