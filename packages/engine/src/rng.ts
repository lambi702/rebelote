/**
 * PRNG déterministe xoshiro128** (32 bits, Math.imul) : l'équivalent 32 bits de
 * xoshiro256**, rapide sans BigInt. Graine = 16 premiers octets d'un sha256.
 */
import { sha256 } from './sha256'

export type Rng = { nextU32(): number; int(n: number): number; float(): number }

export function xoshiro128ss(seed: Uint8Array): Rng {
  // On repasse toujours la graine dans sha256 : n'importe quelle longueur de graine convient,
  // et l'état n'est jamais tout à zéro en pratique.
  const h = sha256(seed)
  const dv = new DataView(h.buffer)
  let s0 = dv.getUint32(0), s1 = dv.getUint32(4), s2 = dv.getUint32(8), s3 = dv.getUint32(12)
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1
  const rotl = (x: number, k: number) => (x << k) | (x >>> (32 - k))
  const nextU32 = (): number => {
    const result = Math.imul(rotl(Math.imul(s1, 5), 7), 9) >>> 0
    const t = s1 << 9
    s2 ^= s0; s3 ^= s1; s1 ^= s2; s0 ^= s3
    s2 ^= t
    s3 = rotl(s3, 11)
    return result
  }
  /** Entier uniforme dans [0, n) sans biais (rejet). */
  const int = (n: number): number => {
    const limit = Math.floor(0x100000000 / n) * n
    let x: number
    do x = nextU32()
    while (x >= limit)
    return x % n
  }
  return { nextU32, int, float: () => nextU32() / 0x100000000 }
}

/** Fisher-Yates (copie, n'altère pas l'entrée). */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1)
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a
}
