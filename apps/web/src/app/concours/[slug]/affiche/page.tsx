'use client'

import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useConcours, CLink } from '@/components/ConcoursContext'
import { api, Spinner } from '@/components/ui'
import type { ConcoursSummary } from '@/lib/concours'

const REG = { ONSITE: 'Inscriptions sur place', ONLINE: 'Inscriptions en ligne (scannez le QR)', BOTH: 'Inscriptions en ligne (QR) ou sur place' } as const

/** Affiche A4 imprimable : nom, date, lieu, formule, QR vers la page du concours. */
export default function Poster() {
  const concours = useConcours()
  const [c, setC] = useState<ConcoursSummary & { subtitle: string } | null>(null)
  const [url, setUrl] = useState('')
  useEffect(() => {
    setUrl(`${window.location.origin}${concours.path()}`)
    api<ConcoursSummary & { subtitle: string }>(concours.api()).then((r) => r.ok && setC(r.data))
  }, [concours])
  if (!c) return <Spinner />
  const date = c.startsAt ? new Date(c.startsAt).toLocaleString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : null
  const hour = c.startsAt ? new Date(c.startsAt).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) : null
  return (
    <div className="min-h-screen bg-neutral-200 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] gap-2 px-4">
        <CLink href="/" className="text-sm text-rb-ink underline">← Le concours</CLink>
        <button onClick={() => window.print()} className="btn-brass ml-auto px-4 py-2 text-sm">Imprimer (A4)</button>
      </div>
      <article className="poster mx-auto flex aspect-[210/297] w-full max-w-[210mm] flex-col items-center justify-between bg-rb-paper p-[12mm] text-center text-rb-ink shadow-xl print:shadow-none">
        <div className="space-y-2">
          <p className="text-5xl tracking-[0.4em]">♠<span className="text-rb-red">♥♦</span>♣</p>
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-rb-ink/60">Concours de belote en doublettes</p>
        </div>
        <div className="space-y-3">
          <h1 className="font-display text-6xl leading-[1.05]">{c.name}</h1>
          {c.subtitle && <p className="text-xl">{c.subtitle}</p>}
        </div>
        <div className="space-y-1">
          {date && <p className="font-display text-4xl capitalize">{date}</p>}
          {hour && <p className="text-2xl">à {hour.replace(':', 'h')}</p>}
          {c.venueName && <p className="pt-2 text-3xl font-bold">{c.venueName}</p>}
          {c.venueAddress && <p className="text-lg">{c.venueAddress}</p>}
        </div>
        <div className="flex items-center gap-6">
          {url && <QRCodeSVG value={url} size={170} />}
          <div className="text-left text-lg">
            <p className="font-bold">{REG[c.registrationMode]}</p>
            {c.maxTeams && <p>{c.maxTeams} doublettes maximum</p>}
            <p className="pt-2 text-sm text-rb-ink/60">Résultats en direct :</p>
            <p className="break-all font-mono text-sm">{url.replace(/^https?:\/\//, '')}</p>
          </div>
        </div>
        <p className="text-xs text-rb-ink/50">La Rebelote · tirage sans revanche, scores en direct sur grand écran</p>
      </article>
      <style>{`@page { size: A4; margin: 0 } @media print { .poster { width: 210mm; height: 297mm; max-width: none } }`}</style>
    </div>
  )
}
