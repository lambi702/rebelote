'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, Empty, Spinner } from '@/components/ui'
import { useStaff } from '@/components/staff/StaffContext'
import { Section } from '@/components/staff/widgets'

type Admin = { id: string; email: string; displayName: string; me: boolean }
type Referee = { id: string; name: string }
type Secret = { who: string; label: string; value: string }

export default function AccountsPage() {
  const { isAdmin, act } = useStaff()
  const [admins, setAdmins] = useState<Admin[] | null>(null)
  const [refs, setRefs] = useState<Referee[] | null>(null)
  const [secret, setSecret] = useState<Secret | null>(null)
  const [refName, setRefName] = useState('')
  const [adm, setAdm] = useState({ email: '', displayName: '' })
  const [pwd, setPwd] = useState({ current: '', next: '' })

  const load = useCallback(async () => {
    const [a, r] = await Promise.all([api<Admin[]>('/api/admins'), api<Referee[]>('/api/referees')])
    if (a.ok) setAdmins(a.data)
    if (r.ok) setRefs(r.data)
  }, [])
  useEffect(() => { if (isAdmin) load() }, [isAdmin, load])

  if (!isAdmin) return <Empty icon="♠" title="Réservé aux organisateurs" />
  if (!admins || !refs) return <Spinner />
  const me = admins.find((a) => a.me)

  const addRef = async () => {
    const r = await act('/api/referees', 'POST', { name: refName })
    if (r.ok) { setSecret({ who: String(r.data.name), label: 'Code arbitre', value: String(r.data.pin) }); setRefName(''); load() }
  }
  const addAdmin = async () => {
    const r = await act('/api/admins', 'POST', adm)
    if (r.ok) { setSecret({ who: String(r.data.email), label: 'Mot de passe', value: String(r.data.password) }); setAdm({ email: '', displayName: '' }); load() }
  }

  return (
    <div className="space-y-8">
      {secret && (
        <div className="card-paper space-y-1 p-4 ring-2 ring-rb-brass animate-slide-up">
          <p className="text-sm">{secret.label} de <b>{secret.who}</b>, affiché <b>une seule fois</b> : notez-le ou transmettez-le maintenant.</p>
          <p className="select-all font-mono text-3xl font-bold tracking-widest">{secret.value}</p>
          <button onClick={() => setSecret(null)} className="text-sm text-rb-ink/60 underline">C’est noté</button>
        </div>
      )}

      <Section title="Arbitres" right={<span className="text-sm text-rb-paper/60">nom + code à 4 chiffres</span>}>
        <p className="text-sm text-rb-paper/70">Un arbitre suit les parties, tranche les litiges, inscrit des doublettes et gère le chrono. Il ne génère pas les tours et ne touche pas à la config.</p>
        <div className="flex gap-2">
          <input value={refName} onChange={(e) => setRefName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && refName.trim() && addRef()} placeholder="Prénom de l’arbitre" className="input" maxLength={30} />
          <button onClick={addRef} disabled={!refName.trim()} className="btn-brass shrink-0 px-5">Créer</button>
        </div>
        <ul className="space-y-2">
          {refs.length === 0 && <li className="text-sm text-rb-paper/50">Aucun arbitre pour l’instant.</li>}
          {refs.map((r) => (
            <li key={r.id} className="card-paper flex items-center gap-3 px-3 py-2">
              <span className="flex-1 font-semibold">{r.name}</span>
              <button onClick={async () => { const x = await act(`/api/referees/${r.id}`, 'PATCH'); if (x.ok) setSecret({ who: r.name, label: 'Nouveau code arbitre', value: String(x.data.pin) }) }} className="btn-ink px-3 py-1.5 text-xs">Nouveau code</button>
              <button onClick={async () => { if (confirm(`Supprimer l’arbitre ${r.name} ?`)) { await act(`/api/referees/${r.id}`, 'DELETE', undefined, 'Arbitre supprimé'); load() } }} className="px-2 text-xs text-rb-red underline">Supprimer</button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Organisateurs">
        <ul className="space-y-2">
          {admins.map((a) => (
            <li key={a.id} className="card-paper flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{a.displayName}{a.me ? ' (vous)' : ''}</p>
                <p className="truncate text-xs text-rb-ink/55">{a.email}{a.email.endsWith('@rebelote.local') ? ' · compte de démo à supprimer' : ''}</p>
              </div>
              {!a.me && <>
                <button onClick={async () => { if (confirm(`Générer un nouveau mot de passe pour ${a.displayName} ?`)) { const x = await act(`/api/admins/${a.id}`, 'PATCH', { action: 'reset' }); if (x.ok) setSecret({ who: a.email, label: 'Nouveau mot de passe', value: String(x.data.password) }) } }} className="btn-ink px-3 py-1.5 text-xs">Nouveau mot de passe</button>
                <button onClick={async () => { if (confirm(`Supprimer le compte de ${a.displayName} ?`)) { await act(`/api/admins/${a.id}`, 'DELETE', undefined, 'Compte supprimé'); load() } }} className="px-2 text-xs text-rb-red underline">Supprimer</button>
              </>}
            </li>
          ))}
        </ul>
        <div className="card-felt grid gap-2 p-4 sm:grid-cols-[1fr_1fr_auto]">
          <input value={adm.displayName} onChange={(e) => setAdm({ ...adm, displayName: e.target.value })} placeholder="Prénom" className="input" maxLength={40} />
          <input value={adm.email} onChange={(e) => setAdm({ ...adm, email: e.target.value })} placeholder="email@exemple.be" type="email" className="input" />
          <button onClick={addAdmin} disabled={!adm.email || !adm.displayName} className="btn-brass px-5">Ajouter</button>
        </div>
      </Section>

      {me && (
        <Section title="Mon mot de passe">
          <div className="card-felt grid gap-2 p-4 sm:grid-cols-[1fr_1fr_auto]">
            <input value={pwd.current} onChange={(e) => setPwd({ ...pwd, current: e.target.value })} type="password" placeholder="Actuel" className="input" autoComplete="current-password" />
            <input value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} type="password" placeholder="Nouveau (8 caractères min.)" className="input" autoComplete="new-password" />
            <button disabled={!pwd.current || pwd.next.length < 8} onClick={async () => { const x = await act(`/api/admins/${me.id}`, 'PATCH', { action: 'password', ...pwd }, 'Mot de passe changé'); if (x.ok) setPwd({ current: '', next: '' }) }} className="btn-brass px-5">Changer</button>
          </div>
        </Section>
      )}
    </div>
  )
}
