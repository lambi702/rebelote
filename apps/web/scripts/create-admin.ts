/**
 * Secours : crée (ou réinitialise le mot de passe d') un COMPTE depuis le terminal.
 *   docker compose exec web npx tsx scripts/create-admin.ts email@exemple.be "Prénom" [pseudo]
 * Le mot de passe est saisi en masqué (jamais en argument ni dans l'historique).
 * Hash bcrypt, comme les comptes Better Auth de l'app. Email considéré vérifié
 * (créé par l'admin du serveur) : peut publier des concours publics.
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { createInterface } from 'node:readline'

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    const write = (rl as unknown as { _writeToOutput: (s: string) => void })
    const original = write._writeToOutput.bind(rl)
    let asked = false
    write._writeToOutput = (s: string) => { if (!asked) { original(s); asked = true } else original('*') }
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer) })
  })
}

async function main() {
  const [rawEmail, displayName, rawUsername] = process.argv.slice(2)
  if (!rawEmail || !displayName) {
    console.error('Usage : npx tsx scripts/create-admin.ts email@exemple.be "Prénom" [pseudo]')
    process.exit(1)
  }
  const email = rawEmail.toLowerCase()
  const username = (rawUsername ?? displayName).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9_.-]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 24)
  const password = await askHidden('Mot de passe (8 caractères min.) : ')
  if (password.length < 8) { console.error('Trop court.'); process.exit(1) }
  const prisma = new PrismaClient()
  const hash = await bcrypt.hash(password, 10)
  const existing = await prisma.user.findUnique({ where: { email } })
  const user = existing ?? await prisma.user.create({
    data: { email, name: displayName, username, displayUsername: username, emailVerified: true, ageConfirmedAt: new Date() },
  })
  await prisma.account.deleteMany({ where: { userId: user.id, providerId: 'credential' } })
  await prisma.account.create({ data: { userId: user.id, accountId: user.id, providerId: 'credential', password: hash } })
  await prisma.$disconnect()
  console.log(`✓ Compte ${email} (@${user.username}) prêt.`)
}

main()
