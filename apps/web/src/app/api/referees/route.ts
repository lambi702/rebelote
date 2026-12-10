import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generatePin, hashSecret } from '@/lib/auth'
import { jsonError, readJson, requireAdmin } from '@/lib/api-helpers'

export async function GET(req: NextRequest) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const refs = await prisma.referee.findMany({ orderBy: { createdAt: 'asc' } })
  return NextResponse.json(refs.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt })))
}

/** Création par un organisateur UNIQUEMENT : PIN 4 chiffres généré, affiché une seule fois. */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req))) return jsonError('Réservé aux organisateurs', 403)
  const { name } = await readJson<{ name?: string }>(req)
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)
  if (!n) return jsonError('Nom requis')
  if (await prisma.referee.findFirst({ where: { name: { equals: n, mode: 'insensitive' } } })) return jsonError('Ce nom existe déjà', 409)
  const pin = generatePin(4)
  await prisma.referee.create({ data: { name: n, pinHash: await hashSecret(pin) } })
  return NextResponse.json({ name: n, pin })
}
