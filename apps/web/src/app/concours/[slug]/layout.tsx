import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { ConcoursProvider } from '@/components/ConcoursContext'

export const dynamic = 'force-dynamic'

const load = (slug: string) => prisma.tournament.findUnique({ where: { slug }, select: { id: true, slug: true, name: true, visibility: true, venueName: true } })

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const t = await load(params.slug)
  if (!t) return { title: 'Concours introuvable — La Rebelote' }
  return {
    title: `${t.name}${t.venueName ? ` · ${t.venueName}` : ''} — La Rebelote`,
    robots: t.visibility === 'PUBLIC' ? undefined : { index: false, follow: false },
  }
}

/** Tout ce qui est sous /concours/{slug} connaît son concours (API, liens, live). */
export default async function ConcoursLayout({ params, children }: { params: { slug: string }; children: React.ReactNode }) {
  const t = await load(params.slug)
  if (!t) notFound()
  return <ConcoursProvider concours={{ id: t.id, slug: t.slug, name: t.name, visibility: t.visibility }}>{children}</ConcoursProvider>
}
