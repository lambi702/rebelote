/**
 * Une table = un acteur en mémoire (handover v2 §2.1). Toutes les mutations
 * passent par `run()` : une file de promesses, donc une seule à la fois, dans
 * l'ordre d'arrivée, y compris les minuteries (bots, grâce, chrono, fin de donne).
 *
 * Règle d'or : on calcule le nouvel état, on ÉCRIT l'événement en base, et
 * seulement ensuite on remplace l'état en mémoire et on diffuse.
 */
import {
  apply,
  dealSeed,
  EngineError,
  initialState,
  nextDeal,
  viewFor,
  type Action,
  type Card,
  type Rules,
  type Seat,
  type State,
} from '@rebelote/engine'
import { PERSONAS, type BotLevel, type ClientMsg, type ErrorCode, type PublicEvent, type SeatOccupant, type ServerMsg, type TableInfo, type TableStatus } from '@rebelote/shared'
import { config } from './config'
import { botAction } from './bots'
import { appendEvent, createRematch, loadEventsAfter, markFinished, markStarted, saveSeats, type LoadedGame, type SeatRecord, type StoredAction } from './store'
import { dealCommitment, dealSeedHex, seedBytes } from './seeds'

export interface Conn {
  playerId: string
  name: string
  send(msg: ServerMsg): void
}

type SeatRuntime = {
  graceUntil: number | null
  graceTimer: NodeJS.Timeout | null
  away: boolean
}

const SEATS: Seat[] = [0, 1, 2, 3]
const rand = (a: number, b: number) => a + Math.floor(Math.random() * Math.max(1, b - a + 1))

export class Table {
  readonly id: string
  readonly code: string
  readonly gameSeed: Uint8Array
  readonly rules: Rules
  readonly hostId: string
  readonly timed: boolean
  dealer: Seat
  status: TableStatus
  seats: (SeatRecord | null)[]
  state: State | null = null
  /** Nombre d'événements persistés. */
  seq = 0
  rematchCode: string | null
  previousGameId: string | null

  readonly conns = new Set<Conn>()
  private rt: SeatRuntime[] = SEATS.map(() => ({ graceUntil: null, graceTimer: null, away: false }))
  private queue: Promise<unknown> = Promise.resolve()
  private turnTimer: NodeJS.Timeout | null = null
  private continueTimer: NodeJS.Timeout | null = null
  private continueInfo: TableInfo['continue'] = null
  private clocks: TableInfo['clocks'] = null
  private turnSince: number | null = null
  private lastChat: Map<string, number> = new Map()
  private lastEventHadTrick = false
  lastActivity = Date.now()
  closed = false

  constructor(g: NonNullable<LoadedGame>, seats: (SeatRecord | null)[], private onEvict: (t: Table) => void) {
    this.id = g.id
    this.code = g.code
    this.gameSeed = seedBytes(g.seed)
    this.rules = g.rules as unknown as Rules
    this.hostId = g.hostId
    this.timed = g.timed
    this.dealer = g.dealer as Seat
    this.status = g.status
    this.seats = seats
    this.rematchCode = g.rematchCode
    this.previousGameId = g.previousGameId
    if (this.timed) this.clocks = { remaining: [0, 1, 2, 3].map(() => config.clockReserveMs) as [number, number, number, number], running: null, since: Date.now() }
  }

  /** Reconstruit l'état par replay du journal (reprise après redémarrage). */
  restore(events: { seq: number; action: unknown }[]) {
    if (this.status === 'LOBBY') return
    let s = initialState(this.rules, this.gameSeed, this.dealer)
    for (const e of events) {
      const a = e.action as StoredAction
      s = a.type === 'NEXT_DEAL' ? nextDeal(s, dealSeed(this.gameSeed, s.dealNumber + 1)) : apply(s, stripBy(a))
      this.seq = e.seq
    }
    this.state = s
    // Personne n'est connecté juste après un redémarrage : délai de grâce pour tous.
    for (const seat of SEATS) if (this.seats[seat]?.kind === 'human') this.startGrace(seat)
    this.afterChange()
  }

  // ─── File d'exécution ──────────────────────────────────────────────────────

  /** Exécute `fn` à son tour. Ne rejette jamais (les erreurs sont journalisées). */
  run<T>(fn: () => Promise<T> | T): Promise<T | undefined> {
    const p = this.queue.then(() => (this.closed ? undefined : fn())).catch((e) => {
      console.error(`[table ${this.code}]`, e)
      return undefined
    })
    this.queue = p
    return p
  }

  // ─── Connexions ────────────────────────────────────────────────────────────

  seatOf(playerId: string): Seat | null {
    const s = this.seats.findIndex((x) => x?.kind === 'human' && x.playerId === playerId)
    return s < 0 ? null : (s as Seat)
  }

  private connected(playerId: string) {
    for (const c of this.conns) if (c.playerId === playerId) return true
    return false
  }

  join(conn: Conn) {
    return this.run(() => {
      this.conns.add(conn)
      this.lastActivity = Date.now()
      const seat = this.seatOf(conn.playerId)
      if (seat !== null) {
        const rec = this.seats[seat]
        // Le prénom a pu changer depuis (invité qui se renomme).
        if (rec?.kind === 'human' && rec.name !== conn.name && this.status === 'LOBBY') {
          this.seats[seat] = { ...rec, name: conn.name }
          void saveSeats(this.id, this.seats).catch(() => {})
        }
        this.endGrace(seat)
      }
      this.sendState(conn)
      this.broadcastTable(conn)
      this.maybeAutoStartRematch()
    })
  }

  leave(conn: Conn) {
    return this.run(() => {
      if (!this.conns.delete(conn)) return
      const seat = this.seatOf(conn.playerId)
      if (seat !== null && !this.connected(conn.playerId) && this.status === 'PLAYING') this.startGrace(seat)
      this.broadcastTable()
      this.lastActivity = Date.now()
    })
  }

  private startGrace(seat: Seat) {
    const r = this.rt[seat]
    if (r.graceTimer || r.away) return
    r.graceUntil = Date.now() + config.graceMs
    r.graceTimer = setTimeout(() => {
      void this.run(() => {
        r.graceTimer = null
        r.graceUntil = null
        const rec = this.seats[seat]
        if (rec?.kind !== 'human' || this.connected(rec.playerId)) return
        r.away = true
        this.broadcastTable()
        this.afterChange()
      })
    }, config.graceMs)
  }

  private endGrace(seat: Seat) {
    const r = this.rt[seat]
    const wasAway = r.away
    if (r.graceTimer) clearTimeout(r.graceTimer)
    r.graceTimer = null
    r.graceUntil = null
    r.away = false
    if (wasAway) this.afterChange()
  }

  // ─── Messages ──────────────────────────────────────────────────────────────

  handle(conn: Conn, msg: ClientMsg) {
    return this.run(async () => {
      this.lastActivity = Date.now()
      switch (msg.t) {
        case 'sit':
          return this.sit(conn, msg.seat)
        case 'stand':
          return this.stand(conn)
        case 'setBot':
          return this.setBot(conn, msg.seat, msg.level)
        case 'start':
          return this.start(conn)
        case 'bid':
          return this.humanAction(conn, msg.actionSeq, msg.bid.type === 'PASS' ? { type: 'PASS' } : { type: 'TAKE', suit: msg.bid.suit })
        case 'play':
          return this.humanAction(conn, msg.actionSeq, { type: 'PLAY', card: msg.card })
        case 'continue':
          return this.continueDeal(conn, msg.dealNumber)
        case 'quickChat':
          return this.quickChat(conn, msg.id)
        case 'resync':
          return this.sendState(conn)
        case 'rematch':
          return this.rematch(conn)
      }
    })
  }

  private err(conn: Conn, code: ErrorCode, message: string) {
    conn.send({ t: 'error', code, message })
  }

  // ─── Salle d'attente ───────────────────────────────────────────────────────

  private async sit(conn: Conn, seat: Seat) {
    if (this.status !== 'LOBBY') return this.err(conn, 'WRONG_PHASE', 'La partie a déjà commencé.')
    const cur = this.seats[seat]
    if (cur?.kind === 'human' && cur.playerId !== conn.playerId) return this.err(conn, 'SEAT_TAKEN', `${cur.name} est déjà assis ici.`)
    const next = this.seats.map((s) => (s?.kind === 'human' && s.playerId === conn.playerId ? null : s))
    next[seat] = { kind: 'human', playerId: conn.playerId, name: conn.name } // un bot cède sa place à un humain
    await saveSeats(this.id, next)
    this.seats = next
    this.broadcastTable()
  }

  private async stand(conn: Conn) {
    if (this.status !== 'LOBBY') return this.err(conn, 'WRONG_PHASE', 'La partie a déjà commencé.')
    const next = this.seats.map((s) => (s?.kind === 'human' && s.playerId === conn.playerId ? null : s))
    await saveSeats(this.id, next)
    this.seats = next
    this.broadcastTable()
  }

  private async setBot(conn: Conn, seat: Seat, level: BotLevel | null) {
    if (this.status !== 'LOBBY') return this.err(conn, 'WRONG_PHASE', 'La partie a déjà commencé.')
    if (conn.playerId !== this.hostId) return this.err(conn, 'NOT_HOST', 'Seul l’hôte de la table peut inviter un bot.')
    if (this.seats[seat]?.kind === 'human') return this.err(conn, 'SEAT_TAKEN', 'Ce siège est occupé.')
    const next = this.seats.slice()
    next[seat] = level ? { kind: 'bot', level } : null
    await saveSeats(this.id, next)
    this.seats = next
    this.broadcastTable()
  }

  private async start(conn: Conn | null) {
    if (this.status !== 'LOBBY') return conn && this.err(conn, 'WRONG_PHASE', 'La partie a déjà commencé.')
    if (conn && conn.playerId !== this.hostId) return this.err(conn, 'NOT_HOST', 'Seul l’hôte peut lancer la partie.')
    if (this.seats.some((s) => !s)) return conn && this.err(conn, 'NOT_READY', 'Il faut 4 joueurs (ou bots) pour lancer.')
    const state = initialState(this.rules, this.gameSeed, this.dealer)
    await markStarted(this.id, this.dealer)
    this.status = 'PLAYING'
    this.state = state
    this.seq = 0
    for (const seat of SEATS) {
      const rec = this.seats[seat]
      if (rec?.kind === 'human' && !this.connected(rec.playerId)) this.startGrace(seat)
    }
    for (const c of this.conns) this.sendState(c)
    this.afterChange()
  }

  /** Revanche : démarre seule dès que tous les humains l'ont rejointe. */
  private maybeAutoStartRematch() {
    if (this.status !== 'LOBBY' || !this.previousGameId || this.seats.some((s) => !s)) return
    const allHere = this.seats.every((s) => s!.kind === 'bot' || this.connected(s!.playerId))
    if (allHere) void this.start(null)
  }

  // ─── Jeu ───────────────────────────────────────────────────────────────────

  private async humanAction(conn: Conn, actionSeq: number, partial: { type: 'PASS' } | { type: 'TAKE'; suit: Card['suit'] } | { type: 'PLAY'; card: Card }) {
    if (this.status !== 'PLAYING' || !this.state) return this.err(conn, 'WRONG_PHASE', 'La partie n’est pas en cours.')
    const seat = this.seatOf(conn.playerId)
    if (seat === null) return this.err(conn, 'NOT_YOUR_TURN', 'Tu n’es pas assis à cette table.')
    if (actionSeq !== this.seq) {
      // Doublon (renvoi après coupure) ou action périmée : jamais appliquée deux fois.
      this.err(conn, 'STALE', 'Action déjà traitée ou périmée.')
      return this.sendState(conn)
    }
    if (this.rt[seat].away) this.endGrace(seat)
    const action = { ...partial, seat } as Action
    try {
      await this.commit(action)
    } catch (e) {
      if (e instanceof EngineError) {
        this.err(conn, e.code, e.code === 'NOT_YOUR_TURN' ? 'Ce n’est pas ton tour.' : e.message)
        return this.sendState(conn)
      }
      console.error(`[table ${this.code}] action refusée (persistance)`, e)
      this.err(conn, 'INTERNAL', 'Le serveur n’a pas pu enregistrer ton coup. Réessaie.')
      return this.sendState(conn)
    }
  }

  /** Applique (moteur), PERSISTE, puis remplace l'état et diffuse. */
  private async commit(action: Action, by?: 'away' | 'timeout') {
    const prev = this.state!
    const next = apply(prev, action) // lève EngineError si illégal : rien n'est écrit
    const seq = this.seq + 1
    try {
      await appendEvent(this.id, seq, { ...(action as StoredAction), ...(by ? { by } : {}) } as StoredAction)
    } catch (e) {
      if (isDuplicate(e)) await this.catchUp()
      throw e
    }
    // Chrono : on décompte le temps du joueur qui vient d'agir.
    if (this.clocks && this.clocks.running === action.seat) {
      const c = this.clocks
      c.remaining[action.seat] = Math.max(0, c.remaining[action.seat] - (Date.now() - c.since)) + config.clockIncrementMs
      c.running = null
    }
    this.state = next
    this.seq = seq
    const event = this.describe(prev, next, action, by)
    this.lastEventHadTrick = Boolean(event.trick)
    if (next.phase === 'GAME_OVER' && next.winner !== null) {
      this.status = 'FINISHED'
      await markFinished(this.id, next.winner, next.score)
    }
    this.broadcastEvent(event)
    this.afterChange()
  }

  private describe(prev: State, next: State, action: Action, by?: 'away' | 'timeout'): PublicEvent {
    const ev: PublicEvent = { kind: 'action', seat: action.seat, action: action.type }
    if (by) ev.by = by
    if (action.type === 'TAKE') ev.suit = action.suit
    if (action.type === 'PLAY') ev.card = action.card
    if (next.belote.length > prev.belote.length) ev.belote = next.belote[next.belote.length - 1].kind
    if (next.tricks.length > prev.tricks.length) {
      const t = next.tricks[next.tricks.length - 1]
      ev.trick = { winner: t.winner!, points: t.points ?? 0, cards: t.cards }
    }
    const over = (s: State) => s.phase === 'DEAL_OVER' || s.phase === 'GAME_OVER'
    if (!over(prev) && over(next)) ev.dealOver = { result: next.lastDeal, seed: dealSeedHex(this.gameSeed, next.dealNumber) }
    if (next.phase === 'GAME_OVER' && next.winner !== null) ev.gameOver = { winner: next.winner }
    if (next.redeals > prev.redeals) {
      ev.deal = { number: next.dealNumber, dealer: next.dealer, commitment: dealCommitment(this.gameSeed, next.dealNumber), redeal: true }
    }
    return ev
  }

  private async continueDeal(conn: Conn, dealNumber: number) {
    const seat = this.seatOf(conn.playerId)
    if (!this.continueInfo || seat === null || this.continueInfo.dealNumber !== dealNumber) return
    if (!this.continueInfo.ready.includes(seat)) this.continueInfo.ready.push(seat)
    if (this.continueInfo.ready.length >= 4) return this.advanceDeal()
    this.broadcastTable()
  }

  private async advanceDeal() {
    const s = this.state
    if (!s || s.phase !== 'DEAL_OVER') return
    if (this.continueTimer) clearTimeout(this.continueTimer)
    this.continueTimer = null
    this.continueInfo = null
    const next = nextDeal(s, dealSeed(this.gameSeed, s.dealNumber + 1))
    const seq = this.seq + 1
    try {
      await appendEvent(this.id, seq, { type: 'NEXT_DEAL' })
    } catch (e) {
      if (isDuplicate(e)) return this.catchUp()
      // Base indisponible : on retente dans 2 s (l'état n'a pas bougé).
      console.error(`[table ${this.code}] NEXT_DEAL non enregistré, nouvel essai`, e)
      this.continueTimer = setTimeout(() => void this.run(() => this.advanceDeal()), 2000)
      return
    }
    this.state = next
    this.seq = seq
    this.lastEventHadTrick = false
    this.broadcastEvent({
      kind: 'nextDeal',
      deal: { number: next.dealNumber, dealer: next.dealer, commitment: dealCommitment(this.gameSeed, next.dealNumber), redeal: false },
    })
    this.afterChange()
  }

  /** Après chaque changement : bots, chronos, rappel doux, fin de donne. */
  private afterChange() {
    if (this.turnTimer) clearTimeout(this.turnTimer)
    this.turnTimer = null
    this.turnSince = null
    const s = this.state
    if (this.status !== 'PLAYING' || !s) return
    if (s.phase === 'DEAL_OVER') {
      if (!this.continueInfo || this.continueInfo.dealNumber !== s.dealNumber) {
        const ready = SEATS.filter((x) => {
          const r = this.seats[x]
          return r?.kind === 'bot' || this.rt[x].away
        })
        this.continueInfo = { dealNumber: s.dealNumber, ready, deadline: Date.now() + config.continueMs + config.trickPauseMs }
        if (this.continueTimer) clearTimeout(this.continueTimer)
        this.continueTimer = setTimeout(() => void this.run(() => this.advanceDeal()), config.continueMs + config.trickPauseMs)
        this.broadcastTable()
      }
      return
    }
    if (s.turn === null) return
    const seat = s.turn
    const rec = this.seats[seat]
    const seqAt = this.seq
    this.turnSince = Date.now()
    const pause = this.lastEventHadTrick ? config.trickPauseMs : 0
    if (rec?.kind === 'bot' || this.rt[seat].away) {
      const level: BotLevel = rec?.kind === 'bot' ? rec.level : 'ginette'
      this.turnTimer = setTimeout(() => {
        void this.run(async () => {
          if (this.seq !== seqAt || !this.state || this.state.turn !== seat) return
          const r = this.seats[seat]
          if (r?.kind === 'human' && !this.rt[seat].away) return // revenu entre-temps
          try {
            await this.commit(botAction(this.state, seat, level), r?.kind === 'human' ? 'away' : undefined)
          } catch (e) {
            console.error(`[table ${this.code}] coup de bot non enregistré, nouvel essai`, e)
            this.turnTimer = setTimeout(() => void this.run(() => this.afterChange()), 2000)
          }
        })
      }, pause + rand(config.botMinMs, config.botMaxMs))
      return
    }
    if (this.clocks) {
      this.clocks.running = seat
      this.clocks.since = Date.now() + pause
      const left = this.clocks.remaining[seat] + pause
      this.turnTimer = setTimeout(() => {
        void this.run(async () => {
          if (this.seq !== seqAt || !this.state || this.state.turn !== seat) return
          await this.commit(botAction(this.state, seat, 'ginette'), 'timeout')
        })
      }, left)
    } else {
      const nudge = () => {
        this.turnTimer = setTimeout(() => {
          void this.run(() => {
            if (this.seq !== seqAt) return
            for (const c of this.conns) c.send({ t: 'nudge', seat })
            nudge()
          })
        }, config.nudgeMs)
      }
      nudge()
    }
  }

  private quickChat(conn: Conn, id: Extract<ClientMsg, { t: 'quickChat' }>['id']) {
    const seat = this.seatOf(conn.playerId)
    if (seat === null) return
    const now = Date.now()
    if (now - (this.lastChat.get(conn.playerId) ?? 0) < 1500) return // anti-spam
    this.lastChat.set(conn.playerId, now)
    for (const c of this.conns) c.send({ t: 'chat', seat, id, at: now })
  }

  private async rematch(conn: Conn) {
    if (this.status !== 'FINISHED') return this.err(conn, 'WRONG_PHASE', 'La partie n’est pas finie.')
    if (this.seatOf(conn.playerId) === null) return this.err(conn, 'NOT_YOUR_TURN', 'Seuls les joueurs peuvent proposer une revanche.')
    if (!this.rematchCode) {
      this.rematchCode = await createRematch({ id: this.id, rules: this.rules, hostId: this.hostId, timed: this.timed, dealer: this.dealer }, this.seats as SeatRecord[])
    }
    this.broadcastTable()
  }

  // ─── Diffusion ─────────────────────────────────────────────────────────────

  info(): TableInfo {
    const s = this.state
    const seats = SEATS.map((seat): SeatOccupant | null => {
      const rec = this.seats[seat]
      if (!rec) return null
      if (rec.kind === 'bot') return { kind: 'bot', level: rec.level, name: PERSONAS[rec.level].name }
      const r = this.rt[seat]
      return { kind: 'human', playerId: rec.playerId, name: rec.name, connected: this.connected(rec.playerId), graceUntil: r.graceUntil, away: r.away }
    }) as TableInfo['seats']
    const over = s && (s.phase === 'DEAL_OVER' || s.phase === 'GAME_OVER')
    return {
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      targetScore: this.rules.targetScore,
      timed: this.timed,
      seats,
      deal: s ? { number: s.dealNumber, commitment: dealCommitment(this.gameSeed, s.dealNumber), seed: over ? dealSeedHex(this.gameSeed, s.dealNumber) : null } : null,
      continue: this.continueInfo ? { ...this.continueInfo, ready: [...this.continueInfo.ready] } : null,
      clocks: this.clocks ? { ...this.clocks, remaining: [...this.clocks.remaining] as [number, number, number, number] } : null,
      turnSince: this.turnSince,
      history: s?.history ?? [],
      rematchCode: this.rematchCode,
    }
  }

  private viewOf(conn: Conn) {
    const seat = this.seatOf(conn.playerId)
    return { seat, view: this.state ? viewFor(this.state, seat ?? 'spectator') : null }
  }

  sendState(conn: Conn) {
    const { seat, view } = this.viewOf(conn)
    conn.send({ t: 'state', seq: this.seq, mySeat: seat, view, table: this.info() })
  }

  private broadcastEvent(event: PublicEvent) {
    const table = this.info()
    for (const c of this.conns) {
      const { view } = this.viewOf(c)
      c.send({ t: 'event', seq: this.seq, event, view, table })
    }
  }

  private broadcastTable(except?: Conn) {
    const table = this.info()
    for (const c of this.conns) if (c !== except) c.send({ t: 'table', mySeat: this.seatOf(c.playerId), table })
  }

  /**
   * Le seq suivant existe déjà en base : un autre process a écrit cette partie
   * (ne devrait pas arriver avec un seul process game). On rattrape le journal
   * au lieu de boucler, puis on renvoie l'état complet à tout le monde.
   */
  private async catchUp() {
    const rows = await loadEventsAfter(this.id, this.seq)
    console.error(`[table ${this.code}] journal écrit ailleurs : rattrapage de ${rows.length} événement(s)`)
    let st = this.state!
    for (const e of rows) {
      const a = e.action as StoredAction
      st = a.type === 'NEXT_DEAL' ? nextDeal(st, dealSeed(this.gameSeed, st.dealNumber + 1)) : apply(st, stripBy(a))
      this.seq = e.seq
    }
    this.state = st
    this.continueInfo = null
    for (const c of this.conns) this.sendState(c)
    this.afterChange()
  }

  /** Libère les minuteries (éviction ou arrêt du process). */
  dispose() {
    this.closed = true
    if (this.turnTimer) clearTimeout(this.turnTimer)
    if (this.continueTimer) clearTimeout(this.continueTimer)
    for (const r of this.rt) if (r.graceTimer) clearTimeout(r.graceTimer)
    this.onEvict(this)
  }
}

function stripBy(a: Exclude<StoredAction, { type: 'NEXT_DEAL' }>): Action {
  if (a.type === 'PASS') return { type: 'PASS', seat: a.seat as Seat }
  if (a.type === 'TAKE') return { type: 'TAKE', seat: a.seat as Seat, suit: a.suit as Card['suit'] }
  return { type: 'PLAY', seat: a.seat as Seat, card: a.card as Card }
}


function isDuplicate(e: unknown) {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}
