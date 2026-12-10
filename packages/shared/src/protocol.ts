/**
 * Protocole WebSocket du jeu (handover v2 §5.5). Versionné, validé par zod
 * côté serveur (le client est TOUJOURS considéré comme hostile).
 *
 * Séquencement : `seq` = nombre d'événements de jeu persistés (GameEvent) de la
 * partie. Le serveur envoie `state` (vue complète) à la connexion, puis un
 * `event` par action, chacun avec la nouvelle vue. Le client qui voit un trou
 * (seq ≠ dernier + 1) envoie `resync` et reçoit un `state` complet.
 *
 * Idempotence : chaque `bid` / `play` porte `actionSeq` = le dernier `seq` connu
 * du client. Le serveur refuse (STALE) toute action dont `actionSeq` n'est pas
 * le seq courant : un doublon (renvoi après coupure) ou une action périmée ne
 * peut donc jamais être appliqué deux fois.
 */
import { z } from 'zod'
import type { Card, DealResult, PlayerView, Seat, Suit } from '@rebelote/engine'

export const PROTOCOL_VERSION = 1

export const SeatZ = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])
export const SuitZ = z.enum(['S', 'H', 'D', 'C'])
export const RankZ = z.enum(['7', '8', '9', '10', 'J', 'Q', 'K', 'A'])
export const CardZ = z.object({ suit: SuitZ, rank: RankZ })
export const BotLevelZ = z.enum(['ginette', 'dede', 'josiane'])
export type BotLevel = z.infer<typeof BotLevelZ>

export const QUICK_CHATS = [
  { id: 'bravo', text: 'Bien joué !' },
  { id: 'oups', text: 'Oups' },
  { id: 'chance', text: 'Bonne chance' },
  { id: 'allez', text: 'Allez !' },
  { id: 'merci', text: 'Merci !' },
  { id: 'pardon', text: 'Désolé partenaire' },
  { id: 'clap', text: '👏' },
  { id: 'rire', text: '😂' },
  { id: 'feu', text: '🔥' },
  { id: 'gene', text: '😅' },
  { id: 'trefle', text: '🍀' },
  { id: 'biere', text: '🍺' },
] as const
export type QuickChatId = (typeof QUICK_CHATS)[number]['id']
export const QuickChatIdZ = z.enum(QUICK_CHATS.map((q) => q.id) as [QuickChatId, ...QuickChatId[]])
export const quickChatText = (id: string) => QUICK_CHATS.find((q) => q.id === id)?.text ?? ''

const actionSeq = z.number().int().nonnegative()

export const ClientMsgZ = z.discriminatedUnion('t', [
  /** Rejoindre une table par son code (après authentification par ticket dans l'URL). */
  z.object({ t: z.literal('join'), code: z.string().min(4).max(16), v: z.number().int().optional() }),
  /** Salle d'attente : s'asseoir / se lever / bots / lancer. */
  z.object({ t: z.literal('sit'), seat: SeatZ }),
  z.object({ t: z.literal('stand') }),
  z.object({ t: z.literal('setBot'), seat: SeatZ, level: BotLevelZ.nullable() }),
  z.object({ t: z.literal('start') }),
  /** Jeu. */
  z.object({
    t: z.literal('bid'),
    actionSeq,
    bid: z.discriminatedUnion('type', [z.object({ type: z.literal('PASS') }), z.object({ type: z.literal('TAKE'), suit: SuitZ })]),
  }),
  z.object({ t: z.literal('play'), actionSeq, card: CardZ }),
  /** Fin de donne : « Continuer ». */
  z.object({ t: z.literal('continue'), dealNumber: z.number().int().positive() }),
  z.object({ t: z.literal('quickChat'), id: QuickChatIdZ }),
  z.object({ t: z.literal('resync') }),
  /** Fin de partie : revanche (mêmes équipes). */
  z.object({ t: z.literal('rematch') }),
  z.object({ t: z.literal('ping'), ts: z.number() }),
])
export type ClientMsg = z.infer<typeof ClientMsgZ>

export type TableStatus = 'LOBBY' | 'PLAYING' | 'FINISHED'

export type SeatOccupant =
  | {
      kind: 'human'
      playerId: string
      name: string
      /** Au moins une connexion ouverte. */
      connected: boolean
      /** Déconnecté : fin du délai de grâce (ms epoch), null sinon. */
      graceUntil: number | null
      /** Un bot (Ginette) joue à sa place jusqu'à son retour. */
      away: boolean
    }
  | { kind: 'bot'; level: BotLevel; name: string }

export type TableInfo = {
  code: string
  status: TableStatus
  hostId: string
  targetScore: number
  timed: boolean
  seats: [SeatOccupant | null, SeatOccupant | null, SeatOccupant | null, SeatOccupant | null]
  /** Mélange vérifiable de la donne en cours : sha256(graine) publié au début, graine révélée à la fin. */
  deal: { number: number; commitment: string; seed: string | null } | null
  /** Fin de donne : qui a cliqué « Continuer », et l'échéance (ms epoch). */
  continue: { dealNumber: number; ready: Seat[]; deadline: number } | null
  /** Option « avec chrono » : réserve restante de chaque siège (ms) et siège dont le temps file. */
  clocks: { remaining: [number, number, number, number]; running: Seat | null; since: number } | null
  /** Début du tour du joueur courant (ms epoch), pour le rappel doux. */
  turnSince: number | null
  /** Résultats des donnes terminées (feuille de marque). */
  history: DealResult[]
  /** Partie suivante (revanche) une fois créée. */
  rematchCode: string | null
}

/** Événement public annoncé à la table, en plus de la nouvelle vue. */
export type PublicEvent = {
  kind: 'action' | 'nextDeal'
  seat?: Seat
  action?: 'PASS' | 'TAKE' | 'PLAY'
  suit?: Suit
  card?: Card
  /** Qui a joué l'action à la place du joueur ('away' : bot pendant une absence, 'timeout' : chrono). */
  by?: 'away' | 'timeout'
  belote?: 'BELOTE' | 'REBELOTE'
  /** Le pli vient d'être complété. */
  trick?: { winner: Seat; points: number; cards: { seat: Seat; card: Card }[] }
  dealOver?: { result: DealResult | null; seed: string }
  gameOver?: { winner: 0 | 1 }
  /** Donne suivante (ou redistribution). */
  deal?: { number: number; dealer: Seat; commitment: string; redeal: boolean }
}

export type ServerMsg =
  | { t: 'welcome'; v: number; me: { playerId: string; name: string }; serverTime: number }
  | { t: 'state'; seq: number; mySeat: Seat | null; view: PlayerView | null; table: TableInfo }
  | { t: 'event'; seq: number; event: PublicEvent; view: PlayerView | null; table: TableInfo }
  /** Méta-données de table seules (sièges, connexions, chronos) : pas de seq. */
  | { t: 'table'; mySeat: Seat | null; table: TableInfo }
  | { t: 'chat'; seat: Seat; id: QuickChatId; at: number }
  /** Rappel doux : ce siège traîne. */
  | { t: 'nudge'; seat: Seat }
  | { t: 'error'; code: ErrorCode; message: string }
  | { t: 'pong'; ts: number; serverTime: number }

export type ErrorCode =
  | 'BAD_MESSAGE'
  | 'UNAUTHORIZED'
  | 'NOT_FOUND'
  | 'NOT_JOINED'
  | 'STALE'
  | 'NOT_YOUR_TURN'
  | 'ILLEGAL'
  | 'WRONG_PHASE'
  | 'SEAT_TAKEN'
  | 'NOT_HOST'
  | 'NOT_READY'
  | 'INTERNAL'

/** Contenu du ticket WS (JWT HS256 court, signé par apps/web, vérifié par apps/game). */
export type TicketClaims = { sub: string; name: string; kind: 'user' | 'guest' }

/** Codes de table : 6 caractères sans ambiguïté (ni 0/O, ni 1/l/i). */
export const TABLE_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const TABLE_CODE_RE = /^[a-hjkmnp-z2-9]{6}$/
