'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { teamName } from '@/lib/live-types'
import { api, Empty, plural, Spinner, SuitBadge } from '@/components/ui'
import { useStaff } from '@/components/staff/StaffContext'
import { Section } from '@/components/staff/widgets'
import { CLink, useConcours } from '@/components/ConcoursContext'

type StaffTeam = {
  id: string; slug: string; pin: string; name: string; color: string; suit: string
  player1: string; player2: string; seedOrder: number; status: 'ACTIVE' | 'WITHDRAWN'
}

export default function TeamsPage() {
  const concours = useConcours()
  const { live, isAdmin, act, overview } = useStaff()
  const [teams, setTeams] = useState<StaffTeam[] | null>(null)
  const [name, setName] = useState('')
  const [bulk, setBulk] = useState('')
  const [showBulk, setShowBulk] = useState(false)
  const [q, setQ] = useState('')
  const [showPins, setShowPins] = useState(false)
  const [last, setLast] = useState<{ name: string; pin: string } | null>(null)

  const load = useCallback(async () => {
    const r = await api<StaffTeam[]>(concours.api('/teams'))
    if (r.ok) setTeams(r.data)
  }, [])
  useEffect(() => { load() }, [load, live?.generatedAt])

  const add = async () => {
    const n = name.trim()
    const r = await act('/teams', 'POST', { name: n })
    if (r.ok) { setLast({ name: n || 'Nouvelle doublette', pin: String(r.data.pin) }); setName(''); load() }
  }
  const addBulk = async () => {
    const r = await act('/teams', 'POST', { names: bulk }, 'Doublettes inscrites')
    if (r.ok) { setBulk(''); setShowBulk(false); load() }
  }

  if (!teams || !overview) return <Spinner />
  const closed = overview.tournament.phase === 'BRACKETS' || overview.tournament.phase === 'FINISHED'
  const shown = teams.filter((t) => !q || `${t.name} ${t.player1} ${t.player2} ${t.pin}`.toLowerCase().includes(q.toLowerCase()))
  const active = teams.filter((t) => t.status === 'ACTIVE').length

  return (
    <div className="space-y-6">
      <Section title="Inscrire" right={<span className="text-sm text-rb-paper/60">{plural(active, 'doublette')} en jeu{teams.length > active ? ` · ${teams.length - active} abandon${teams.length - active > 1 ? 's' : ''}` : ''}</span>}>
        {closed ? <p className="text-sm text-rb-paper/60">Les tableaux sont lancés : plus d’inscriptions.</p> : (
          <div className="card-felt space-y-3 p-4">
            <div className="flex gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Nom de la doublette (facultatif)" className="input" maxLength={40} />
              <button onClick={add} className="btn-brass shrink-0 px-5">Inscrire</button>
            </div>
            {last && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-rb-paper px-4 py-3 text-rb-ink animate-slide-up">
                <div>
                  <p className="text-sm">{last.name} est inscrite. Code à leur donner :</p>
                  <p className="font-mono text-3xl font-bold tracking-[0.3em]">{last.pin}</p>
                </div>
                <button onClick={() => setLast(null)} className="text-rb-ink/50">✕</button>
              </div>
            )}
            <button onClick={() => setShowBulk(!showBulk)} className="text-sm text-rb-paper/60 underline">{showBulk ? 'Fermer' : 'Inscrire une liste (un nom par ligne)'}</button>
            {showBulk && (
              <div className="space-y-2">
                <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={6} className="input font-mono text-sm" placeholder={'Les Belotés\nCarré de Valets\n…'} />
                <button onClick={addBulk} disabled={!bulk.trim()} className="btn-brass px-4 py-2">Inscrire {plural(bulk.split('\n').filter((s) => s.trim()).length, 'doublette')}</button>
              </div>
            )}
          </div>
        )}
      </Section>

      <Section title="Doublettes" right={
        <div className="flex gap-2 text-sm">
          <button onClick={() => setShowPins(!showPins)} className="chip">{showPins ? 'Cacher les codes' : 'Voir les codes'}</button>
          <CLink href="/qrcodes" className="chip">Imprimer</CLink>
        </div>
      }>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un nom, un joueur, un code…" className="input" />
        {shown.length === 0 ? <Empty icon="♠" title={teams.length ? 'Aucun résultat' : 'Pas encore d’inscrits'} hint={teams.length ? undefined : 'Inscrivez la première doublette au-dessus.'} /> : (
          <ul className="space-y-2">
            {shown.map((t) => <TeamRow key={t.id} t={t} showPin={showPins} isAdmin={isAdmin} reload={load} />)}
          </ul>
        )}
      </Section>
    </div>
  )
}

function TeamRow({ t, showPin, isAdmin, reload }: { t: StaffTeam; showPin: boolean; isAdmin: boolean; reload: () => void }) {
  const { act } = useStaff()
  const [edit, setEdit] = useState(false)
  const [form, setForm] = useState({ name: t.name, player1: t.player1, player2: t.player2 })
  const [reveal, setReveal] = useState(false)
  const withdrawn = t.status === 'WITHDRAWN'
  const save = async () => {
    const r = await act(`/teams/${t.id}`, 'PATCH', form, 'Enregistré')
    if (r.ok) { setEdit(false); reload() }
  }
  const label = teamName({ name: t.name, seedOrder: t.seedOrder } as never)
  return (
    <li className={`card-paper p-3 ${withdrawn ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-3">
        <SuitBadge suit={t.suit} color={t.color} size={36} />
        <div className="min-w-0 flex-1">
          <p className={`truncate font-semibold ${withdrawn ? 'line-through' : ''}`}>{label}</p>
          <p className="truncate text-xs text-rb-ink/55">{[t.player1, t.player2].filter(Boolean).join(' & ') || 'Joueurs non renseignés'}</p>
        </div>
        <button onClick={() => setReveal(!reveal)} className="rounded-lg bg-rb-ink/[0.06] px-2.5 py-1.5 font-mono text-lg tracking-widest" title="Code PIN">
          {showPin || reveal ? t.pin : '•••••'}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <button onClick={() => setEdit(!edit)} className="btn-ink px-3 py-1.5">Modifier</button>
        <Link href={`/d/${t.slug}`} target="_blank" className="btn-ink px-3 py-1.5">Sa page ↗</Link>
        {withdrawn
          ? <button onClick={async () => { await act(`/teams/${t.id}`, 'PATCH', { status: 'ACTIVE' }, 'De retour en jeu'); reload() }} className="btn-ink px-3 py-1.5">Retour en jeu</button>
          : <button onClick={async () => { if (confirm(`${label} abandonne ? Elle ne sera plus appariée (ses parties jouées restent).`)) { await act(`/teams/${t.id}`, 'PATCH', { status: 'WITHDRAWN' }, 'Abandon enregistré'); reload() } }} className="btn-ink px-3 py-1.5">Abandon</button>}
        {isAdmin && <button onClick={async () => { if (confirm(`Supprimer ${label} ? (seulement si jamais appariée)`)) { await act(`/teams/${t.id}`, 'DELETE', undefined, 'Supprimée'); reload() } }} className="px-3 py-1.5 text-rb-red underline">Supprimer</button>}
      </div>
      {edit && (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom" className="input-ink" maxLength={40} />
          <input value={form.player1} onChange={(e) => setForm({ ...form, player1: e.target.value })} placeholder="Joueur 1" className="input-ink" maxLength={40} />
          <input value={form.player2} onChange={(e) => setForm({ ...form, player2: e.target.value })} placeholder="Joueur 2" className="input-ink" maxLength={40} />
          <button onClick={save} className="btn-brass py-2 sm:col-span-3">Enregistrer</button>
        </div>
      )}
    </li>
  )
}
