'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api, Empty, Spinner } from '@/components/ui'
import { useStaff } from '@/components/staff/StaffContext'
import { useConcours } from '@/components/ConcoursContext'
import { Section } from '@/components/staff/widgets'

type Role = { id: string; role: 'OWNER' | 'CO_ORGANIZER' | 'REFEREE'; userId: string; name: string; username: string | null; me: boolean }
type Referee = { id: string; name: string }
type Secret = { who: string; label: string; value: string }

const ROLE_LABEL: Record<Role['role'], string> = { OWNER: 'Propriétaire', CO_ORGANIZER: 'Co-organisateur', REFEREE: 'Arbitre (compte)' }

/**
 * Accès au concours. Deux sortes de staff :
 * - des COMPTES (pseudo) avec un rôle : co-organisateur ou arbitre ;
 * - des ARBITRES SANS COMPTE (nom + PIN 4 chiffres) propres à ce concours.
 * Seul un organisateur crée des accès arbitres (jamais d'auto-création).
 */
export default function AccountsPage() {
  const { isAdmin, act, staff } = useStaff()
  const concours = useConcours()
  const [roles, setRoles] = useState<Role[] | null>(null)
  const [refs, setRefs] = useState<Referee[] | null>(null)
  const [secret, setSecret] = useState<Secret | null>(null)
  const [refName, setRefName] = useState('')
  const [add, setAdd] = useState<{ username: string; role: 'CO_ORGANIZER' | 'REFEREE' }>({ username: '', role: 'REFEREE' })
  const isOwner = staff.tournamentRole === 'OWNER'

  const load = useCallback(async () => {
    const [a, r] = await Promise.all([api<Role[]>(concours.api('/roles')), api<Referee[]>(concours.api('/referees'))])
    if (a.ok) setRoles(a.data)
    if (r.ok) setRefs(r.data)
  }, [concours.slug]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isAdmin) load() }, [isAdmin, load])

  if (!isAdmin) return <Empty icon="♠" title="Réservé aux organisateurs" />
  if (!roles || !refs) return <Spinner />

  const addRef = async () => {
    const r = await act('/referees', 'POST', { name: refName })
    if (r.ok) { setSecret({ who: String(r.data.name), label: 'Code arbitre', value: String(r.data.pin) }); setRefName(''); load() }
  }
  const addRole = async () => {
    const r = await act('/roles', 'POST', add, 'Accès ajouté')
    if (r.ok) { setAdd({ ...add, username: '' }); load() }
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

      <Section title="Arbitres sans compte" right={<span className="text-sm text-rb-paper/60">nom + code à 4 chiffres</span>}>
        <p className="text-sm text-rb-paper/70">Un arbitre suit les parties, tranche les litiges, inscrit des doublettes et gère le chrono. Il ne génère pas les tours et ne touche pas à la config. Ces accès ne valent que pour ce concours.</p>
        <div className="flex gap-2">
          <input value={refName} onChange={(e) => setRefName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && refName.trim() && addRef()} placeholder="Prénom de l’arbitre" className="input" maxLength={30} />
          <button onClick={addRef} disabled={!refName.trim()} className="btn-brass shrink-0 px-5">Créer</button>
        </div>
        <ul className="space-y-2">
          {refs.length === 0 && <li className="text-sm text-rb-paper/50">Aucun arbitre pour l’instant.</li>}
          {refs.map((r) => (
            <li key={r.id} className="card-paper flex items-center gap-3 px-3 py-2">
              <span className="flex-1 font-semibold">{r.name}</span>
              <button onClick={async () => { const x = await act(`/referees/${r.id}`, 'PATCH'); if (x.ok) setSecret({ who: r.name, label: 'Nouveau code arbitre', value: String(x.data.pin) }) }} className="btn-ink px-3 py-1.5 text-xs">Nouveau code</button>
              <button onClick={async () => { if (confirm(`Supprimer l’arbitre ${r.name} ?`)) { await act(`/referees/${r.id}`, 'DELETE', undefined, 'Arbitre supprimé'); load() } }} className="px-2 text-xs text-rb-red underline">Supprimer</button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Comptes avec un rôle">
        <ul className="space-y-2">
          {roles.map((r) => (
            <li key={r.id} className="card-paper flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.name}{r.me ? ' (vous)' : ''}</p>
                <p className="truncate text-xs text-rb-ink/55">{r.username ? `@${r.username} · ` : ''}{ROLE_LABEL[r.role]}</p>
              </div>
              {r.role !== 'OWNER' && (isOwner || r.role === 'REFEREE' || r.me) && (
                <button onClick={async () => { if (confirm(`Retirer l’accès de ${r.name} ?`)) { await act(`/roles/${r.id}`, 'DELETE', undefined, 'Accès retiré'); load() } }} className="px-2 text-xs text-rb-red underline">Retirer</button>
              )}
            </li>
          ))}
        </ul>
        <div className="card-felt grid gap-2 p-4 sm:grid-cols-[1fr_auto_auto]">
          <input value={add.username} onChange={(e) => setAdd({ ...add, username: e.target.value })} placeholder="Pseudo du compte (ex. dede)" className="input" maxLength={25} autoCapitalize="none" />
          <div className="flex gap-1">
            <button type="button" onClick={() => setAdd({ ...add, role: 'REFEREE' })} className={`chip ${add.role === 'REFEREE' ? 'chip-on' : ''}`}>Arbitre</button>
            {isOwner && <button type="button" onClick={() => setAdd({ ...add, role: 'CO_ORGANIZER' })} className={`chip ${add.role === 'CO_ORGANIZER' ? 'chip-on' : ''}`}>Co-organisateur</button>}
          </div>
          <button onClick={addRole} disabled={!add.username.trim()} className="btn-brass px-5">Ajouter</button>
        </div>
        <p className="text-xs text-rb-paper/50">La personne doit d’abord <Link href="/connexion" className="underline">créer son compte</Link> et te donner son pseudo.{isOwner ? '' : ' Seul le propriétaire ajoute des co-organisateurs.'}</p>
      </Section>

      <Section title="Mon compte">
        <p className="text-sm text-rb-paper/70">Mot de passe, pseudo, export et suppression de compte : <Link href="/compte" className="underline">page Mon compte</Link>.</p>
      </Section>
    </div>
  )
}
