import { prisma } from './prisma'
import { shortId } from './auth'

/** Anonymisation d'un compte (suppression RGPD), voir /api/me/delete. */
export async function anonymizeUser(userId: string) {
  const tag = shortId(8)
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { userId } }),
    prisma.account.deleteMany({ where: { userId } }),
    prisma.tournamentRole.deleteMany({ where: { userId } }),
    // Parties en ligne : le siège reste (relecture), le nom affiché disparaît.
    prisma.gameSeat.updateMany({ where: { userId }, data: { guestName: 'Joueur supprimé' } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        name: 'Joueur supprimé', email: `supprime-${tag}@deleted.invalid`, emailVerified: false, image: null,
        username: `supprime-${tag}`, displayUsername: null, region: null, deletedAt: new Date(),
      },
    }),
  ])
}
