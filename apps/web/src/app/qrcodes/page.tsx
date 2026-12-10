import { redirectLegacy } from '@/lib/legacy'

export const dynamic = 'force-dynamic'

/** v1 : /qrcodes → /concours/{slug}/qrcodes */
export default async function LegacyQr() {
  return redirectLegacy('/qrcodes', 'staff')
}
