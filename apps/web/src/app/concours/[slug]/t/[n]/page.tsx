'use client'

import { useRouter } from 'next/navigation'
import { useLive, useMyTeam } from '@/lib/useLive'
import { Empty, Header, Spinner, TablePlate } from '@/components/ui'
import { MatchCard, currentMatches, useTeamMap } from '@/components/tournament'
import PinPad from '@/components/PinPad'
import { CLink } from '@/components/ConcoursContext'

/**
 * QR collé sur la table : montre la partie en cours à cette table et
 * propose d'encoder avec le PIN de sa doublette (évite de chercher sa page).
 */
export default function TablePage({ params }: { params: { n: string } }) {
  const { data, live, stale } = useLive()
  const teams = useTeamMap(data)
  const router = useRouter()
  const [, setMyTeam] = useMyTeam()
  const label = decodeURIComponent(params.n)

  if (!data) return <><Header data={null} live={live} stale={stale} compact /><Spinner /></>
  const match = currentMatches(data).find((m) => !m.isBye && (m.tableLabel === label || String(m.table) === label))

  return (
    <>
      <Header data={data} live={live} stale={stale} compact />
      <main className="mx-auto max-w-md space-y-5 px-4 pb-16 pt-5">
        <div className="flex items-center gap-3">
          <TablePlate label={label} size="xl" />
          <p className="font-display text-2xl leading-tight">{match ? 'Partie en cours' : 'Table libre'}</p>
        </div>
        {match ? <MatchCard m={match} teams={teams} /> : <Empty icon="♣" title="Pas de partie à cette table" hint="Les tables s'affichent dès que le tour est publié." />}
        {match && match.status !== 'VALIDATED' && (
          <div className="card-felt px-4 py-6">
            <PinPad
              title="Encoder le score"
              hint="Tapez le PIN de votre doublette (sur votre fiche)."
              onUnlocked={(res) => { setMyTeam(res.slug); router.push(`/d/${res.slug}`) }}
            />
          </div>
        )}
        <p className="text-center text-xs text-rb-paper/40"><CLink href="/" className="underline">Classement et toutes les parties →</CLink></p>
      </main>
    </>
  )
}
