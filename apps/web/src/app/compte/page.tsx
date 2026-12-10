'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth-client'
import { SiteHeader } from '@/components/SiteHeader'
import { api, Spinner, useToast } from '@/components/ui'

type Me = { id: string; name: string; email: string; emailVerified: boolean; username: string | null; region: string | null; providers: string[]; features: { email: boolean } }

/** Mon compte : profil minimal, mot de passe, export RGPD, suppression (anonymisation). */
export default function AccountPage() {
  const router = useRouter()
  const toast = useToast()
  const [me, setMe] = useState<Me | null | 'out'>(null)
  const [p, setP] = useState({ name: '', username: '', region: '' })
  const [pwd, setPwd] = useState({ current: '', next: '' })
  const load = async () => {
    const r = await api<Me>('/api/me')
    if (!r.ok) return setMe('out')
    setMe(r.data)
    setP({ name: r.data.name, username: r.data.username ?? '', region: r.data.region ?? '' })
  }
  useEffect(() => { load() }, [])
  useEffect(() => { if (me === 'out') router.replace('/connexion?next=/compte') }, [me, router])
  if (!me || me === 'out') return <><SiteHeader /><Spinner /></>

  const saveProfile = async () => {
    const r = await api('/api/me', 'PATCH', p)
    if (r.ok) { toast.show('Profil enregistré'); load() } else toast.show(r.data.error ?? 'Erreur', 'error')
  }
  const changePwd = async () => {
    const r = await authClient.changePassword({ currentPassword: pwd.current, newPassword: pwd.next, revokeOtherSessions: true })
    if (r.error) toast.show(r.error.message?.toLowerCase().includes('invalid') ? 'Mot de passe actuel incorrect' : (r.error.message ?? 'Erreur'), 'error')
    else { toast.show('Mot de passe changé'); setPwd({ current: '', next: '' }) }
  }
  const resend = async () => {
    const r = await authClient.sendVerificationEmail({ email: me.email, callbackURL: '/compte' })
    toast.show(r.error ? (r.error.message ?? 'Erreur') : 'Email de vérification envoyé', r.error ? 'error' : 'ok')
  }
  const del = async () => {
    const v = prompt('Supprimer ton compte ? Ton nom, ton email et ton pseudo seront effacés ; les concours que tu as organisés restent visibles (organisateur « Joueur supprimé »).\n\nTape SUPPRIMER pour confirmer.')
    if (v?.trim() !== 'SUPPRIMER') return
    const r = await api('/api/me/delete', 'POST', { confirm: 'SUPPRIMER' })
    if (r.ok) { await authClient.signOut().catch(() => null); router.replace('/') } else toast.show(r.data.error ?? 'Erreur', 'error')
  }

  return (
    <>
      <SiteHeader subtitle="Mon compte" />
      {toast.node}
      <main className="mx-auto max-w-xl space-y-6 px-4 pb-16 pt-6">
        <section className="card-paper space-y-3 p-5">
          <p className="font-display text-2xl">Profil</p>
          <p className="text-sm text-rb-ink/60">{me.email} · {me.emailVerified ? 'email vérifié' : 'email non vérifié'}
            {!me.emailVerified && me.features.email && <> · <button onClick={resend} className="underline">renvoyer la vérification</button></>}
          </p>
          {!me.emailVerified && <p className="text-xs text-rb-ink/50">Un email vérifié est nécessaire pour publier un concours dans l’annuaire.{me.features.email ? '' : ' (L’envoi d’email n’est pas encore configuré sur ce serveur.)'}</p>}
          <label className="block"><span className="label-ink">Pseudo</span><input value={p.username} onChange={(e) => setP({ ...p, username: e.target.value })} className="input-ink" maxLength={24} autoCapitalize="none" /></label>
          <label className="block"><span className="label-ink">Nom affiché</span><input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} className="input-ink" maxLength={40} /></label>
          <label className="block"><span className="label-ink">Région (facultatif)</span><input value={p.region} onChange={(e) => setP({ ...p, region: e.target.value })} className="input-ink" maxLength={60} /></label>
          <div className="flex gap-2">
            <button onClick={saveProfile} className="btn-brass flex-1">Enregistrer</button>
            {me.username && <Link href={`/joueur/${me.username.toLowerCase()}`} className="btn-ink flex-1">Mon profil public</Link>}
          </div>
        </section>

        {me.providers.includes('credential') && (
          <section className="card-paper space-y-3 p-5">
            <p className="font-display text-2xl">Mot de passe</p>
            <input type="password" value={pwd.current} onChange={(e) => setPwd({ ...pwd, current: e.target.value })} placeholder="Actuel" className="input-ink" autoComplete="current-password" />
            <input type="password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} placeholder="Nouveau (8 caractères min.)" className="input-ink" autoComplete="new-password" />
            <button disabled={!pwd.current || pwd.next.length < 8} onClick={changePwd} className="btn-brass w-full">Changer</button>
          </section>
        )}

        <section className="card-felt space-y-3 p-5">
          <p className="font-display text-2xl">Mes données</p>
          <p className="text-sm text-rb-paper/70">Télécharge tout ce que La Rebelote sait de toi (profil, connexions, rôles sur les concours), au format JSON.</p>
          <a href="/api/me/export" className="btn-ghost flex">Exporter mes données</a>
          <button onClick={async () => { await authClient.signOut(); router.replace('/') }} className="btn-ghost w-full">Se déconnecter</button>
          <button onClick={del} className="btn-red w-full">Supprimer mon compte</button>
          <p className="text-xs text-rb-paper/45">Suppression = anonymisation immédiate et définitive. <Link href="/confidentialite" className="underline">Confidentialité</Link></p>
        </section>
      </main>
    </>
  )
}
