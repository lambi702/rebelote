'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { SiteHeader } from '@/components/SiteHeader'
import { api, Spinner } from '@/components/ui'

type Item = { slug: string; name: string; venueName: string; startsAt: string | null; phase: string; role: 'OWNER' | 'CO_ORGANIZER' | 'REFEREE'; teamCount: number | null; visibility: string }
const ROLE = { OWNER: 'Propriétaire', CO_ORGANIZER: 'Co-organisateur', REFEREE: 'Arbitre' }
const PHASE: Record<string, string> = { SETUP: 'Inscriptions', SWISS: 'Mêlée en cours', BRACKETS: 'Tableaux', FINISHED: 'Terminé' }
const VIS: Record<string, string> = { PUBLIC: 'public', UNLISTED: 'non listé', PRIVATE: 'privé' }

export default function MyConcours() {
  const router = useRouter()
  const [data, setData] = useState<{ user: { name: string }; concours: Item[] } | null>(null)
  useEffect(() => {
    api<{ user: { name: string }; concours: Item[] }>('/api/me/concours').then((r) => {
      if (r.status === 401) router.replace('/connexion?next=/mes-concours')
      else if (r.ok) setData(r.data)
    })
  }, [router])
  if (!data) return <><SiteHeader /><Spinner /></>
  return (
    <>
      <SiteHeader subtitle={`Bonjour ${data.user.name}`} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pb-16 pt-6">
        <div className="flex items-center gap-3">
          <h1 className="mr-auto font-display text-3xl">Mes concours</h1>
          <Link href="/concours/nouveau" className="btn-brass px-4 py-2">+ Organiser</Link>
        </div>
        {data.concours.length === 0 ? (
          <div className="card-felt p-5 text-sm text-rb-paper/70">Aucun concours pour l’instant. Organise le premier, ou demande à un organisateur de t’ajouter comme arbitre (avec ton pseudo).</div>
        ) : (
          <ul className="space-y-2">
            {data.concours.map((c) => (
              <li key={c.slug} className="card-paper flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="truncate text-xs text-rb-ink/55">
                    {c.startsAt ? new Date(c.startsAt).toLocaleString('fr-BE', { dateStyle: 'medium', timeStyle: 'short' }) : 'Date à préciser'}
                    {c.venueName ? ` · ${c.venueName}` : ''} · {PHASE[c.phase] ?? c.phase} · {c.teamCount ?? 0} doublettes · {VIS[c.visibility]}
                  </p>
                  <p className="text-xs font-bold uppercase tracking-wider text-rb-ink/45">{ROLE[c.role]}</p>
                </div>
                <div className="flex gap-2">
                  <Link href={`/concours/${c.slug}`} className="btn-ink px-3 py-1.5 text-sm">Page</Link>
                  <Link href={`/concours/${c.slug}/staff`} className="btn-brass px-3 py-1.5 text-sm">Comptoir</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  )
}
