import { NextResponse } from 'next/server'
import { features } from '@/lib/accounts'

export const dynamic = 'force-dynamic'

/** Méthodes de connexion actives (dépend des variables d'env SMTP / OAuth). */
export function GET() {
  return NextResponse.json(features)
}
