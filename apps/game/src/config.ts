/** Réglages du serveur de jeu. Les délais sont surchargeables pour les tests. */
const num = (name: string, def: number) => {
  const v = process.env[name]
  return v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : def
}

export const config = {
  port: num('GAME_PORT', num('PORT', 3001)),
  host: process.env.GAME_HOST ?? '127.0.0.1',
  ticketSecret: process.env.GAME_TICKET_SECRET || process.env.JWT_SECRET || 'dev-secret-change-me',
  /** Délai de grâce après une déconnexion avant qu'un bot ne prenne le siège. */
  graceMs: num('GAME_GRACE_MS', 60_000),
  /** Délai « naturel » d'un bot avant de jouer. */
  botMinMs: num('GAME_BOT_MIN_MS', 600),
  botMaxMs: num('GAME_BOT_MAX_MS', 1200),
  /** Pause supplémentaire après un pli complet, pour qu'on voie le pli avant qu'il soit ramassé. */
  trickPauseMs: num('GAME_TRICK_PAUSE_MS', 1100),
  /** Fin de donne : donne suivante après « Continuer » de chacun ou ce délai. */
  continueMs: num('GAME_CONTINUE_MS', 8_000),
  /** Rappel doux quand quelqu'un traîne (sans chrono). */
  nudgeMs: num('GAME_NUDGE_MS', 25_000),
  /** Option « avec chrono » : réserve + incrément par action. */
  clockReserveMs: num('GAME_CLOCK_RESERVE_MS', 180_000),
  clockIncrementMs: num('GAME_CLOCK_INCREMENT_MS', 5_000),
  /** Tables terminées ou salles d'attente vides gardées en mémoire. */
  idleEvictMs: num('GAME_IDLE_EVICT_MS', 30 * 60_000),
}
