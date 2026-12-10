/**
 * CONTRAT du moteur de belote (handover v2 §4.1). Figé : le serveur de jeu,
 * les bots et l'interface s'appuient dessus. Toute modification doit rester
 * rétrocompatible (ajout de champs optionnels seulement).
 *
 * Le moteur est PUR : aucune I/O, aucun Math.random, aucune date. Toute la
 * part de hasard vient de la graine passée à initialState / nextDeal.
 */

export type Seat = 0 | 1 | 2 | 3 // équipes : {0,2} contre {1,3}
export type Team = 0 | 1 // team(seat) = seat % 2
export type Suit = 'S' | 'H' | 'D' | 'C' // pique, cœur, carreau, trèfle
export type Rank = '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A'
export type Card = { suit: Suit; rank: Rank }
/** Identifiant texte stable d'une carte, pratique pour les messages : "JH", "10S", "7C". */
export type CardId = string

export type Rules = {
  variant: 'classique'
  /** Points pour gagner la partie (1001 normale, 501 rapide). */
  targetScore: number
  /** On n'est pas obligé de couper quand le partenaire est maître du pli. Défaut true. */
  partnerMasterExempt: boolean
  /** Obligation de monter à l'atout. Défaut true. */
  mustOvertrump: boolean
  /** Les 20 points de belote restent acquis même si l'équipe chute. Défaut true. */
  beloteInviolable: boolean
  /** Annonces (tierce, cinquante…). Défaut false (V1 : seulement belote-rebelote). */
  announcements: boolean
  /** Valeur du capot. Défaut 250. */
  capotValue: number
}

export const DEFAULT_RULES: Rules = {
  variant: 'classique',
  targetScore: 1001,
  partnerMasterExempt: true,
  mustOvertrump: true,
  beloteInviolable: true,
  announcements: false,
  capotValue: 250,
}

/** Phase de la donne en cours. */
export type Phase =
  | 'BIDDING_1' // 1er tour : prendre la retourne ou passer
  | 'BIDDING_2' // 2e tour : prendre dans une autre couleur ou passer
  | 'PLAYING'
  | 'DEAL_OVER' // donne terminée, score calculé, attendre nextDeal()
  | 'GAME_OVER'

export type Action =
  | { type: 'PASS'; seat: Seat }
  | { type: 'TAKE'; seat: Seat; suit: Suit } // au 1er tour suit = couleur de la retourne
  | { type: 'PLAY'; seat: Seat; card: Card }

/** Un pli joué (ou en cours). `cards` dans l'ordre où elles ont été posées. */
export type Trick = {
  leader: Seat
  cards: { seat: Seat; card: Card }[]
  winner?: Seat // défini quand le pli est complet
  points?: number // points de cartes du pli (+10 de der inclus pour le dernier)
}

/** Événement public annoncé à la table (pour animations et journal). */
export type BeloteCall = { seat: Seat; kind: 'BELOTE' | 'REBELOTE' }

export type DealResult = {
  taker: Seat
  trump: Suit
  /** Points de cartes réellement faits par équipe (162 au total, der incluse). */
  cardPoints: [number, number]
  /** Belote-rebelote : équipe qui l'avait, ou null. */
  beloteTeam: Team | null
  /** Points marqués pour la partie par équipe sur cette donne. */
  scored: [number, number]
  outcome: 'MADE' | 'DEDANS' | 'LITIGE' | 'CAPOT'
  /** Points mis en réserve (litige) qui iront au gagnant de la donne suivante. */
  reserve: number
}

/** État complet (serveur uniquement : contient toutes les mains). Sérialisable JSON. */
export type State = {
  rules: Rules
  /** Numéro de donne, 1-based. */
  dealNumber: number
  dealer: Seat
  phase: Phase
  /** À qui de jouer / parler (indéfini en DEAL_OVER / GAME_OVER). */
  turn: Seat | null
  hands: [Card[], Card[], Card[], Card[]]
  /** Carte retournée pendant les enchères (null ensuite). */
  turnedCard: Card | null
  /** Reste du paquet après la distribution initiale (11 cartes), distribué après la prise. */
  stock: Card[]
  taker: Seat | null
  trump: Suit | null
  bids: { seat: Seat; action: 'PASS' | 'TAKE'; suit?: Suit; round: 1 | 2 }[]
  currentTrick: Trick | null
  tricks: Trick[] // plis terminés de la donne en cours
  belote: BeloteCall[]
  /** Score cumulé de la partie par équipe. */
  score: [number, number]
  reserve: number
  lastDeal: DealResult | null
  /** Historique des résultats de toutes les donnes terminées. */
  history: DealResult[]
  winner: Team | null
  /** Donnes redistribuées parce que tout le monde a passé deux fois. */
  redeals: number
}

/** Ce qu'un siège (ou un spectateur) a le droit de voir. Jamais les mains des autres. */
export type PlayerView = {
  seat: Seat | 'spectator'
  rules: Rules
  dealNumber: number
  dealer: Seat
  phase: Phase
  turn: Seat | null
  /** Sa propre main, triée pour l'affichage (vide pour un spectateur). */
  hand: Card[]
  /** Nombre de cartes en main de chaque siège. */
  handCounts: [number, number, number, number]
  turnedCard: Card | null
  taker: Seat | null
  trump: Suit | null
  bids: State['bids']
  currentTrick: Trick | null
  /** Dernier pli terminé (on a le droit de le revoir), null au début de la donne. */
  lastTrick: Trick | null
  tricksWon: [number, number] // nombre de plis par équipe dans la donne
  belote: BeloteCall[]
  score: [number, number]
  reserve: number
  lastDeal: DealResult | null
  winner: Team | null
  /** Actions légales pour ce siège maintenant (vide si ce n'est pas son tour). */
  legal: Action[]
  /**
   * Plis terminés de la donne en cours (publics : tout le monde les a vus tomber).
   * Ajout rétrocompatible, rempli par viewFor ; sert au comptage des cartes (bots, UI).
   */
  tricks?: Trick[]
}

export type EngineErrorCode = 'NOT_YOUR_TURN' | 'ILLEGAL' | 'WRONG_PHASE'
