import Link from 'next/link'
import { listPublicTournaments } from '@/lib/concours'
import { SiteHeader } from '@/components/SiteHeader'
import { ConcoursList } from '@/components/ConcoursList'
import { PlayWithFriends } from '@/components/game/PlayWithFriends'

export const dynamic = 'force-dynamic'

/** Accueil : jouer en ligne avec des amis (phase 1), puis organiser ou trouver un concours. */
export default async function Home() {
  const upcoming = await listPublicTournaments({ limit: 6 })
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl space-y-6 px-4 pb-16 pt-6">
        <PlayWithFriends />
        <section className="card-paper space-y-3 p-5">
          <p className="font-display text-3xl leading-tight">Votre concours de belote, tenu au comptoir.</p>
          <p className="text-sm text-rb-ink/65">Inscriptions, tirage sans revanche, scores encodés par les doublettes elles-mêmes, écran géant, tableaux et cagnotte. Gratuit pour les organisateurs.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Link href="/concours/nouveau" className="btn-brass flex">Organiser un concours</Link>
            <Link href="/concours" className="btn-ink flex">Trouver un concours</Link>
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="font-display text-2xl">Prochains concours</h2>
          <ConcoursList items={upcoming} empty="Aucun concours public annoncé pour l’instant." />
        </section>
      </main>
    </>
  )
}
