import { NextResponse } from 'next/server'
import { features } from '@/lib/accounts'

/** Méthodes de connexion actives (dépend des variables d'env SMTP / OAuth). */
export function GET() {
  return NextResponse.json(features)
}
