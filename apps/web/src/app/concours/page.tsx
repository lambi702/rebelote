import { listPublicTournaments } from '@/lib/concours'
import { SiteHeader } from '@/components/SiteHeader'
import { ConcoursList } from '@/components/ConcoursList'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Concours de belote à venir — La Rebelote' }

const day = (v: string | undefined, end = false) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined
  const d = new Date(`${v}T${end ? '23:59:59' : '00:00:00'}`)
  return Number.isNaN(d.getTime()) ? undefined : d
}

/** Annuaire : concours PUBLIC à venir, filtre par dates (pas de carte en Phase 0). */
export default async function Directory({ searchParams }: { searchParams: { du?: string; au?: string } }) {
  const items = await listPublicTournaments({ from: day(searchParams.du), to: day(searchParams.au, true) })
  return (
    <>
      <SiteHeader subtitle="Annuaire des concours" />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pb-16 pt-6">
        <h1 className="font-display text-3xl">Concours à venir</h1>
        <form className="card-felt flex flex-wrap items-end gap-3 p-4" method="get">
          <label className="flex-1"><span className="label">Du</span><input type="date" name="du" defaultValue={searchParams.du} className="input" /></label>
          <label className="flex-1"><span className="label">Au</span><input type="date" name="au" defaultValue={searchParams.au} className="input" /></label>
          <button className="btn-brass px-5 py-2.5">Filtrer</button>
        </form>
        <ConcoursList items={items} empty="Aucun concours public sur cette période." />
        <p className="text-xs text-rb-paper/45">Seuls les concours « publics » sont listés. Les concours non listés se partagent par lien.</p>
      </main>
    </>
  )
}
