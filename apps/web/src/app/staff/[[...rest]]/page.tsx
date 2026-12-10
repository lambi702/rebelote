import { redirectLegacy } from '@/lib/legacy'

export const dynamic = 'force-dynamic'

/** v1 : /staff/* → /concours/{slug}/staff/* */
export default async function LegacyStaff({ params }: { params: { rest?: string[] } }) {
  const rest = (params.rest ?? []).filter((x) => /^[a-z-]+$/.test(x)).join('/')
  return redirectLegacy(`/staff${rest ? `/${rest}` : ''}`, 'staff')
}
