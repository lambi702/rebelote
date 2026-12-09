/**
 * Secours : crée (ou réinitialise) un compte organisateur depuis le terminal.
 *   docker compose exec web npx tsx scripts/create-admin.ts email@exemple.be "Prénom"
 * Le mot de passe est saisi en masqué (jamais en argument ni dans l'historique).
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
  const [email, ...nameParts] = process.argv.slice(2)
  const displayName = nameParts.join(' ').trim()
  if (!email || !displayName) {
    console.error('Usage : npx tsx scripts/create-admin.ts email@exemple.be "Prénom"')
    process.exit(1)
  }
  const password = await askHidden('Mot de passe (8 caractères min.) : ')
  if (password.length < 8) { console.error('Trop court.'); process.exit(1) }
  const prisma = new PrismaClient()
  const passwordHash = await bcrypt.hash(password, 10)
  await prisma.adminUser.upsert({
    where: { email: email.toLowerCase() },
    create: { email: email.toLowerCase(), displayName, passwordHash },
    update: { displayName, passwordHash },
  })
  await prisma.$disconnect()
  console.log(`✓ Organisateur ${email.toLowerCase()} prêt.`)
}

main()
