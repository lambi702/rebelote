'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { authClient } from '@/lib/auth-client'
import { SiteHeader } from '@/components/SiteHeader'
import { api } from '@/components/ui'

type Features = { email: boolean; magicLink: boolean; google: boolean; apple: boolean }

export default function Page() {
  return <Suspense><Connexion /></Suspense>
}

/**
 * Connexion / création de compte. Email + mot de passe toujours ; lien
 * magique, Google et Apple seulement s'ils sont configurés (/api/features).
 * Création : pseudo unique, nom affiché, région facultative, case « 16 ans ».
 */
function Connexion() {
  const router = useRouter()
  const params = useSearchParams()
  const nextRaw = params.get('next') ?? '/mes-concours'
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/mes-concours'
  const [mode, setMode] = useState<'login' | 'signup'>(params.get('mode') === 'inscription' ? 'signup' : 'login')
  const [f, setF] = useState<Features | null>(null)
  const [form, setForm] = useState({ email: '', password: '', name: '', username: '', region: '', age: false })
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { api<Features>('/api/features').then((r) => r.ok && setF(r.data)) }, [])
  const set = (k: keyof typeof form, v: string | boolean) => setForm({ ...form, [k]: v })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(''); setInfo('')
    const res = mode === 'login'
      ? await authClient.signIn.email({ email: form.email.trim(), password: form.password })
      : await authClient.signUp.email({
          email: form.email.trim(), password: form.password, name: form.name.trim(),
          username: form.username.trim(), region: form.region.trim() || undefined,
          // Vérifié côté serveur (hook Better Auth) : refus sans la case.
          ageConfirmed: form.age,
        } as Parameters<typeof authClient.signUp.email>[0])
    setBusy(false)
    if (res.error) setError(translate(res.error.message ?? res.error.code ?? 'Erreur'))
    else router.push(next)
  }
  const magic = async () => {
    if (!form.email) return setError('Entre ton email')
    setBusy(true); setError('')
    const res = await authClient.signIn.magicLink({ email: form.email.trim(), callbackURL: next })
    setBusy(false)
    if (res.error) setError(translate(res.error.message ?? 'Erreur'))
    else setInfo('Lien envoyé ! Ouvre ta boîte mail sur cet appareil.')
  }
  const social = async (provider: 'google' | 'apple') => {
    if (mode === 'signup' && !form.age) return setError('Coche « j’ai au moins 16 ans » pour continuer.')
    await authClient.signIn.social({ provider, callbackURL: next })
  }

  return (
    <>
      <SiteHeader />
      <main className="flex justify-center px-4 py-8">
        <div className="card-paper w-full max-w-sm space-y-4 p-6">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-rb-ink/[0.06] p-1">
            {(['login', 'signup'] as const).map((m) => (
              <button key={m} type="button" onClick={() => { setMode(m); setError('') }} className={`rounded-md py-2 text-sm font-bold ${mode === m ? 'bg-white shadow' : 'text-rb-ink/55'}`}>
                {m === 'login' ? 'Connexion' : 'Créer un compte'}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="space-y-3">
            {mode === 'signup' && <>
              <label className="block"><span className="label-ink">Pseudo (unique)</span><input value={form.username} onChange={(e) => set('username', e.target.value)} className="input-ink" autoCapitalize="none" maxLength={24} required placeholder="ex. dede-du-comptoir" /></label>
              <label className="block"><span className="label-ink">Nom affiché</span><input value={form.name} onChange={(e) => set('name', e.target.value)} className="input-ink" maxLength={40} required /></label>
              <label className="block"><span className="label-ink">Région (facultatif)</span><input value={form.region} onChange={(e) => set('region', e.target.value)} className="input-ink" maxLength={60} placeholder="Liège, Hainaut…" /></label>
            </>}
            <label className="block"><span className="label-ink">Email</span><input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} className="input-ink" autoComplete="email" required /></label>
            <label className="block"><span className="label-ink">Mot de passe{mode === 'signup' ? ' (8 caractères min.)' : ''}</span><input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} className="input-ink" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} required /></label>
            {mode === 'signup' && (
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.age} onChange={(e) => set('age', e.target.checked)} className="mt-1" /> <span>J’ai au moins 16 ans.</span></label>
            )}
            {error && <p className="text-sm font-bold text-rb-red">{error}</p>}
            {info && <p className="text-sm font-bold text-green-800">{info}</p>}
            <button disabled={busy || (mode === 'signup' && !form.age)} className="btn-brass w-full">{mode === 'login' ? 'Se connecter' : 'Créer mon compte'}</button>
          </form>
          {f?.magicLink && mode === 'login' && <button onClick={magic} disabled={busy} className="btn-ink w-full">Recevoir un lien de connexion par email</button>}
          {(f?.google || f?.apple) && (
            <div className="space-y-2 border-t border-rb-ink/10 pt-3">
              {f.google && <button onClick={() => social('google')} className="btn-ink w-full">Continuer avec Google</button>}
              {f.apple && <button onClick={() => social('apple')} className="btn-ink w-full">Continuer avec Apple</button>}
              {mode === 'signup' && <p className="text-xs text-rb-ink/50">Avec Google ou Apple aussi, la case « 16 ans » est requise.</p>}
            </div>
          )}
          <p className="text-center text-xs text-rb-ink/45">Les doublettes n’ont pas besoin de compte : leur code PIN suffit. <Link href="/confidentialite" className="underline">Confidentialité</Link></p>
        </div>
      </main>
    </>
  )
}

function translate(msg: string) {
  const m = msg.toLowerCase()
  if (m.includes('invalid email or password')) return 'Email ou mot de passe incorrect'
  if (m.includes('already exists') || m.includes('already taken')) return m.includes('username') ? 'Ce pseudo est déjà pris' : 'Un compte existe déjà avec cet email'
  if (m.includes('password too short')) return 'Mot de passe trop court (8 caractères min.)'
  if (m.includes('username is invalid') || m.includes('username')) return 'Pseudo invalide : 3 à 24 caractères (lettres, chiffres, . _ -)'
  if (m.includes('too many')) return 'Trop d’essais, réessaie dans une minute'
  return msg
}
