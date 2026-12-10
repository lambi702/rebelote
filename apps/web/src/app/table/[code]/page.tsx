import type { Metadata, Viewport } from 'next'
import { TABLE_CODE_RE } from '@rebelote/shared'
import { prisma } from '@/lib/prisma'
import { TableApp } from './TableApp'

export const dynamic = 'force-dynamic'

export const viewport: Viewport = {
  themeColor: '#0d3b2e',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

async function hostOf(code: string) {
  if (!TABLE_CODE_RE.test(code)) return null
  const g = await prisma.game.findUnique({ where: { code }, select: { hostId: true, seats: { select: { userId: true, guestId: true, guestName: true } } } })
  if (!g) return null
  const id = g.hostId.slice(2)
  const seat = g.seats.find((s) => s.userId === id || s.guestId === id)
  return { hostName: seat?.guestName ?? null }
}

export async function generateMetadata({ params }: { params: { code: string } }): Promise<Metadata> {
  const info = await hostOf(params.code.toLowerCase())
  const title = info?.hostName ? `${info.hostName} t’invite à la belote` : 'Une table de belote'
  return {
    title: `${title} — La Rebelote`,
    description: 'Tape ton prénom et assieds-toi : pas besoin de compte.',
    robots: { index: false },
    openGraph: { title, description: 'Tape ton prénom et assieds-toi : pas besoin de compte.' },
  }
}

export default async function TablePage({ params }: { params: { code: string } }) {
  const code = params.code.toLowerCase()
  const info = await hostOf(code)
  return <TableApp code={code} exists={Boolean(info)} hostName={info?.hostName ?? null} />
}
