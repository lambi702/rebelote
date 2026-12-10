/**
 * Mélange vérifiable (handover v2 §2.3). La graine de PARTIE reste secrète ;
 * chaque donne n utilise dealSeed(graine, n) = sha256(graine || n). On publie
 * sha256(graine de donne) au début de la donne et on révèle la graine de donne
 * à la fin : impossible d'en déduire les donnes suivantes.
 */
import { createHash } from 'node:crypto'
import { dealSeed } from '@rebelote/engine'

export const seedBytes = (hex: string) => new Uint8Array(Buffer.from(hex, 'hex'))
export const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex')
export const sha256Hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

export function dealSeedHex(gameSeed: Uint8Array, dealNumber: number) {
  return toHex(dealSeed(gameSeed, dealNumber))
}

export function dealCommitment(gameSeed: Uint8Array, dealNumber: number) {
  return sha256Hex(dealSeed(gameSeed, dealNumber))
}
