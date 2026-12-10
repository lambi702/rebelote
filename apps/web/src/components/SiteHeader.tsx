'use client'

import Link from 'next/link'
import { authClient } from '@/lib/auth-client'

/** En-tête bois des pages « plateforme » (hors d'un concours). */
export function SiteHeader({ title = 'La Rebelote', subtitle }: { title?: string; subtitle?: string }) {
  const { data: session, isPending } = authClient.useSession()
  return (
    <header className="sticky top-0 z-30 no-print">
      <div className="wood-band">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2.5">
          <Link href="/" className="min-w-0 flex-1">
            <p className="font-display truncate text-2xl leading-tight text-rb-paper">{title}</p>
            <p className="truncate text-xs text-rb-paper/60">{subtitle ?? 'Belote entre amis et concours en bar ♠♥♦♣'}</p>
          </Link>
          <nav className="flex shrink-0 items-center gap-3 text-sm text-rb-paper/70">
            <Link href="/concours" className="hover:text-rb-paper">Concours</Link>
            {!isPending && (session?.user
              ? <Link href="/mes-concours" className="hover:text-rb-paper">Mes concours</Link>
              : <Link href="/connexion" className="hover:text-rb-paper">Connexion</Link>)}
            {session?.user && <Link href="/compte" className="hover:text-rb-paper" title="Mon compte">◉</Link>}
          </nav>
        </div>
      </div>
      <div className="brass-rule" />
    </header>
  )
}
