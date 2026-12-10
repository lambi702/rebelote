'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DEFAULT_PRIZE_GRID } from '@rebelote/tournament/config'
import { SiteHeader } from '@/components/SiteHeader'
import { api, Spinner } from '@/components/ui'

type Me = { emailVerified: boolean; features: { email: boolean } }
type Preset = 'CLASSIQUE' | 'MELEE_TABLEAUX' | 'PERSONNALISE'

const PRESETS: Array<[Preset, string, string]> = [
  ['CLASSIQUE', 'Concours classique 4 × 12 donnes', '4 parties de 12 donnes, sans revanche, classement aux victoires puis à la différence. Pas de tableaux.'],
  ['MELEE_TABLEAUX', 'Mêlée + tableaux', 'La formule Rebelote : la Mêlée, puis le Tableau d’Atout (les meilleurs) et le Tableau de la Rebelote (les suivants).'],
  ['PERSONNALISE', 'Personnalisé', 'Choisis le format ici ; tous les autres paramètres restent réglables dans « Config » jusqu’au début.'],
]
const STEPS = ['Infos', 'Format', 'Inscription', 'Cagnotte'] as const

/** « Organiser un concours » : assistant en 4 écrans (handover §12.2). */
export default function NewConcours() {
  const router = useRouter()
  const [me, setMe] = useState<Me | null>(null)
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState({
    name: '', venueName: '', venueAddress: '', startsAt: '', maxTeams: '' as string,
    visibility: 'UNLISTED' as 'PUBLIC' | 'UNLISTED' | 'PRIVATE',
    preset: 'MELEE_TABLEAUX' as Preset,
    matchMode: 'DONNES' as 'DONNES' | 'TARGET', donnesPerMatch: 12, targetPoints: 1001, swissRounds: '' as string, roundDurationMin: 40,
    brackets: 'AUTO' as 'AUTO' | 'NONE', bracketMatchMode: 'TARGET' as 'DONNES' | 'TARGET', bracketTargetPoints: 1001, bracketDonnes: 12,
    registrationMode: 'BOTH' as 'ONSITE' | 'ONLINE' | 'BOTH',
    prizeMode: 'POT' as 'POT' | 'LOTS' | 'NONE', entryFeePerTeam: 10, redistributionPct: 65, lots: ['', '', ''],
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v })

  useEffect(() => {
    api<Me>('/api/me').then((r) => {
      if (r.status === 401) router.replace('/connexion?next=/concours/nouveau')
      else if (r.ok) setMe(r.data)
    })
  }, [router])
  if (!me) return <><SiteHeader /><Spinner /></>

  const canNext = step !== 0 || f.name.trim().length >= 2
  const create = async () => {
    setBusy(true); setError('')
    const config: Record<string, unknown> = {}
    if (f.preset === 'PERSONNALISE') {
      Object.assign(config, {
        matchMode: f.matchMode, donnesPerMatch: f.donnesPerMatch, targetPoints: f.targetPoints, roundDurationMin: f.roundDurationMin,
        swissRounds: f.swissRounds ? Number(f.swissRounds) : null,
        bracketMatchMode: f.bracketMatchMode, bracketTargetPoints: f.bracketTargetPoints, bracketDonnes: f.bracketDonnes,
        ...(f.brackets === 'NONE' ? { mainBracketSize: 0, losersBracketSize: 0 } : {}),
      })
    }
    if (f.prizeMode === 'POT') Object.assign(config, { entryFeePerTeam: f.entryFeePerTeam, redistributionPct: f.redistributionPct, prizeGrid: DEFAULT_PRIZE_GRID })
    if (f.prizeMode === 'LOTS') {
      Object.assign(config, {
        entryFeePerTeam: f.entryFeePerTeam, redistributionPct: 0,
        prizeGrid: f.lots.map((label, i) => ({ place: i + 1, pct: null, label: label.trim() })).filter((l) => l.label),
        rebeloteWinnerPrize: { pct: null, label: '' },
      })
    }
    if (f.prizeMode === 'NONE') Object.assign(config, { entryFeePerTeam: 0, redistributionPct: 0, prizeGrid: [], rebeloteWinnerPrize: { pct: null, label: '' } })
    const r = await api<{ slug: string }>('/api/concours', 'POST', {
      name: f.name, venueName: f.venueName, venueAddress: f.venueAddress,
      startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : null,
      maxTeams: f.maxTeams ? Number(f.maxTeams) : null,
      visibility: f.visibility, registrationMode: f.registrationMode, preset: f.preset, config,
    })
    setBusy(false)
    if (r.ok) router.push(`/concours/${r.data.slug}/staff`)
    else setError(r.data.error ?? 'Erreur')
  }

  const chip = (on: boolean) => `chip ${on ? 'chip-on' : ''}`
  return (
    <>
      <SiteHeader subtitle="Organiser un concours" />
      <main className="mx-auto max-w-xl space-y-5 px-4 pb-16 pt-6">
        <ol className="flex gap-1">
          {STEPS.map((s, i) => (
            <li key={s} className={`flex-1 rounded-md py-1.5 text-center text-xs font-bold ${i === step ? 'bg-rb-brass text-rb-ink' : i < step ? 'bg-white/15' : 'bg-black/20 text-rb-paper/50'}`}>{i + 1}. {s}</li>
          ))}
        </ol>

        {step === 0 && (
          <section className="card-felt space-y-3 p-5">
            <label className="block"><span className="label">Nom du concours</span><input value={f.name} onChange={(e) => set('name', e.target.value)} className="input" maxLength={60} placeholder="Le Grand Concours du Café du Commerce" autoFocus /></label>
            <label className="block"><span className="label">Lieu</span><input value={f.venueName} onChange={(e) => set('venueName', e.target.value)} className="input" maxLength={80} placeholder="Café du Commerce" /></label>
            <label className="block"><span className="label">Adresse</span><input value={f.venueAddress} onChange={(e) => set('venueAddress', e.target.value)} className="input" maxLength={160} placeholder="Rue …, 4000 Liège" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="label">Date et heure</span><input type="datetime-local" value={f.startsAt} onChange={(e) => set('startsAt', e.target.value)} className="input" /></label>
              <label className="block"><span className="label">Doublettes max.</span><input type="number" min={2} max={256} value={f.maxTeams} onChange={(e) => set('maxTeams', e.target.value)} className="input font-mono" placeholder="illimité" /></label>
            </div>
            <div>
              <span className="label">Visibilité</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!me.emailVerified} onClick={() => set('visibility', 'PUBLIC')} className={`${chip(f.visibility === 'PUBLIC')} disabled:opacity-40`}>Public (annuaire)</button>
                <button type="button" onClick={() => set('visibility', 'UNLISTED')} className={chip(f.visibility === 'UNLISTED')}>Non listé (par lien)</button>
                <button type="button" onClick={() => set('visibility', 'PRIVATE')} className={chip(f.visibility === 'PRIVATE')}>Privé</button>
              </div>
              {!me.emailVerified && <p className="mt-1 text-xs text-rb-paper/50">« Public » demande un email vérifié{me.features.email ? ' (voir Mon compte)' : ' : l’envoi d’email n’est pas encore configuré, choisis « non listé » pour l’instant'}.</p>}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="space-y-3">
            {PRESETS.map(([k, label, hint]) => (
              <button key={k} type="button" onClick={() => set('preset', k)} className={`card-felt block w-full p-4 text-left ${f.preset === k ? 'ring-2 ring-rb-brass' : ''}`}>
                <p className="font-display text-xl">{label}</p>
                <p className="text-sm text-rb-paper/65">{hint}</p>
              </button>
            ))}
            {f.preset === 'PERSONNALISE' && (
              <div className="card-felt space-y-3 p-4">
                <div><span className="label">Parties de la Mêlée</span>
                  <div className="flex gap-2"><button type="button" onClick={() => set('matchMode', 'DONNES')} className={chip(f.matchMode === 'DONNES')}>En donnes</button><button type="button" onClick={() => set('matchMode', 'TARGET')} className={chip(f.matchMode === 'TARGET')}>En points</button></div></div>
                <div className="grid grid-cols-3 gap-3">
                  {f.matchMode === 'DONNES'
                    ? <label><span className="label">Donnes</span><input type="number" min={1} max={40} value={f.donnesPerMatch} onChange={(e) => set('donnesPerMatch', Number(e.target.value))} className="input font-mono" /></label>
                    : <label><span className="label">Points</span><input type="number" min={100} max={5000} value={f.targetPoints} onChange={(e) => set('targetPoints', Number(e.target.value))} className="input font-mono" /></label>}
                  <label><span className="label">Tours</span><input type="number" min={1} max={15} value={f.swissRounds} onChange={(e) => set('swissRounds', e.target.value)} className="input font-mono" placeholder="auto" /></label>
                  <label><span className="label">Min./tour</span><input type="number" min={5} max={240} value={f.roundDurationMin} onChange={(e) => set('roundDurationMin', Number(e.target.value))} className="input font-mono" /></label>
                </div>
                <div><span className="label">Tableaux à élimination</span>
                  <div className="flex gap-2"><button type="button" onClick={() => set('brackets', 'AUTO')} className={chip(f.brackets === 'AUTO')}>Oui (tailles auto)</button><button type="button" onClick={() => set('brackets', 'NONE')} className={chip(f.brackets === 'NONE')}>Non</button></div></div>
                {f.brackets === 'AUTO' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div><span className="label">Parties de tableau</span>
                      <div className="flex gap-2"><button type="button" onClick={() => set('bracketMatchMode', 'TARGET')} className={chip(f.bracketMatchMode === 'TARGET')}>Points</button><button type="button" onClick={() => set('bracketMatchMode', 'DONNES')} className={chip(f.bracketMatchMode === 'DONNES')}>Donnes</button></div></div>
                    {f.bracketMatchMode === 'TARGET'
                      ? <label><span className="label">Points</span><input type="number" min={100} max={5000} value={f.bracketTargetPoints} onChange={(e) => set('bracketTargetPoints', Number(e.target.value))} className="input font-mono" /></label>
                      : <label><span className="label">Donnes</span><input type="number" min={1} max={40} value={f.bracketDonnes} onChange={(e) => set('bracketDonnes', Number(e.target.value))} className="input font-mono" /></label>}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {step === 2 && (
          <section className="space-y-3">
            {([['ONSITE', 'Sur place seulement', 'Le staff inscrit les doublettes au comptoir.'], ['ONLINE', 'En ligne seulement', 'Les doublettes s’inscrivent sur la page du concours (nom libre, sans compte). Le staff peut toujours en ajouter.'], ['BOTH', 'Les deux', 'En ligne à l’avance, et au comptoir le soir même.']] as const).map(([k, label, hint]) => (
              <button key={k} type="button" onClick={() => set('registrationMode', k)} className={`card-felt block w-full p-4 text-left ${f.registrationMode === k ? 'ring-2 ring-rb-brass' : ''}`}>
                <p className="font-display text-xl">{label}</p><p className="text-sm text-rb-paper/65">{hint}</p>
              </button>
            ))}
          </section>
        )}

        {step === 3 && (
          <section className="card-felt space-y-3 p-5">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => set('prizeMode', 'POT')} className={chip(f.prizeMode === 'POT')}>Cagnotte</button>
              <button type="button" onClick={() => set('prizeMode', 'LOTS')} className={chip(f.prizeMode === 'LOTS')}>Lots</button>
              <button type="button" onClick={() => set('prizeMode', 'NONE')} className={chip(f.prizeMode === 'NONE')}>Rien (pour l’honneur)</button>
            </div>
            {f.prizeMode !== 'NONE' && (
              <div className="grid grid-cols-2 gap-3">
                <label><span className="label">Inscription (€ / doublette)</span><input type="number" min={0} max={1000} step={0.5} value={f.entryFeePerTeam} onChange={(e) => set('entryFeePerTeam', Number(e.target.value))} className="input font-mono" /></label>
                {f.prizeMode === 'POT' && <label><span className="label">Redistribué (%)</span><input type="number" min={0} max={100} value={f.redistributionPct} onChange={(e) => set('redistributionPct', Number(e.target.value))} className="input font-mono" /></label>}
              </div>
            )}
            {f.prizeMode === 'POT' && <p className="text-xs text-rb-paper/55">Grille par défaut (31 % / 21 % / 15 % / 12 % puis 5,25 % du 5e au 8e), modifiable dans « Config ».</p>}
            {f.prizeMode === 'LOTS' && (
              <div className="space-y-2">
                {f.lots.map((l, i) => (
                  <label key={i} className="flex items-center gap-2"><span className="w-10 font-score text-sm">{i + 1}{i === 0 ? 'er' : 'e'}</span>
                    <input value={l} onChange={(e) => set('lots', f.lots.map((x, j) => (j === i ? e.target.value : x)))} className="input" maxLength={80} placeholder={i === 0 ? 'Un jambon' : 'Lot'} /></label>
                ))}
                {f.lots.length < 16 && <button type="button" onClick={() => set('lots', [...f.lots, ''])} className="text-sm underline">+ une place</button>}
              </div>
            )}
            <p className="text-xs text-rb-paper/50">La plateforme ne gère pas l’argent : la cagnotte est un calcul affiché, l’organisation encaisse et paie elle-même. Loi belge sur les jeux de hasard : voir l’avertissement dans « Config ».</p>
          </section>
        )}

        {error && <p className="text-sm font-bold text-[#ff8a8a]">{error}</p>}
        <div className="flex gap-2">
          {step > 0 && <button onClick={() => setStep(step - 1)} className="btn-ghost flex-1">Retour</button>}
          {step < 3
            ? <button disabled={!canNext} onClick={() => setStep(step + 1)} className="btn-brass flex-[2]">Suivant</button>
            : <button disabled={busy} onClick={create} className="btn-brass flex-[2]">Créer le concours</button>}
        </div>
      </main>
    </>
  )
}
