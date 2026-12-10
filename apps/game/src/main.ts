import { GameServer } from './server'
import { config } from './config'
import { prisma } from './store'

const server = new GameServer()
server
  .listen()
  .then((port) => console.log(`[game] WebSocket prêt sur ${config.host}:${port}/ws`))
  .catch((e) => {
    console.error('[game] démarrage impossible', e)
    process.exit(1)
  })

const stop = async () => {
  console.log('[game] arrêt…')
  await server.close().catch(() => {})
  await prisma.$disconnect().catch(() => {})
  process.exit(0)
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
