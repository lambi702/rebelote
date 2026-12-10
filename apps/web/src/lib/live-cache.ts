import type { LiveState } from './live-types'

/**
 * Cache de l'état live (~1,5 s), sur globalThis pour être partagé par toutes
 * les routes du process Next.js : 80 téléphones + l'écran en SSE = un seul
 * calcul par tick. Séparé de live.ts pour que le moteur puisse invalider sans
 * dépendance circulaire.
 */
const g = globalThis as unknown as { __rbLiveCache?: { at: number; promise: Promise<LiveState> } | null }

export function cachedLive(compute: () => Promise<LiveState>, ttlMs = 1500): Promise<LiveState> {
  const now = Date.now()
  const cache = g.__rbLiveCache
  if (cache && now - cache.at < ttlMs) return cache.promise
  const promise = compute()
  g.__rbLiveCache = { at: now, promise }
  promise.catch(() => { g.__rbLiveCache = null })
  return promise
}

/** À appeler après toute écriture pour que le prochain tick reflète le changement. */
export function invalidateLive() {
  g.__rbLiveCache = null
}
