import type { LiveState } from './live-types'

/**
 * Cache de l'état live PAR CONCOURS (~1,5 s), sur globalThis pour être
 * partagé par toutes les routes du process Next.js : 80 téléphones + l'écran
 * en SSE = un seul calcul par tick et par concours. Map ordonnée = LRU : au-delà
 * de MAX_ENTRIES concours en cache, le moins récemment lu est évincé.
 * Séparé de live.ts pour que le moteur puisse invalider sans dépendance circulaire.
 */
type Entry = { at: number; promise: Promise<LiveState> }
const MAX_ENTRIES = 200

const g = globalThis as unknown as { __rbLiveCache?: Map<string, Entry> }
const cache = (g.__rbLiveCache ??= new Map())

export function cachedLive(tournamentId: string, compute: () => Promise<LiveState>, ttlMs = 1500): Promise<LiveState> {
  const now = Date.now()
  const hit = cache.get(tournamentId)
  if (hit && now - hit.at < ttlMs) {
    // Remet l'entrée en fin de Map (la plus récemment utilisée).
    cache.delete(tournamentId)
    cache.set(tournamentId, hit)
    return hit.promise
  }
  const promise = compute()
  const entry = { at: now, promise }
  cache.delete(tournamentId)
  cache.set(tournamentId, entry)
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string)
  promise.catch(() => { if (cache.get(tournamentId) === entry) cache.delete(tournamentId) })
  return promise
}

/** À appeler après toute écriture sur ce concours pour que le prochain tick reflète le changement. */
export function invalidateLive(tournamentId: string) {
  cache.delete(tournamentId)
}

/** Pour les tests / la supervision. */
export function liveCacheSize() {
  return cache.size
}
