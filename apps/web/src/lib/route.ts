import { NextResponse } from 'next/server'
import { EngineError } from './engine'

/** Exécute une opération métier et traduit ses erreurs en réponse JSON. */
export async function run<T>(fn: () => Promise<T>): Promise<NextResponse> {
  try {
    const out = await fn()
    return NextResponse.json(out ?? { ok: true })
  } catch (err) {
    if (err instanceof EngineError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[api]', err)
    return NextResponse.json({ error: 'Erreur serveur — réessayez' }, { status: 500 })
  }
}

export const num = (v: unknown, fallback = NaN) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}
