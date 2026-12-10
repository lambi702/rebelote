import { z } from 'zod'

/**
 * Paramètres du tournoi (handover §5.1 + cagnotte §7). Stockés en JSON dans
 * `Tournament.config`, toujours relus à travers `parseConfig()` : un champ
 * absent ou invalide retombe sur sa valeur par défaut, jamais d'erreur.
 * Pur (aucun import Prisma) : utilisable par les tests et le client.
 */

export const TIEBREAKERS = ['WINS', 'DIFF', 'POINTS_FOR', 'BUCHHOLZ'] as const
export type Tiebreaker = (typeof TIEBREAKERS)[number]

export const TIEBREAKER_LABELS: Record<Tiebreaker, string> = {
  WINS: 'Victoires',
  DIFF: 'Différence de points',
  POINTS_FOR: 'Points marqués',
  BUCHHOLZ: 'Buchholz (force des adversaires)',
}

export type MatchMode = 'DONNES' | 'TARGET'
export type ByeScoring = 'WIN_ZERO_DIFF' | 'WIN_AVG'

const prizeLine = z.object({
  place: z.number().int().min(1).max(256),
  pct: z.number().min(0).max(100).nullable().default(null),
  label: z.string().max(80).default(''),
})
export type PrizeLine = z.infer<typeof prizeLine>

export const configSchema = z.object({
  // --- La Mêlée -------------------------------------------------------------
  matchMode: z.enum(['DONNES', 'TARGET']).catch('DONNES'),
  donnesPerMatch: z.number().int().min(1).max(40).catch(12),
  targetPoints: z.number().int().min(100).max(5000).catch(1001),
  /** null = automatique (ceil(log2 N) + 1, borné à [3, 7]). */
  swissRounds: z.number().int().min(1).max(15).nullable().catch(null),
  window: z.number().int().min(1).max(64).catch(3),
  roundDurationMin: z.number().int().min(5).max(240).catch(40),
  // --- Tableaux -------------------------------------------------------------
  /** null = automatique (plus grande puissance de 2 ≤ N/2). 0 = pas de tableaux. */
  mainBracketSize: z.number().int().min(0).max(64).nullable().catch(null),
  /** null = même taille que le Tableau d'Atout ; 0 = pas de Rebelote ; 'ALL' = toutes les autres. */
  losersBracketSize: z.union([z.number().int().min(0).max(64), z.literal('ALL')]).nullable().catch(null),
  bracketMatchMode: z.enum(['DONNES', 'TARGET']).catch('TARGET'),
  bracketDonnes: z.number().int().min(1).max(40).catch(12),
  bracketTargetPoints: z.number().int().min(100).max(5000).catch(1001),
  thirdPlaceMatch: z.boolean().catch(true),
  eagerBracket: z.boolean().catch(false),
  // --- Classement -------------------------------------------------------------
  marginCap: z.number().int().min(1).max(10000).nullable().catch(null),
  capotThreshold: z.number().int().min(50).max(10000).catch(400),
  tiebreakers: z.array(z.enum(TIEBREAKERS)).min(1).catch(['WINS', 'DIFF', 'POINTS_FOR', 'BUCHHOLZ']),
  byeScoring: z.enum(['WIN_ZERO_DIFF', 'WIN_AVG']).catch('WIN_ZERO_DIFF'),
  // --- Salle ----------------------------------------------------------------
  /** Libellés des tables si le bar les numérote autrement (index 0 = table 1). */
  tableLabels: z.array(z.string().max(12)).max(64).catch([]),
  screenRotateSec: z.number().int().min(5).max(120).catch(14),
  // --- Cagnotte -------------------------------------------------------------
  entryFeePerTeam: z.number().min(0).max(1000).catch(10),
  redistributionPct: z.number().min(0).max(100).catch(65),
  prizeGrid: z.array(prizeLine).max(64).catch([]),
  rebeloteWinnerPrize: z.object({ pct: z.number().min(0).max(100).nullable().default(null), label: z.string().max(80).default('') })
    .catch({ pct: null, label: '' }),
})

export type TournamentConfig = z.infer<typeof configSchema>

export const DEFAULT_PRIZE_GRID: PrizeLine[] = [
  { place: 1, pct: 31, label: '' },
  { place: 2, pct: 21, label: '' },
  { place: 3, pct: 15, label: '' },
  { place: 4, pct: 12, label: '' },
  { place: 5, pct: 5.25, label: '' },
  { place: 6, pct: 5.25, label: '' },
  { place: 7, pct: 5.25, label: '' },
  { place: 8, pct: 5.25, label: '' },
]

export function defaultConfig(): TournamentConfig {
  return parseConfig({ prizeGrid: DEFAULT_PRIZE_GRID, rebeloteWinnerPrize: { pct: null, label: 'Tournée générale' } })
}

export function parseConfig(raw: unknown): TournamentConfig {
  const obj = raw && typeof raw === 'object' ? raw : {}
  const parsed = configSchema.parse(obj)
  if (!('prizeGrid' in obj)) parsed.prizeGrid = DEFAULT_PRIZE_GRID
  // Départages : sans doublon, dans l'ordre voulu.
  parsed.tiebreakers = [...new Set(parsed.tiebreakers)]
  parsed.prizeGrid = [...parsed.prizeGrid].sort((a, b) => a.place - b.place)
  return parsed
}

// --- Valeurs dérivées ---------------------------------------------------------

/** R conseillé : ceil(log2 N) + 1, borné à [3, 7], et jamais plus que N − 1. */
export function suggestedSwissRounds(n: number): number {
  if (n < 2) return 1
  const r = Math.min(7, Math.max(3, Math.ceil(Math.log2(n)) + 1))
  return Math.max(1, Math.min(r, n - 1))
}

export function effectiveSwissRounds(cfg: TournamentConfig, n: number): number {
  const r = cfg.swissRounds ?? suggestedSwissRounds(n)
  return Math.max(1, n >= 2 ? Math.min(r, n - 1) : r)
}

/** Q conseillé : plus grande puissance de 2 ≤ N/2 (0 si moins de 4 doublettes). */
export function suggestedMainBracketSize(n: number): number {
  let q = 0
  for (let p = 2; p <= n / 2; p *= 2) q = p
  return q
}

export function effectiveMainBracketSize(cfg: TournamentConfig, n: number): number {
  const q = cfg.mainBracketSize ?? suggestedMainBracketSize(n)
  return Math.max(0, Math.min(q, n))
}

export function effectiveLosersBracketSize(cfg: TournamentConfig, n: number): number {
  const q = effectiveMainBracketSize(cfg, n)
  const rest = Math.max(0, n - q)
  const l = cfg.losersBracketSize === 'ALL' ? rest : (cfg.losersBracketSize ?? q)
  const size = Math.max(0, Math.min(l, rest))
  return size >= 2 ? size : 0
}

export function tableLabel(cfg: Pick<TournamentConfig, 'tableLabels'>, table: number | null | undefined): string {
  if (!table) return ''
  return cfg.tableLabels[table - 1]?.trim() || String(table)
}

/** Durée estimée de la soirée, en minutes (Mêlée + tableaux). */
export function estimatedDurationMin(cfg: TournamentConfig, n: number): number {
  const slot = cfg.roundDurationMin + 10
  const r = effectiveSwissRounds(cfg, n)
  const q = effectiveMainBracketSize(cfg, n)
  const l = effectiveLosersBracketSize(cfg, n)
  const depth = Math.max(bracketDepth(q), bracketDepth(l))
  return (r + depth) * slot
}

export function bracketDepth(size: number): number {
  if (size < 2) return 0
  return Math.ceil(Math.log2(size))
}
