import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { prisma } from './prisma'
import { getSessionUser } from './accounts'

/**
 * Anciennes URL v1 (/staff…, /ecran, /qrcodes, /t/{n}) : redirigent vers le
 * concours le plus récent dont l'utilisateur connecté est staff, sinon vers le
 * seul concours existant s'il n'y en a qu'un, sinon vers « Mes concours »
 * (staff) ou l'annuaire (public). Ne plante jamais.
 */
export async function redirectLegacy(suffix: string, audience: 'staff' | 'public'): Promise<never> {
  const user = await getSessionUser(headers()).catch(() => null)
  if (user) {
    const role = await prisma.tournamentRole.findFirst({ where: { userId: user.id }, orderBy: { tournament: { createdAt: 'desc' } }, select: { tournament: { select: { slug: true } } } })
    if (role) redirect(`/concours/${role.tournament.slug}${suffix}`)
  }
  const few = await prisma.tournament.findMany({ take: 2, select: { slug: true } })
  if (few.length === 1) redirect(`/concours/${few[0].slug}${suffix}`)
  redirect(audience === 'staff' ? (user ? '/mes-concours' : '/connexion?next=/mes-concours') : '/concours')
}
