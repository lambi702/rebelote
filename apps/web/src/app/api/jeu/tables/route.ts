import { NextResponse, type NextRequest } from 'next/server'
import { randomBytes, randomInt } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { DEFAULT_RULES, type Rules } from '@rebelote/engine'
import { TABLE_CODE_ALPHABET } from '@rebelote/shared'
import { prisma } from '@/lib/prisma'
import { jsonError, readJson } from '@/lib/api-helpers'
import { getPlayer, rateLimited } from '@/lib/game-identity'

export const dynamic = 'force-dynamic'

const newCode = () => Array.from({ length: 6 }, () => TABLE_CODE_ALPHABET[randomInt(TABLE_CODE_ALPHABET.length)]).join('')

/**
 * « Jouer avec des amis » : crée une table privée (salle d'attente) et assoit
 * son créateur au siège 0. Ensuite, tout passe par le serveur de jeu (WS).
 */
export async function POST(req: NextRequest) {
  const player = await getPlayer(req)
  if (!player) return jsonError('Dis-nous d’abord ton prénom.', 401)
  if (rateLimited(req, 'table', 40, 60 * 60_000)) return jsonError('Beaucoup de tables créées d’un coup : réessaie dans un moment.', 429)
  const body = await readJson<{ targetScore?: number; timed?: boolean }>(req)
  const rules: Rules = { ...DEFAULT_RULES, targetScore: body.targetScore === 501 ? 501 : 1001 }
  const isUser = player.kind === 'user'
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode()
    try {
      await prisma.game.create({
        data: {
          code,
          seed: randomBytes(32).toString('hex'),
          rules: rules as unknown as Prisma.InputJsonValue,
          hostId: player.id,
          timed: body.timed === true,
          dealer: randomInt(4),
          seats: {
            create: {
              seat: 0,
              userId: isUser ? player.id.slice(2) : null,
              guestId: isUser ? null : player.id.slice(2),
              guestName: player.name,
            },
          },
        },
      })
      return NextResponse.json({ code })
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue
      throw e
    }
  }
  return jsonError('Impossible de créer la table, réessaie.', 500)
}
