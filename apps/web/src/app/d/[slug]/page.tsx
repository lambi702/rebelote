import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { ConcoursProvider } from '@/components/ConcoursContext'
import TeamPage from './TeamPage'

export const dynamic = 'force-dynamic'

/**
 * Page d'une doublette (QR imprimé /d/{slug}) : l'URL ne change pas en v2,
 * le concours est retrouvé depuis la doublette (slug déjà unique).
 */
export default async function Page({ params }: { params: { slug: string } }) {
  const team = await prisma.team.findUnique({
    where: { slug: params.slug },
    select: { tournament: { select: { id: true, slug: true, name: true, visibility: true } } },
  })
  if (!team) notFound()
  return (
    <ConcoursProvider concours={team.tournament}>
      <TeamPage params={params} />
    </ConcoursProvider>
  )
}
