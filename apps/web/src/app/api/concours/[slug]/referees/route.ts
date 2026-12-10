import { NextResponse, type NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { generatePin, hashSecret } from '@/lib/auth'
import { isResponse, jsonError, readJson, requireOrganizer, withConcours } from '@/lib/api-helpers'

type P = { params: { slug: string } }

export async function GET(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const refs = await prisma.referee.findMany({ where: { tournamentId: t.id }, orderBy: { createdAt: 'asc' } })
    return NextResponse.json(refs.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt })))
  })
}

/** Création par un organisateur UNIQUEMENT : PIN 4 chiffres généré, affiché une seule fois. */
export async function POST(req: NextRequest, { params }: P) {
  return withConcours(req, params.slug, async (t) => {
    const staff = await requireOrganizer(req, t)
    if (isResponse(staff)) return staff
    const { name } = await readJson<{ name?: string }>(req)
    const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)
    if (!n) return jsonError('Nom requis')
    if (await prisma.referee.findFirst({ where: { tournamentId: t.id, name: { equals: n, mode: 'insensitive' } } })) return jsonError('Ce nom existe déjà', 409)
    const pin = generatePin(4)
    await prisma.referee.create({ data: { tournamentId: t.id, name: n, pinHash: await hashSecret(pin) } })
    return NextResponse.json({ name: n, pin })
  })
}
