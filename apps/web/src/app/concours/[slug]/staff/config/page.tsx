'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  TIEBREAKERS, TIEBREAKER_LABELS, DEFAULT_PRIZE_GRID, suggestedMainBracketSize, suggestedSwissRounds,
  type TournamentConfig, type Tiebreaker,
} from '@rebelote/tournament/config'
import { computePrizes } from '@rebelote/tournament/prizes'
import { Empty, Spinner, ordinal } from '@/components/ui'
import { useStaff } from '@/components/staff/StaffContext'
import { useConcours } from '@/components/ConcoursContext'
import { useRouter } from 'next/navigation'
import { Section } from '@/components/staff/widgets'

type Infos = {
  name: string; subtitle: string; venueName: string; venueAddress: string; startsAt: string; maxTeams: number | null
  visibility: 'PUBLIC' | 'UNLISTED' | 'PRIVATE'; registrationMode: 'ONSITE' | 'ONLINE' | 'BOTH'
}
type Form = TournamentConfig & Infos

/** ISO → valeur d'<input type="datetime-local"> (heure locale du navigateur). */
function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function infosOf(o: NonNullable<ReturnType<typeof useStaff>['overview']>): Infos {
  const t = o.tournament
  return {
    name: t.name, subtitle: t.subtitle, venueName: t.venueName, venueAddress: t.venueAddress, startsAt: toLocalInput(t.startsAt),
    maxTeams: t.maxTeams, visibility: t.visibility, registrationMode: t.registrationMode,
  }
}

export default function ConfigPage() {
  const { overview, isAdmin, act, live, staff } = useStaff()
  const concours = useConcours()
  const router = useRouter()
  const [form, setForm] = useState<Form | null>(null)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (overview && !dirty) setForm({ ...overview.config, ...infosOf(overview) })
  }, [overview, dirty])

  const n = overview?.counts.active ?? 0
  const prizes = useMemo(() => form && computePrizes({
    teamCount: overview?.counts.teams ?? 0, entryFeePerTeam: form.entryFeePerTeam, redistributionPct: form.redistributionPct,
    grid: form.prizeGrid, rebeloteWinnerPrize: form.rebeloteWinnerPrize,
  }), [form, overview?.counts.teams])

  if (!isAdmin) return <Empty icon="♠" title="Réservé aux organisateurs" />
  if (!overview || !form || !prizes) return <Spinner />

  const phase = overview.tournament.phase
  const swissLocked = phase !== 'SETUP'
  const bracketLocked = phase === 'BRACKETS' || phase === 'FINISHED'
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setForm({ ...form, [k]: v }); setDirty(true) }

  const save = async () => {
    const { name, subtitle, venueName, venueAddress, startsAt, maxTeams, visibility, registrationMode, ...config } = form
    const body: Record<string, unknown> = {
      name, subtitle, venueName, venueAddress, maxTeams, visibility, registrationMode, config,
      startsAt: startsAt ? new Date(startsAt).toISOString() : null,
    }
    const r = await act('', 'PATCH', body, 'Configuration enregistrée')
    if (r.ok) setDirty(false)
  }
  const cancel = () => { setDirty(false); setForm({ ...overview.config, ...infosOf(overview) }) }
  const duplicate = async () => {
    const r = await act('/actions', 'POST', { action: 'duplicate' }, 'Concours dupliqué')
    if (r.ok) router.push(`/concours/${String(r.data.slug)}/staff/config`)
  }
  const remove = async () => {
    const r = await act('', 'DELETE', undefined, 'Concours supprimé')
    if (r.ok) router.push('/mes-concours')
  }

  const numIn = (k: keyof Form, opts: { min?: number; max?: number; step?: number; disabled?: boolean; nullable?: boolean; placeholder?: string } = {}) => (
    <input
      type="number" inputMode="decimal" min={opts.min} max={opts.max} step={opts.step ?? 1} disabled={opts.disabled} placeholder={opts.placeholder}
      value={form[k] === null || form[k] === undefined ? '' : String(form[k])}
      onChange={(e) => set(k, (e.target.value === '' ? (opts.nullable ? null : 0) : Number(e.target.value)) as never)}
      className="input font-mono disabled:opacity-50"
    />
  )
  const choice = <T extends string | number | boolean | null>(k: keyof Form, options: Array<[T, string]>, disabled = false) => (
    <div className="flex flex-wrap gap-2">
      {options.map(([v, label]) => <button key={String(v)} type="button" disabled={disabled} onClick={() => set(k, v as never)} className={`chip ${form[k] === v ? 'chip-on' : ''} disabled:opacity-50`}>{label}</button>)}
    </div>
  )
  const Lock = ({ on }: { on: boolean }) => on ? <span className="text-xs text-rb-amber">Figé : phase commencée</span> : null

  const tb = form.tiebreakers
  const moveTb = (t: Tiebreaker, dir: -1 | 1) => {
    const i = tb.indexOf(t); const j = i + dir
    if (i < 0 || j < 0 || j >= tb.length) return
    const next = [...tb]; [next[i], next[j]] = [next[j], next[i]]; set('tiebreakers', next)
  }
  const toggleTb = (t: Tiebreaker) => set('tiebreakers', tb.includes(t) ? (tb.length > 1 ? tb.filter((x) => x !== t) : tb) : [...tb, t])

  const grid = form.prizeGrid
  const setLine = (i: number, patch: Partial<Form['prizeGrid'][number]>) => set('prizeGrid', grid.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  return (
    <div className="space-y-8 pb-24">
      <Section title="Le concours">
        <div className="card-felt grid gap-3 p-4 sm:grid-cols-2">
          <label><span className="label">Nom</span><input value={form.name} onChange={(e) => set('name', e.target.value)} className="input" maxLength={60} /></label>
          <label><span className="label">Sous-titre</span><input value={form.subtitle} onChange={(e) => set('subtitle', e.target.value)} className="input" maxLength={120} /></label>
          <label><span className="label">Lieu (bar, salle)</span><input value={form.venueName} onChange={(e) => set('venueName', e.target.value)} className="input" maxLength={80} /></label>
          <label><span className="label">Adresse</span><input value={form.venueAddress} onChange={(e) => set('venueAddress', e.target.value)} className="input" maxLength={160} /></label>
          <label><span className="label">Date et heure</span><input type="datetime-local" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} className="input" /></label>
          <label><span className="label">Doublettes max. (vide = illimité)</span>{numIn('maxTeams', { min: 2, max: 256, nullable: true, placeholder: '—' })}</label>
          <div><span className="label">Visibilité</span>{choice('visibility', [['PUBLIC', 'Public (annuaire)'], ['UNLISTED', 'Non listé (par lien)'], ['PRIVATE', 'Privé']])}</div>
          <div><span className="label">Inscriptions</span>{choice('registrationMode', [['ONSITE', 'Sur place'], ['ONLINE', 'En ligne'], ['BOTH', 'Les deux']])}</div>
        </div>
        <p className="text-xs text-rb-paper/50">Adresse publique : <span className="font-mono">{concours.path()}</span>. « Public » demande une adresse email vérifiée.</p>
      </Section>

      <Section title="La Mêlée" right={<Lock on={swissLocked} />}>
        <div className="card-felt space-y-4 p-4">
          <div><span className="label">Une partie se joue</span>{choice('matchMode', [['DONNES', 'En nombre de donnes'], ['TARGET', 'En points']], swissLocked)}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {form.matchMode === 'DONNES'
              ? <label><span className="label">Donnes par partie</span>{numIn('donnesPerMatch', { min: 1, max: 40, disabled: swissLocked })}</label>
              : <label><span className="label">Points à atteindre</span>{numIn('targetPoints', { min: 100, max: 5000, disabled: swissLocked })}</label>}
            <label><span className="label">Nombre de tours (vide = auto : {suggestedSwissRounds(overview.counts.teams)})</span>{numIn('swissRounds', { min: 1, max: 15, nullable: true, placeholder: 'auto' })}</label>
            <label><span className="label">Durée d’un tour (min)</span>{numIn('roundDurationMin', { min: 5, max: 240 })}</label>
            <label><span className="label">Fenêtre d’appariement (rangs)</span>{numIn('window', { min: 1, max: 64, disabled: swissLocked })}</label>
            <label><span className="label">Plafond d’écart par partie (vide = aucun)</span>{numIn('marginCap', { min: 1, nullable: true, placeholder: 'aucun', disabled: swissLocked })}</label>
            <label><span className="label">Seuil « Capot ! » (écart)</span>{numIn('capotThreshold', { min: 50, max: 10000 })}</label>
          </div>
          <div><span className="label">Doublette exemptée</span>{choice('byeScoring', [['WIN_ZERO_DIFF', 'Victoire, écart 0'], ['WIN_AVG', 'Victoire au score moyen du tour']], swissLocked)}</div>
          <div>
            <span className="label">Départages (dans l’ordre)</span>
            <ul className="space-y-1.5">
              {[...tb, ...TIEBREAKERS.filter((t) => !tb.includes(t))].map((t) => {
                const on = tb.includes(t)
                return (
                  <li key={t} className={`flex items-center gap-2 rounded-lg px-3 py-2 ${on ? 'bg-white/10' : 'bg-black/20 opacity-60'}`}>
                    <button type="button" disabled={swissLocked} onClick={() => toggleTb(t)} className="w-6 text-lg">{on ? '☑' : '☐'}</button>
                    <span className="flex-1 text-sm">{on ? `${tb.indexOf(t) + 1}. ` : ''}{TIEBREAKER_LABELS[t]}</span>
                    {on && !swissLocked && <><button type="button" onClick={() => moveTb(t, -1)} className="px-2">↑</button><button type="button" onClick={() => moveTb(t, 1)} className="px-2">↓</button></>}
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </Section>

      <Section title="Les tableaux" right={<Lock on={bracketLocked} />}>
        <div className="card-felt space-y-4 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label><span className="label">Tableau d’Atout (vide = auto : {suggestedMainBracketSize(n)} ; 0 = pas de tableaux)</span>{numIn('mainBracketSize', { min: 0, max: 64, nullable: true, placeholder: 'auto', disabled: bracketLocked })}</label>
            <div>
              <span className="label">Tableau de la Rebelote</span>
              {choice<number | 'ALL' | null>('losersBracketSize', [[null, 'Même taille'], [0, 'Aucun'], ['ALL', 'Toutes les autres']], bracketLocked)}
            </div>
          </div>
          <div><span className="label">Une partie de tableau se joue</span>{choice('bracketMatchMode', [['TARGET', 'En points'], ['DONNES', 'En nombre de donnes']], bracketLocked)}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {form.bracketMatchMode === 'DONNES'
              ? <label><span className="label">Donnes (pas de nul : une donne de plus si égalité)</span>{numIn('bracketDonnes', { min: 1, max: 40, disabled: bracketLocked })}</label>
              : <label><span className="label">Points à atteindre</span>{numIn('bracketTargetPoints', { min: 100, max: 5000, disabled: bracketLocked })}</label>}
          </div>
          <div><span className="label">Petite finale (3e place)</span>{choice('thirdPlaceMatch', [[true, 'Oui'], [false, 'Non']], bracketLocked)}</div>
          <div>
            <span className="label">Enchaînement</span>
            {choice('eagerBracket', [[false, 'Par vagues (tout le monde ensemble)'], [true, 'Au fil de l’eau (dès que les 2 sont prêts)']], bracketLocked)}
          </div>
        </div>
      </Section>

      <Section title="Salle & écran">
        <div className="card-felt grid gap-3 p-4 sm:grid-cols-2">
          <label>
            <span className="label">Noms des tables (une par ligne, vide = numéros)</span>
            <textarea rows={4} value={form.tableLabels.join('\n')} onChange={(e) => set('tableLabels', e.target.value.split('\n').map((s) => s.slice(0, 12)).slice(0, 64))} className="input font-mono text-sm" placeholder={'1\n2\nTerrasse A\n…'} />
          </label>
          <label><span className="label">Rotation de l’écran (secondes)</span>{numIn('screenRotateSec', { min: 5, max: 120 })}</label>
        </div>
      </Section>

      <Section title="La cagnotte">
        <div className="card-felt space-y-4 p-4">
          <div className="rounded-xl border border-rb-amber/50 bg-rb-amber/10 p-3 text-sm text-rb-paper/90">
            <p className="font-semibold text-rb-amber">⚠ Mise et gains en argent</p>
            <p className="mt-1">En Belgique, un tournoi payant avec des gains en argent peut tomber sous la loi du 7 mai 1999 sur les jeux de hasard. Avant d’annoncer une cagnotte, renseignez-vous auprès de la commune ou de la Commission des jeux de hasard. Des lots en nature, ou une cagnotte modeste qui reste dans l’esprit d’une soirée entre habitués, posent moins de questions.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label><span className="label">Droit d’entrée par doublette (€)</span>{numIn('entryFeePerTeam', { min: 0, max: 1000, step: 0.5 })}</label>
            <label><span className="label">Part redistribuée (%)</span>{numIn('redistributionPct', { min: 0, max: 100 })}</label>
          </div>
          <p className="text-sm text-rb-paper/75">{overview.counts.teams} doublettes × {form.entryFeePerTeam} € = <b>{prizes.collected} €</b> · cagnotte <b className="text-rb-brass">{prizes.pot} €</b></p>
          <div>
            <span className="label">Répartition (% de la cagnotte, ou lot en nature)</span>
            <ul className="space-y-1.5">
              {grid.map((l, i) => {
                const amount = prizes.lines.find((x) => x.place === l.place)?.amount
                return (
                  <li key={i} className="flex items-center gap-2">
                    <span className="w-12 shrink-0 font-display text-xl text-rb-brass">{ordinal(l.place)}</span>
                    <input type="number" step={0.25} min={0} max={100} value={l.pct ?? ''} placeholder="—" onChange={(e) => setLine(i, { pct: e.target.value === '' ? null : Number(e.target.value) })} className="input w-20 shrink-0 font-mono" />
                    <span className="text-sm">%</span>
                    <input value={l.label} onChange={(e) => setLine(i, { label: e.target.value })} placeholder="Lot (facultatif)" className="input min-w-0 flex-1" maxLength={80} />
                    <span className="w-14 shrink-0 text-right font-mono text-sm">{amount !== undefined && l.pct ? `${amount} €` : ''}</span>
                    <button type="button" onClick={() => set('prizeGrid', grid.filter((_, j) => j !== i))} className="px-1 text-rb-paper/50" aria-label="Retirer">✕</button>
                  </li>
                )
              })}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              <button type="button" onClick={() => set('prizeGrid', [...grid, { place: (grid.at(-1)?.place ?? 0) + 1, pct: null, label: '' }])} className="chip">+ Une place</button>
              <button type="button" onClick={() => set('prizeGrid', DEFAULT_PRIZE_GRID)} className="chip">Grille par défaut</button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr] sm:items-center">
            <span className="label sm:mb-0">Vainqueur de la Rebelote</span>
            <div className="flex items-center gap-2">
              <input type="number" step={0.25} min={0} max={100} value={form.rebeloteWinnerPrize.pct ?? ''} placeholder="—" onChange={(e) => set('rebeloteWinnerPrize', { ...form.rebeloteWinnerPrize, pct: e.target.value === '' ? null : Number(e.target.value) })} className="input w-20 font-mono" />
              <span className="text-sm">%</span>
              <input value={form.rebeloteWinnerPrize.label} onChange={(e) => set('rebeloteWinnerPrize', { ...form.rebeloteWinnerPrize, label: e.target.value })} placeholder="Lot (ex. Tournée générale)" className="input min-w-0 flex-1" maxLength={80} />
            </div>
          </div>
          <p className={`text-sm font-semibold ${Math.abs(prizes.totalPct - 100) < 0.01 ? 'text-rb-green' : 'text-rb-amber'}`}>
            Total : {Math.round(prizes.totalPct * 100) / 100} % {Math.abs(prizes.totalPct - 100) < 0.01 ? '✓' : '(devrait faire 100 %)'}
          </p>
          {prizes.warnings.map((w) => <p key={w} className="text-xs text-rb-amber">{w}</p>)}
        </div>
      </Section>

      <Section title="Mode simulation">
        <div className={`card-felt space-y-2 p-4 ${overview.simulation ? 'ring-2 ring-rb-red' : ''}`}>
          <p className="text-sm text-rb-paper/80">Remplit automatiquement des scores plausibles pour répéter la soirée. <b className="text-[#ff8a8a]">Toujours désactivé le jour J.</b></p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => act('/actions', 'POST', { action: 'simulation', enabled: !overview.simulation }, overview.simulation ? 'Simulation coupée' : 'Simulation activée')} className={overview.simulation ? 'btn-red px-4 py-2' : 'btn-ghost px-4 py-2'}>
              {overview.simulation ? 'Simulation ACTIVE · couper' : 'Activer la simulation'}
            </button>
            {overview.simulation && <button onClick={() => act('/actions', 'POST', { action: 'simulate' }, 'Scores simulés')} className="btn-ghost px-4 py-2">Simuler les parties en cours</button>}
          </div>
        </div>
      </Section>

      <Section title="Zone sensible">
        <div className="card-felt space-y-3 border border-rb-red/40 p-4 text-sm">
          {live && live.tournament.phase !== 'FINISHED' && live.tournament.phase !== 'SETUP' && (
            <Danger label="Terminer le tournoi maintenant" hint="Toutes les parties publiées doivent être validées." confirmText="Terminer le tournoi ? Le classement est figé." onGo={() => act('/actions', 'POST', { action: 'finish' }, 'Tournoi terminé')} />
          )}
          <Danger label="Effacer les tours (garder les doublettes)" hint="Repart des inscriptions : tours, tableaux, scores et fil d’activité sont effacés." confirmText="Effacer TOUS les tours, tableaux et scores ? Les doublettes et leurs codes restent." onGo={() => act('/actions', 'POST', { action: 'reset-rounds' }, 'Tours effacés')} />
          <Danger label="Tout effacer" hint="Doublettes comprises : les QR imprimés ne marcheront plus." confirmText="Effacer TOUT (doublettes, codes, tours, scores) ? Les QR imprimés deviennent invalides." onGo={() => act('/actions', 'POST', { action: 'reset-all' }, 'Tout est effacé')} typed />
          {staff.kind === 'user' && <Danger label="Dupliquer ce concours" hint="Nouveau concours avec la même config et le même lieu (date + 1 mois), nouvelle adresse. Celui-ci reste tel quel, résultats compris." confirmText="Créer un nouveau concours sur le modèle de celui-ci ?" onGo={duplicate} />}
          {staff.tournamentRole === 'OWNER' && live?.rounds.length === 0 && <Danger label="Supprimer ce concours" hint="Seulement avant le premier tour : doublettes et arbitres sont effacés." confirmText="Supprimer définitivement ce concours ?" onGo={remove} typed />}
        </div>
      </Section>

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-rb-brass/40 bg-rb-wood/95 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl gap-2">
            <button onClick={cancel} className="btn-ghost flex-1">Annuler</button>
            <button onClick={save} className="btn-brass flex-[2]">Enregistrer</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Danger({ label, hint, confirmText, onGo, typed = false }: { label: string; hint: string; confirmText: string; onGo: () => void; typed?: boolean }) {
  const go = () => {
    if (typed) {
      const v = prompt(`${confirmText}\n\nTapez EFFACER pour confirmer.`)
      if (v?.trim().toUpperCase() === 'EFFACER') onGo()
    } else if (confirm(confirmText)) onGo()
  }
  return (
    <div className="flex items-center justify-between gap-3">
      <div><p className="font-semibold">{label}</p><p className="text-xs text-rb-paper/55">{hint}</p></div>
      <button onClick={go} className="btn-red shrink-0 px-3 py-2 text-sm">{label.split(' ')[0]}</button>
    </div>
  )
}
