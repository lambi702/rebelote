/**
 * Persistance (Prisma, schéma de apps/web). Le serveur de jeu est le SEUL
 * écrivain des parties une fois créées : web crée la ligne Game (et le siège
 * de l'hôte), puis tout passe par ici.
 */
import { PrismaClient, Prisma } from '@prisma/client'
import { randomBytes, randomInt } from 'node:crypto'
import { TABLE_CODE_ALPHABET, type BotLevel } from '@rebelote/shared'

export const prisma = new PrismaClient()

export type SeatRecord =
  | { kind: 'human'; playerId: string; name: string }
  | { kind: 'bot'; level: BotLevel }

export type StoredAction =
  | { type: 'PASS'; seat: number; by?: 'away' | 'timeout' }
  | { type: 'TAKE'; seat: number; suit: string; by?: 'away' | 'timeout' }
  | { type: 'PLAY'; seat: number; card: { suit: string; rank: string }; by?: 'away' | 'timeout' }
  | { type: 'NEXT_DEAL' }

export type LoadedGame = Awaited<ReturnType<typeof loadGameByCode>>

export function loadGameByCode(code: string) {
  return prisma.game.findUnique({
    where: { code },
    include: { seats: true, events: { orderBy: { seq: 'asc' } } },
  })
}

export function listPlayingCodes() {
  return prisma.game.findMany({ where: { status: 'PLAYING' }, select: { code: true } })
}

export function seatFromRow(row: { userId: string | null; guestId: string | null; guestName: string | null; botLevel: string | null }): SeatRecord | null {
  if (row.botLevel) return { kind: 'bot', level: row.botLevel as BotLevel }
  if (row.userId) return { kind: 'human', playerId: `u:${row.userId}`, name: row.guestName ?? 'Joueur' }
  if (row.guestId) return { kind: 'human', playerId: `g:${row.guestId}`, name: row.guestName ?? 'Invité' }
  return null
}

function seatData(rec: SeatRecord) {
  if (rec.kind === 'bot') return { userId: null, guestId: null, guestName: null, botLevel: rec.level }
  const id = rec.playerId.slice(2)
  return rec.playerId.startsWith('u:')
    ? { userId: id, guestId: null, guestName: rec.name, botLevel: null }
    : { userId: null, guestId: id, guestName: rec.name, botLevel: null }
}

/** Remplace l'ensemble des sièges de la salle d'attente (une transaction). */
export async function saveSeats(gameId: string, seats: (SeatRecord | null)[]) {
  await prisma.$transaction([
    prisma.gameSeat.deleteMany({ where: { gameId } }),
    prisma.gameSeat.createMany({
      data: seats.flatMap((s, seat) => (s ? [{ gameId, seat, ...seatData(s) }] : [])),
    }),
  ])
}

/**
 * Écrit l'événement `seq` AVANT diffusion. La clé primaire (gameId, seq) rend
 * l'écriture idempotente vis-à-vis d'une double exécution : la seconde lève P2002.
 */
export async function appendEvent(gameId: string, seq: number, action: StoredAction) {
  await prisma.gameEvent.create({ data: { gameId, seq, action: action as unknown as Prisma.InputJsonValue } })
}

export function loadEventsAfter(gameId: string, seq: number) {
  return prisma.gameEvent.findMany({ where: { gameId, seq: { gt: seq } }, orderBy: { seq: 'asc' } })
}

export async function markStarted(gameId: string, dealer: number) {
  await prisma.game.update({ where: { id: gameId }, data: { status: 'PLAYING', startedAt: new Date(), dealer } })
}

export async function markFinished(gameId: string, winner: number, score: [number, number]) {
  await prisma.game.update({ where: { id: gameId }, data: { status: 'FINISHED', finishedAt: new Date(), winner, finalScore: score } })
}

export function newTableCode() {
  return Array.from({ length: 6 }, () => TABLE_CODE_ALPHABET[randomInt(TABLE_CODE_ALPHABET.length)]).join('')
}

export function newGameSeed() {
  return randomBytes(32).toString('hex')
}

/** Revanche : nouvelle partie, mêmes sièges, donneur suivant. Retourne le code. */
export async function createRematch(prev: { id: string; rules: unknown; hostId: string; timed: boolean; dealer: number }, seats: SeatRecord[]) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newTableCode()
    try {
      await prisma.$transaction(async (tx) => {
        const g = await tx.game.create({
          data: {
            code,
            seed: newGameSeed(),
            rules: prev.rules as Prisma.InputJsonValue,
            hostId: prev.hostId,
            timed: prev.timed,
            dealer: (prev.dealer + 1) % 4,
            previousGameId: prev.id,
          },
        })
        await tx.gameSeat.createMany({ data: seats.map((s, seat) => ({ gameId: g.id, seat, ...seatData(s) })) })
        await tx.game.update({ where: { id: prev.id }, data: { rematchCode: code } })
      })
      return code
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue
      throw e
    }
  }
  throw new Error('Impossible de générer un code de table libre')
}
