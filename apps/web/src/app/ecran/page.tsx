import { redirectLegacy } from '@/lib/legacy'

export const dynamic = 'force-dynamic'

/** v1 : /ecran → /concours/{slug}/ecran */
export default async function LegacyScreen() {
  return redirectLegacy('/ecran', 'public')
}
