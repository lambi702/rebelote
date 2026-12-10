'use client'

import { createContext, useContext } from 'react'
import Link from 'next/link'

/**
 * Concours courant côté client (v2 multi-tenant). Fourni par
 * /concours/[slug]/layout.tsx et /d/[slug] ; tous les appels API et liens
 * internes du concours passent par lui.
 */
export type ConcoursInfo = { id: string; slug: string; name: string; visibility: 'PUBLIC' | 'UNLISTED' | 'PRIVATE' }
type Ctx = ConcoursInfo & {
  /** /concours/{slug}{path} */
  path: (p?: string) => string
  /** /api/concours/{slug}{path} */
  api: (p?: string) => string
}

const ConcoursCtx = createContext<Ctx | null>(null)

export function ConcoursProvider({ concours, children }: { concours: ConcoursInfo; children: React.ReactNode }) {
  const root = `/concours/${concours.slug}`
  const value: Ctx = {
    ...concours,
    path: (p = '') => (p === '/' ? root : `${root}${p}`),
    api: (p = '') => `/api/concours/${concours.slug}${p}`,
  }
  return <ConcoursCtx.Provider value={value}>{children}</ConcoursCtx.Provider>
}

export function useConcours(): Ctx {
  const c = useContext(ConcoursCtx)
  if (!c) throw new Error('useConcours hors ConcoursProvider')
  return c
}

export function useConcoursMaybe(): Ctx | null {
  return useContext(ConcoursCtx)
}

/** Lien relatif au concours courant : href="/staff/tour" → /concours/{slug}/staff/tour ("/" = page du concours). */
export function CLink({ href, ...rest }: React.ComponentProps<typeof Link> & { href: string }) {
  const c = useConcours()
  return <Link href={c.path(href)} {...rest} />
}
