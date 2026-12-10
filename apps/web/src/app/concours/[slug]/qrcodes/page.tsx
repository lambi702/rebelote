'use client'

import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { RED_SUITS } from '@/lib/live-types'
import { api, Spinner } from '@/components/ui'
import { CLink, useConcours } from '@/components/ConcoursContext'

type StaffTeam = { id: string; slug: string; pin: string; name: string; suit: string; color: string; seedOrder: number; status: string }
type Overview = { config: { tableLabels: string[] }; counts: { active: number } }

/**
 * Fiches à imprimer (staff uniquement — les PIN sont dessus) :
 * - une carte par doublette : QR vers sa page + PIN, à remettre à l'inscription ;
 * - un chevalet par table : QR vers /t/{n}, pour retrouver sa partie.
 */
export default function QrCodesPage() {
  const concours = useConcours()
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [teams, setTeams] = useState<StaffTeam[]>([])
  const [ov, setOv] = useState<Overview | null>(null)
  const [origin, setOrigin] = useState('')
  const [tab, setTab] = useState<'teams' | 'tables'>('teams')
  const [withPin, setWithPin] = useState(true)
  const [tables, setTables] = useState(0)

  useEffect(() => {
    setOrigin(window.location.origin)
    Promise.all([api<StaffTeam[]>(concours.api('/teams')), api<Overview>(concours.api('/staff/overview'))]).then(([t, o]) => {
      setAllowed(t.ok)
      if (t.ok) setTeams(t.data)
      if (o.ok) { setOv(o.data); setTables(Math.max(1, Math.ceil(o.data.counts.active / 2))) }
    })
  }, [concours.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  if (allowed === null) return <Spinner />
  if (!allowed) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="font-display text-3xl">Réservé au staff</p>
      <CLink href="/staff" className="btn-brass">Se connecter</CLink>
    </div>
  )
  const host = origin.replace(/^https?:\/\//, '')
  const label = (n: number) => ov?.config.tableLabels[n - 1]?.trim() || String(n)

  return (
    <div className="mx-auto min-h-screen max-w-5xl px-4 py-6 print:max-w-none print:p-0">
      <div className="no-print mb-5 flex flex-wrap items-center gap-2">
        <CLink href="/staff/doublettes" className="text-sm text-rb-paper/60 underline">← Staff</CLink>
        <h1 className="mr-auto font-display text-3xl">À imprimer</h1>
        <button onClick={() => setTab('teams')} className={`chip ${tab === 'teams' ? 'chip-on' : ''}`}>Cartes doublettes</button>
        <button onClick={() => setTab('tables')} className={`chip ${tab === 'tables' ? 'chip-on' : ''}`}>Chevalets de table</button>
        <button onClick={() => window.print()} className="btn-brass px-4 py-2 text-sm">Imprimer</button>
      </div>

      {tab === 'teams' ? (
        <>
          <div className="no-print mb-4 flex items-center gap-3 text-sm text-rb-paper/70">
            <label className="chip cursor-pointer"><input type="checkbox" checked={withPin} onChange={(e) => setWithPin(e.target.checked)} /> Code PIN</label>
            <span>Une carte par doublette, à découper et remettre à l’inscription.</span>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3 print:gap-3">
            {teams.filter((t) => t.status === 'ACTIVE').map((t) => (
              <div key={t.id} className="relative flex flex-col items-center gap-2 rounded-2xl bg-rb-paper p-4 text-center text-rb-ink shadow-lg print:break-inside-avoid print:rounded-none print:border print:border-dashed print:border-black print:shadow-none">
                <span className={`absolute left-3 top-2 text-2xl ${RED_SUITS.has(t.suit) ? 'text-rb-red' : ''}`}>{t.suit}</span>
                <span className={`absolute bottom-2 right-3 rotate-180 text-2xl ${RED_SUITS.has(t.suit) ? 'text-rb-red' : ''}`}>{t.suit}</span>
                <p className="px-6 font-display text-xl leading-tight">{t.name || `Doublette n°${t.seedOrder}`}</p>
                <QRCodeSVG value={`${origin}/d/${t.slug}`} size={128} bgColor="transparent" />
                {withPin && <p className="font-mono text-sm">CODE <span className="text-3xl font-bold tracking-[0.25em]">{t.pin}</span></p>}
                <p className="text-[10px] text-rb-ink/55">Scannez pour encoder vos scores · {host}/d/{t.slug}</p>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="no-print mb-4 flex items-center gap-3 text-sm text-rb-paper/70">
            <label>Tables :</label>
            <input type="number" min={1} max={64} value={tables} onChange={(e) => setTables(Math.max(1, Math.min(64, Number(e.target.value) || 1)))} className="input w-24 font-mono" />
            <span>À plier en deux et poser sur chaque table.</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3">
            {Array.from({ length: tables }, (_, i) => i + 1).map((n) => (
              <div key={n} className="flex items-center gap-4 rounded-2xl border-4 border-rb-brass bg-rb-felt p-5 text-rb-paper print:break-inside-avoid print:rounded-none print:border-2 print:border-black print:bg-white print:text-black">
                <div className="flex-1 text-center">
                  <p className="label">Table</p>
                  <p className="font-display text-7xl leading-none">{label(n)}</p>
                  <p className="mt-2 text-xs opacity-70">Scannez : votre partie, votre score.</p>
                </div>
                <div className="rounded-lg bg-white p-2"><QRCodeSVG value={`${origin}${concours.path(`/t/${n}`)}`} size={128} /></div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
