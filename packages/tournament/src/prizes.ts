import type { PrizeLine } from './config'

/**
 * Cagnotte (handover §7). Pur.
 * pot = doublettes inscrites × droit d'entrée × % redistribué, arrondi à
 * l'euro inférieur ; chaque place est arrondie à l'euro inférieur et le
 * reliquat d'arrondi va au 1er.
 */

export type PrizeInput = {
  teamCount: number
  entryFeePerTeam: number
  redistributionPct: number
  grid: PrizeLine[]
  rebeloteWinnerPrize?: { pct: number | null; label: string }
}

export type PrizeLineResult = { place: number; pct: number | null; amount: number; label: string }

export type PrizeResult = {
  /** Total des inscriptions (€). */
  collected: number
  /** Cagnotte redistribuée (€, entier). */
  pot: number
  lines: PrizeLineResult[]
  rebelote: { pct: number | null; amount: number; label: string } | null
  /** Somme des % de la grille (+ ligne Rebelote). */
  totalPct: number
  warnings: string[]
}

const floorEur = (x: number) => Math.floor(x + 1e-9)

export function computePrizes(input: PrizeInput): PrizeResult {
  const collected = Math.max(0, input.teamCount) * Math.max(0, input.entryFeePerTeam)
  const pot = floorEur((collected * input.redistributionPct) / 100)
  const warnings: string[] = []

  const places = new Set<number>()
  for (const l of input.grid) {
    if (places.has(l.place)) warnings.push(`La place ${l.place} apparaît deux fois dans la grille.`)
    places.add(l.place)
  }

  // Moins de doublettes que de places primées : les places inexistantes sont
  // retirées et leur part répartie au prorata sur les places restantes.
  const sorted = [...input.grid].sort((a, b) => a.place - b.place)
  const existing = input.teamCount > 0 ? sorted.filter((l) => l.place <= input.teamCount) : sorted
  const pctOf = (ls: PrizeLine[]) => ls.reduce((s, l) => s + (l.pct ?? 0), 0)
  const scale = existing.length < sorted.length && pctOf(existing) > 0 ? pctOf(sorted) / pctOf(existing) : 1
  if (existing.length < sorted.length) {
    warnings.push(`Grille prévue pour ${sorted.at(-1)!.place} places mais ${input.teamCount} doublettes : les parts sont réparties au prorata.`)
  }
  const lines: PrizeLineResult[] = existing.map((l) => {
    const pct = l.pct ? round2(l.pct * scale) : l.pct
    return { place: l.place, pct, label: l.label, amount: pct ? floorEur((pot * pct) / 100) : 0 }
  })

  const rb = input.rebeloteWinnerPrize
  const rebelote = rb && (rb.pct || rb.label)
    ? { pct: rb.pct, label: rb.label, amount: rb.pct ? floorEur((pot * rb.pct) / 100) : 0 }
    : null

  const totalPct = round2(pctOf(sorted) + (rebelote?.pct ?? 0))
  const distributed = lines.reduce((s, l) => s + l.amount, 0) + (rebelote?.amount ?? 0)
  const target = floorEur((pot * Math.min(totalPct, 100)) / 100)
  const remainder = target - distributed
  const first = lines.find((l) => l.place === 1)
  if (remainder > 0 && first) first.amount += remainder

  if (Math.abs(totalPct - 100) > 0.001 && (totalPct > 0 || pot > 0)) {
    warnings.push(totalPct > 100
      ? `La grille distribue ${totalPct} % de la cagnotte : plus que ce qui est récolté.`
      : `La grille ne distribue que ${totalPct} % de la cagnotte (${pot - target} € non attribués).`)
  }
  return { collected, pot, lines, rebelote, totalPct, warnings }
}

function round2(x: number) {
  return Math.round(x * 100) / 100
}
