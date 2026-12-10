import { redirectLegacy } from '@/lib/legacy'

export const dynamic = 'force-dynamic'

/** v1 : chevalet de table /t/{n} → /concours/{slug}/t/{n} */
export default async function LegacyTable({ params }: { params: { n: string } }) {
  return redirectLegacy(`/t/${encodeURIComponent(params.n)}`, 'public')
}
