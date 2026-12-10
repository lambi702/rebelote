'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useLive } from '@/lib/useLive'
import { Header, api, useToast } from '@/components/ui'
import { StaffProvider, type StaffUser } from '@/components/staff/StaffContext'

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
  const pathname = usePathname()
  const [staff, setStaff] = useState<StaffUser | null | undefined>(undefined)

  useEffect(() => {
    api<StaffUser>('/api/staff/me').then((r) => setStaff(r.ok ? r.data : null))
  }, [])

  const logout = async () => {
    await api(staff?.role === 'admin' ? '/api/admin/logout' : '/api/referee/logout', 'POST')
    setStaff(null)
  }

  if (staff === undefined) return <div className="flex min-h-screen items-center justify-center text-rb-paper/50">Chargement…</div>
  if (staff === null) return <><Header data={data} live={live} stale={stale} compact /><StaffLogin onLogged={setStaff} /></>

  return (
    <StaffProvider staff={staff} live={data} toast={toast.show}>
      {toast.node}
      <Header data={data} live={live} stale={stale} compact right={
        <button onClick={logout} className="text-[11px] text-rb-paper/50 underline" title="Se déconnecter">{staff.name} · {staff.role === 'admin' ? 'orga' : 'arbitre'}</button>
      } />
      <nav className="no-print sticky top-[66px] z-20 border-b border-white/10 bg-rb-felt/95 backdrop-blur">
        <div className="no-scrollbar mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3 py-2">
          {NAV.filter((n) => !n.admin || staff.role === 'admin').map((n) => {
            const on = n.href === '/staff' ? pathname === '/staff' : pathname.startsWith(n.href)
            return <Link key={n.href} href={n.href} className={`chip shrink-0 ${on ? 'chip-on' : ''}`}>{n.label}</Link>
          })}
          <Link href="/qrcodes" className="chip shrink-0">QR & PIN</Link>
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-4 pb-20 pt-5">{children}</main>
    </StaffProvider>
  )
}

function StaffLogin({ onLogged }: { onLogged: (s: StaffUser) => void }) {
  const [mode, setMode] = useState<'referee' | 'admin'>('referee')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = mode === 'admin'
      ? await api<StaffUser>('/api/admin/login', 'POST', { email: a, password: b })
      : await api<StaffUser>('/api/referee/login', 'POST', { name: a, pin: b })
    setBusy(false)
    if (res.ok) onLogged(res.data)
    else setError(res.data.error ?? 'Erreur')
  }
  return (
    <main className="flex min-h-[80vh] items-center justify-center px-4">
      <form onSubmit={submit} className="card-paper w-full max-w-sm space-y-4 p-6">
        <div>
          <p className="font-display text-3xl">Le comptoir</p>
          <p className="text-sm text-rb-ink/60">Organisation et arbitres. Les accès sont créés par un organisateur.</p>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-rb-ink/[0.06] p-1">
          {(['referee', 'admin'] as const).map((m) => (
            <button type="button" key={m} onClick={() => { setMode(m); setA(''); setB(''); setError('') }}
              className={`rounded-md py-2 text-sm font-bold ${mode === m ? 'bg-white shadow' : 'text-rb-ink/55'}`}>
              {m === 'admin' ? 'Organisateur' : 'Arbitre'}
            </button>
          ))}
        </div>
        <div>
          <label className="label-ink">{mode === 'admin' ? 'Email' : 'Ton nom'}</label>
          <input value={a} onChange={(e) => setA(e.target.value)} autoComplete="username" type={mode === 'admin' ? 'email' : 'text'} className="input-ink" />
        </div>
        <div>
          <label className="label-ink">{mode === 'admin' ? 'Mot de passe' : 'PIN'}</label>
          <input value={b} onChange={(e) => setB(mode === 'admin' ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 4))} type="password"
            inputMode={mode === 'admin' ? 'text' : 'numeric'} autoComplete="current-password" className="input-ink" />
        </div>
        {error && <p className="text-sm font-bold text-rb-red">{error}</p>}
        <button disabled={!a || !b || busy} className="btn-brass w-full">Entrer</button>
        <p className="text-center text-xs text-rb-ink/45"><Link href="/" className="underline">← Retour au public</Link></p>
      </form>
    </main>
  )
}
