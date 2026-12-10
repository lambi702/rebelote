/**
 * Encodage des scores à deux clés (handover §6). Pur : décrit la transition
 * d'état d'une partie ; la route API l'applique dans une transaction avec
 * `SELECT … FOR UPDATE` sur le Match.
 *
 *   PENDING ──(A encode)──▶ SUBMITTED
 *   SUBMITTED ──(B confirme / encode le même score)──▶ VALIDATED
 *   SUBMITTED ──(B encode un autre score)──▶ DISPUTED
 *   DISPUTED ──(une équipe se range au score de l'autre)──▶ VALIDATED
 *   * ──(staff saisit)──▶ VALIDATED      VALIDATED ──(staff rouvre)──▶ PENDING
 *
 * Personne ne peut s'attribuer une victoire seul : une équipe ne valide
 * jamais sa propre soumission.
 */

export type FlowStatus = 'PENDING' | 'SUBMITTED' | 'DISPUTED' | 'VALIDATED'
export type Side = 'A' | 'B'
export type Score = { scoreA: number; scoreB: number }

export type FlowState = {
  status: FlowStatus
  /** Dernière soumission active de chaque doublette (null si aucune). */
  lastA: Score | null
  lastB: Score | null
}

export type FlowAction =
  | { kind: 'SUBMIT'; side: Side; scoreA: number; scoreB: number }
  | { kind: 'CONFIRM'; side: Side }
  | { kind: 'STAFF_SET'; scoreA: number; scoreB: number }
  | { kind: 'REOPEN' }

export type RecordKind = 'SUBMIT' | 'CONFIRM' | 'CONTEST' | 'STAFF_SET' | 'REOPEN'

export type FlowResult =
  | { ok: true; status: FlowStatus; score: Score | null; record: { kind: RecordKind; scoreA: number; scoreB: number } }
  | { ok: false; error: string }

const same = (x: Score, y: Score) => x.scoreA === y.scoreA && x.scoreB === y.scoreB

export function applyFlow(state: FlowState, action: FlowAction): FlowResult {
  switch (action.kind) {
    case 'STAFF_SET':
      return { ok: true, status: 'VALIDATED', score: pick(action), record: { kind: 'STAFF_SET', ...pick(action) } }
    case 'REOPEN':
      return { ok: true, status: 'PENDING', score: null, record: { kind: 'REOPEN', scoreA: 0, scoreB: 0 } }
    case 'CONFIRM': {
      if (state.status === 'VALIDATED') return { ok: false, error: 'Cette partie est déjà validée.' }
      const other = action.side === 'A' ? state.lastB : state.lastA
      if (!other) return { ok: false, error: "L'adversaire n'a encore rien encodé." }
      return { ok: true, status: 'VALIDATED', score: other, record: { kind: 'CONFIRM', ...other } }
    }
    case 'SUBMIT': {
      if (state.status === 'VALIDATED') return { ok: false, error: 'Cette partie est déjà validée.' }
      const mine = pick(action)
      const other = action.side === 'A' ? state.lastB : state.lastA
      if (!other) return { ok: true, status: 'SUBMITTED', score: mine, record: { kind: 'SUBMIT', ...mine } }
      if (same(mine, other)) return { ok: true, status: 'VALIDATED', score: mine, record: { kind: 'CONFIRM', ...mine } }
      return { ok: true, status: 'DISPUTED', score: mine, record: { kind: 'CONTEST', ...mine } }
    }
  }
}

function pick(s: Score): Score {
  return { scoreA: s.scoreA, scoreB: s.scoreB }
}

/** L'écran d'encodage parle en « Nous / Eux » ; le serveur stocke en A/B. */
export function toAB(side: Side, us: number, them: number): Score {
  return side === 'A' ? { scoreA: us, scoreB: them } : { scoreA: them, scoreB: us }
}

export function fromAB(side: Side, s: Score): { us: number; them: number } {
  return side === 'A' ? { us: s.scoreA, them: s.scoreB } : { us: s.scoreB, them: s.scoreA }
}
