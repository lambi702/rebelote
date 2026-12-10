/**
 * Serveur HTTP (santé) + WebSocket (`/ws?ticket=…`). Une seule instance de
 * process : les tables vivent dans `tables` (code → Table). Voir AGENTS.md
 * (écart : pas de Redis tant qu'il n'y a qu'un process).
 */
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import { ClientMsgZ, PROTOCOL_VERSION, TABLE_CODE_RE, type ServerMsg } from '@rebelote/shared'
import { config } from './config'
import { verifyTicket } from './ticket'
import { Table, type Conn } from './table'
import { listPlayingCodes, loadGameByCode, prisma, seatFromRow } from './store'

export class GameServer {
  readonly tables = new Map<string, Table>()
  private loading = new Map<string, Promise<Table | null>>()
  private http: Server
  private wss: WebSocketServer
  private sweeper: NodeJS.Timeout | null = null
  private heartbeat: NodeJS.Timeout | null = null

  constructor() {
    this.http = createServer((req, res) => {
      if (req.url === '/health' || req.url === '/ws/health') {
        prisma.$queryRaw`SELECT 1`
          .then(() => {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: true, tables: this.tables.size }))
          })
          .catch(() => {
            res.writeHead(503, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: false }))
          })
        return
      }
      res.writeHead(404).end()
    })
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
    this.http.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://x')
      if (url.pathname !== '/ws') return socket.destroy()
      void verifyTicket(url.searchParams.get('ticket')).then((claims) => {
        if (!claims) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
          return socket.destroy()
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, req, claims))
      })
    })
  }

  /** Charge une table (mémoire, sinon base + replay). Déduplique les chargements concurrents. */
  async getTable(code: string): Promise<Table | null> {
    const t = this.tables.get(code)
    if (t) return t
    const pending = this.loading.get(code)
    if (pending) return pending
    const p = (async () => {
      const g = await loadGameByCode(code)
      if (!g) return null
      const seats = [0, 1, 2, 3].map((i) => {
        const row = g.seats.find((s) => s.seat === i)
        return row ? seatFromRow(row) : null
      })
      const table = new Table(g, seats, (tb) => this.tables.delete(tb.code))
      table.restore(g.events)
      this.tables.set(code, table)
      return table
    })().finally(() => this.loading.delete(code))
    this.loading.set(code, p)
    return p
  }

  private onConnection(ws: WebSocket, _req: IncomingMessage, claims: { sub: string; name: string }) {
    let table: Table | null = null
    let alive = true
    let budget = 120 // messages par fenêtre de 5 s (anti-flood ; un humain en envoie 2 ou 3)
    const conn: Conn = {
      playerId: claims.sub,
      name: claims.name,
      send: (msg: ServerMsg) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
      },
    }
    ;(ws as WebSocket & { isAlive?: () => boolean; markAlive?: (v: boolean) => void }).isAlive = () => alive
    ws.on('pong', () => (alive = true))
    const refill = setInterval(() => (budget = 120), 5000)
    conn.send({ t: 'welcome', v: PROTOCOL_VERSION, me: { playerId: claims.sub, name: claims.name }, serverTime: Date.now() })

    ws.on('message', (raw) => {
      if (--budget < 0) return ws.close(4008, 'trop de messages')
      let parsed
      try {
        parsed = ClientMsgZ.safeParse(JSON.parse(String(raw)))
      } catch {
        return conn.send({ t: 'error', code: 'BAD_MESSAGE', message: 'JSON invalide' })
      }
      if (!parsed.success) return conn.send({ t: 'error', code: 'BAD_MESSAGE', message: 'Message invalide' })
      const msg = parsed.data
      if (msg.t === 'ping') return conn.send({ t: 'pong', ts: msg.ts, serverTime: Date.now() })
      if (msg.t === 'join') {
        const code = msg.code.toLowerCase()
        if (!TABLE_CODE_RE.test(code)) return conn.send({ t: 'error', code: 'NOT_FOUND', message: 'Cette table n’existe pas.' })
        void this.getTable(code)
          .then((t) => {
            if (!t) return conn.send({ t: 'error', code: 'NOT_FOUND', message: 'Cette table n’existe pas (ou plus).' })
            if (table && table !== t) void table.leave(conn)
            table = t
            void t.join(conn)
          })
          .catch((e) => {
            console.error('[join]', e)
            conn.send({ t: 'error', code: 'INTERNAL', message: 'Serveur indisponible, nouvel essai…' })
          })
        return
      }
      if (!table) return conn.send({ t: 'error', code: 'NOT_JOINED', message: 'Rejoins d’abord une table.' })
      void table.handle(conn, msg)
    })
    ws.on('close', () => {
      clearInterval(refill)
      if (table) void table.leave(conn)
    })
    ws.on('error', () => ws.terminate())
    ;(ws as WebSocket & { setDead?: () => void }).setDead = () => (alive = false)
  }

  async listen(port = config.port, host = config.host) {
    // Reprise : recharger toutes les parties en cours par replay.
    const playing = await listPlayingCodes()
    for (const { code } of playing) {
      try {
        await this.getTable(code)
      } catch (e) {
        console.error(`[boot] partie ${code} illisible`, e)
      }
    }
    if (playing.length) console.log(`[boot] ${playing.length} partie(s) reprise(s) par replay`)
    // Heartbeat WS : coupe les connexions mortes (4G qui décroche sans fermer).
    this.heartbeat = setInterval(() => {
      for (const ws of this.wss.clients) {
        const w = ws as WebSocket & { isAlive?: () => boolean; setDead?: () => void }
        if (w.isAlive && !w.isAlive()) {
          ws.terminate()
          continue
        }
        w.setDead?.()
        ws.ping()
      }
    }, 20_000)
    // Éviction des tables inactives (finies ou salles d'attente vides).
    this.sweeper = setInterval(() => {
      const now = Date.now()
      for (const t of this.tables.values()) {
        if (t.conns.size === 0 && t.status !== 'PLAYING' && now - t.lastActivity > config.idleEvictMs) t.dispose()
      }
    }, 60_000)
    await new Promise<void>((resolve) => this.http.listen(port, host, resolve))
    const addr = this.http.address()
    return typeof addr === 'object' && addr ? addr.port : port
  }

  /** Arrêt propre (ou brutal pour les tests de reprise : `hard` ne vide rien). */
  async close() {
    if (this.heartbeat) clearInterval(this.heartbeat)
    if (this.sweeper) clearInterval(this.sweeper)
    for (const t of [...this.tables.values()]) t.dispose()
    for (const ws of this.wss.clients) ws.terminate()
    await new Promise<void>((resolve) => this.http.close(() => resolve()))
  }
}
