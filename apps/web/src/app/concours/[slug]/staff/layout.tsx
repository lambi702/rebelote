'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { authClient } from '@/lib/auth-client'
import { useLive } from '@/lib/useLive'
import { Header, api, useToast } from '@/components/ui'
import { StaffProvider, type StaffUser } from '@/components/staff/StaffContext'
import { CLink, useConcours } from '@/components/ConcoursContext'

const NAV: Array<{ href: string; label: string; admin?: boolean }> = [
  { href: '/staff', label: 'Tableau de bord' },
  { href: '/staff/tour', label: 'Tour' },
  { href: '/staff/parties', label: 'Parties' },
  { href: '/staff/doublettes', label: 'Doublettes' },
  { href: '/staff/tableaux', label: 'Tableaux' },
  { href: '/staff/config', label: 'Config', admin: true },
  { href: '/staff/comptes', label: 'Comptes', admin: true },
]

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const { data, live, stale } = useLive()
  const toast = useToast()
  const concours = useConcours()
  const pathname = usePathname().slice(concours.path().length) || '/'
  const [staff, setStaff] = useState<StaffUser | null | undefined>(undefined)

  useEffect(() => {
    api<StaffUser>(concours.api('/staff/me')).then((r) => setStaff(r.ok ? r.data : null))
  }, [concours.slug]) // eslint-disable-line react-hooks/exhaustive-deps

  const logout = async () => {
    if (staff?.kind === 'pin') await api(concours.api('/referee/logout'), 'POST')
    else await authClient.signOut()
    setStaff(null)
  }

  if (staff === undefined) return <div className="flex min-h-screen items-center justify-center text-rb-paper/50">Chargement…</div>
  if (staff === null) return <><Header data={data} live={live} stale={stale} compact /><StaffLogin onLogged={setStaff} /></>

  return (
    <StaffProvider staff={staff} live={data} toast={toast.show}>
      {toast.node}
      <Header data={data} live={live} stale={stale} compact right={
        <button onClick={logout} className="text-[11px] text-rb-paper/50 underline" title="Se déconnecter">{staff.name} · {staff.tournamentRole === 'OWNER' ? 'propriétaire' : staff.role === 'admin' ? 'co-orga' : 'arbitre'}</button>
      } />
      <nav className="no-print sticky top-[66px] z-20 border-b border-white/10 bg-rb-felt/95 backdrop-blur">
        <div className="no-scrollbar mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3 py-2">
          {NAV.filter((n) => !n.admin || staff.role === 'admin').map((n) => {
            const on = n.href === '/staff' ? pathname === '/staff' : pathname.startsWith(n.href)
            return <CLink key={n.href} href={n.href} className={`chip shrink-0 ${on ? 'chip-on' : ''}`}>{n.label}</CLink>
          })}
          <CLink href="/qrcodes" className="chip shrink-0">QR & PIN</CLink>
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-4 pb-20 pt-5">{children}</main>
    </StaffProvider>
  )
}

function StaffLogin({ onLogged }: { onLogged: (s: StaffUser) => void }) {
  const concours = useConcours()
  const { data: session } = authClient.useSession()
  const [mode, setMode] = useState<'referee' | 'account'>('account')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [next, setNext] = useState(concours.path('/staff'))
  useEffect(() => setNext(window.location.pathname), [])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await api<StaffUser>(concours.api('/referee/login'), 'POST', { name: a, pin: b })
    setBusy(false)
    if (res.ok) onLogged({ ...res.data, role: 'referee', kind: 'pin', tournamentRole: 'REFEREE' })
    else setError(res.data.error ?? 'Erreur')
  }
  return (
    <main className="flex min-h-[80vh] items-center justify-center px-4">
      <div className="card-paper w-full max-w-sm space-y-4 p-6">
        <div>
          <p className="font-display text-3xl">Le comptoir</p>
          <p className="text-sm text-rb-ink/60">Organisation et arbitres de « {concours.name} ». Les accès arbitres sont créés par un organisateur.</p>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-rb-ink/[0.06] p-1">
          {(['account', 'referee'] as const).map((m) => (
            <button type="button" key={m} onClick={() => { setMode(m); setA(''); setB(''); setError('') }}
              className={`rounded-md py-2 text-sm font-bold ${mode === m ? 'bg-white shadow' : 'text-rb-ink/55'}`}>
              {m === 'account' ? 'Mon compte' : 'Arbitre (PIN)'}
            </button>
          ))}
        </div>
        {mode === 'account' ? (
          session?.user ? (
            <div className="space-y-3 text-sm">
              <p>Connecté en tant que <b>{session.user.name}</b>, mais ce compte n’a pas de rôle sur ce concours.</p>
              <p className="text-rb-ink/60">Demande à l’organisateur de t’ajouter (par ton pseudo) dans « Comptes ».</p>
              <Link href="/mes-concours" className="btn-ink flex w-full">Mes concours</Link>
            </div>
          ) : (
            <Link href={`/connexion?next=${encodeURIComponent(next)}`} className="btn-brass flex w-full">Se connecter</Link>
          )
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label-ink">Ton nom</label>
              <input value={a} onChange={(e) => setA(e.target.value)} autoComplete="username" className="input-ink" />
            </div>
            <div>
              <label className="label-ink">PIN</label>
              <input value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, '').slice(0, 4))} type="password"
                inputMode="numeric" autoComplete="current-password" className="input-ink" />
            </div>
            {error && <p className="text-sm font-bold text-rb-red">{error}</p>}
            <button disabled={!a || !b || busy} className="btn-brass w-full">Entrer</button>
          </form>
        )}
        <p className="text-center text-xs text-rb-ink/45"><CLink href="/" className="underline">← Retour au concours</CLink></p>
      </div>
    </main>
  )
}
