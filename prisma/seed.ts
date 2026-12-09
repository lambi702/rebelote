/**
 * Données de DÉMO — ⚠️ ne JAMAIS lancer en prod une fois les vraies
 * inscriptions faites : purge TOUT (doublettes, tours, comptes de démo).
 *   SEED_TEAMS=24 npx tsx prisma/seed.ts
 * Pour la prod : /staff/config → zone dangereuse.
 */
import { PrismaClient, type Prisma } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { defaultConfig } from '../src/lib/tournament/config'

const prisma = new PrismaClient()

export const FUNNY_NAMES = [
  'Les Valets de Cœur', 'Belote et Rebelote', 'Capot ou pas Capot', 'Dix de Der', 'Les Rois du Pique',
  'Les Dames de Trèfle', 'Atout Cœur', 'Les As du Comptoir', 'Pas de Belote sans Rebelote', 'Les Neuf de Carreau',
  'Les Sans-Atout', 'Les Ramasseurs de Plis', 'Les Tireurs de Valet', 'La Der des Ders', 'Les Pique-Assiettes',
  'Carreau Magique', 'Les Trèfles à Quatre Feuilles', 'Les Maîtres du Neuf', 'Les Fanas du Tapis', 'Le Pli Parfait',
  'Les Chicaneurs', 'Les Coupeurs de Carreau', 'Les Mauvais Perdants', 'Les Rois de la Défausse', 'Les Annonceurs',
  'Cartes sur Table', 'Les Joueurs de Comptoir', 'Les Belotiers', "L'Atout Charme", 'Les Bras Cassés',
  'Les Dix de Pique', 'Le Carré de Valets', 'La Tierce Majeure', 'Les Petits Rois', 'Les As de la Bière',
  'Les Mousse-Tiquaires', 'La Pils Gagnante', 'Les Gueuze Boys', 'Les Trappistes', 'Le Dernier Pli',
  'Les Capoteurs', 'Les Belotes à Mémé', 'La Main Chaude', 'Les Mains Pleines', 'Les Cœurs Brisés',
  'Les Valets Noirs', 'Le Neuf Maître', 'Les Plis Malins', 'Les Dames en Rouge', 'Les Tapis Verts',
  'Les Chope-Toujours', 'Les Habitués', "Le Comptoir d'Atout", 'Les Sous-Bocks', 'Les Ronds de Bière',
  'Les Défausseurs', 'La Belle Équipe', 'Les Coinche-Pas', 'Les Rebelles du Trèfle', 'Les Joyeux Perdants',
  'Les Maîtres Carreau', 'Les Atouts Maîtres', 'Les Fins de Donne', 'Les Plis du Lundi',
]
const SUITS = ['♠', '♥', '♦', '♣']
const COLORS = ['#c8102e', '#e8590c', '#f2b705', '#f5f0e1', '#7c3aed', '#2563eb', '#0ea5e9', '#14b8a6', '#84cc16', '#db2777', '#a16207', '#1f2937']

async function main() {
  const n = Math.max(2, Math.min(64, Number(process.env.SEED_TEAMS ?? 16)))
  console.log(`Purge et seed de démo : ${n} doublettes…`)
  await prisma.tournament.deleteMany()
  await prisma.setting.deleteMany()
  await prisma.referee.deleteMany()

  const t = await prisma.tournament.create({
    data: { name: 'La Rebelote', subtitle: 'Café du Commerce · soirée de démo', config: defaultConfig() as unknown as Prisma.InputJsonValue },
  })
  const pins = new Set<string>()
  for (let i = 0; i < n; i++) {
    let pin = ''
    do pin = String(10000 + Math.floor(Math.random() * 90000))
    while (pins.has(pin))
    pins.add(pin)
    const name = FUNNY_NAMES[i % FUNNY_NAMES.length] + (i >= FUNNY_NAMES.length ? ` ${Math.floor(i / FUNNY_NAMES.length) + 1}` : '')
    await prisma.team.create({
      data: {
        tournamentId: t.id, name, pin, seedOrder: i + 1,
        slug: `${name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 40)}-${(i + 1).toString(36)}${Math.random().toString(36).slice(2, 5)}`,
        suit: SUITS[i % 4], color: COLORS[(i * 5) % COLORS.length],
      },
    })
  }

  // Comptes de démo : identifiants publics → à supprimer avant la prod.
  const email = process.env.SEED_ADMIN_EMAIL ?? 'orga@rebelote.local'
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'rebelote-demo'
  await prisma.adminUser.upsert({
    where: { email },
    create: { email, displayName: 'Orga (démo)', passwordHash: await bcrypt.hash(password, 10) },
    update: { passwordHash: await bcrypt.hash(password, 10) },
  })
  await prisma.referee.create({ data: { name: 'Arbitre', pinHash: await bcrypt.hash('1234', 10) } })
  console.log(`✓ ${n} doublettes · organisateur ${email} / ${password} · arbitre « Arbitre » / 1234`)
}

main().finally(() => prisma.$disconnect())
