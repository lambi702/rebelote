import Link from 'next/link'
import { SiteHeader } from '@/components/SiteHeader'

export const metadata = { title: 'Confidentialité — La Rebelote' }

/** Politique de confidentialité minimale (Phase 0). À faire relire avant une ouverture large. */
export default function Privacy() {
  return (
    <>
      <SiteHeader subtitle="Confidentialité" />
      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-16 pt-6 text-sm leading-relaxed text-rb-paper/85">
        <h1 className="font-display text-3xl text-rb-paper">Confidentialité</h1>
        <p><b>Ce qu’on garde.</b> Pour un compte : email, pseudo, nom affiché, région si tu la donnes, date d’acceptation de l’âge minimum, sessions de connexion (date, adresse IP, navigateur), et tes rôles sur les concours. Pour une doublette sans compte : le nom de la doublette, les prénoms des joueurs s’ils sont saisis, et les scores.</p>
        <p><b>Pourquoi.</b> Faire fonctionner les concours (inscriptions, scores, classements) et sécuriser les comptes. Pas de publicité, pas de revente, pas de traceur tiers. Le seul cookie posé est celui de la session.</p>
        <p><b>Âge minimum.</b> 16 ans pour créer un compte.</p>
        <p><b>Tes droits.</b> Depuis <Link href="/compte" className="underline">Mon compte</Link> : export de tes données (JSON) et suppression de ton compte. La suppression anonymise ton profil (« Joueur supprimé ») : les résultats des concours restent pour les autres participants.</p>
        <p><b>Argent.</b> La plateforme ne gère aucun paiement : la cagnotte affichée est un calcul, l’organisateur encaisse et paie lui-même.</p>
      </main>
    </>
  )
}
