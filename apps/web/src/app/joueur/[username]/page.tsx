import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { publicSummary } from '@/lib/concours'
import { SiteHeader } from '@/components/SiteHeader'
import { ConcoursList } from '@/components/ConcoursList'

export const dynamic = 'force-dynamic'

/** Profil public minimal (Phase 0) : pseudo, nom, région, ancienneté, concours publics organisés. */
export default async function PlayerPage({ params }: { params: { username: string } }) {
  const u = await prisma.user.findUnique({
    where: { username: decodeURIComponent(params.username).toLowerCase() },
    include: {
      roles: {
        where: { role: { in: ['OWNER', 'CO_ORGANIZER'] }, tournament: { visibility: 'PUBLIC' } },
        include: { tournament: { include: { _count: { select: { teams: true } } } } },
        orderBy: { tournament: { startsAt: 'desc' } },
        take: 20,
      },
    },
  })
  if (!u || u.deletedAt) notFound()
  const since = u.createdAt.toLocaleDateString('fr-BE', { month: 'long', year: 'numeric' })
  return (
    <>
      <SiteHeader subtitle="Profil joueur" />
      <main className="mx-auto max-w-3xl space-y-6 px-4 pb-16 pt-6">
        <section className="card-paper flex items-center gap-4 p-5">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-rb-felt font-display text-3xl text-rb-paper">{u.name.slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0">
            <p className="truncate font-display text-3xl leading-tight">{u.name}</p>
            <p className="text-sm text-rb-ink/60">@{u.displayUsername ?? u.username}{u.region ? ` · ${u.region}` : ''} · membre depuis {since}</p>
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="font-display text-2xl">Concours organisés</h2>
          <ConcoursList items={u.roles.map((r) => publicSummary(r.tournament))} empty="Aucun concours public pour l’instant." />
        </section>
        <p className="text-xs text-rb-paper/40">Cote, palmarès et parties en ligne arriveront avec les prochaines phases.</p>
      </main>
    </>
  )
}
