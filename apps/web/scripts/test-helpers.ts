/**
 * Aides et scénarios v2 pour `npm run test:db` (importé APRÈS que
 * test-concurrency.ts a pointé DATABASE_URL sur la base _test).
 * Les routes API sont appelées en direct (handlers Next) avec de vrais cookies :
 * session Better Auth, session doublette PIN, session arbitre PIN.
 */
import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { auth } from '../src/lib/accounts'
import { prisma } from '../src/lib/prisma'
import { createTournament, duplicateTournament, type CreateInput } from '../src/lib/concours'
import { anonymizeUser } from '../src/lib/users'
import * as scoreRoute from '../src/app/api/concours/[slug]/matches/[id]/score/route'
import * as overviewRoute from '../src/app/api/concours/[slug]/staff/overview/route'
import * as actionsRoute from '../src/app/api/concours/[slug]/actions/route'
import * as roundRoute from '../src/app/api/concours/[slug]/rounds/[id]/route'
import * as teamsRoute from '../src/app/api/concours/[slug]/teams/route'
import * as unlockRoute from '../src/app/api/concours/[slug]/team/unlock/route'
import * as teamMeRoute from '../src/app/api/concours/[slug]/team/me/route'
import * as refLoginRoute from '../src/app/api/concours/[slug]/referee/login/route'
import * as refereesRoute from '../src/app/api/concours/[slug]/referees/route'
import * as rolesRoute from '../src/app/api/concours/[slug]/roles/route'
import * as liveRoute from '../src/app/api/concours/[slug]/live/route'
import * as concoursRoute from '../src/app/api/concours/[slug]/route'
import * as registerRoute from '../src/app/api/concours/[slug]/register/route'
import * as createRoute from '../src/app/api/concours/route'

export type TestUser = { id: string; email: string; cookie: string; emailVerified: boolean }

const PASSWORD = 'mot-de-passe-test'

function cookieFrom(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') ?? '']
  return raw.filter(Boolean).map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ')
}

/** Inscription par l'API Better Auth (pseudo + case 16 ans), puis connexion → cookie. */
export async function signUp(email: string, username: string, name: string): Promise<TestUser> {
  await auth.api.signUpEmail({ body: { email, password: PASSWORD, name, username, ageConfirmed: true } as never })
  return signIn(email)
}

export async function signIn(email: string, password = PASSWORD): Promise<TestUser> {
  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true })
  if (!res.ok) throw new Error(`connexion refusée (${res.status})`)
  const u = await prisma.user.findUniqueOrThrow({ where: { email } })
  return { id: u.id, email, cookie: cookieFrom(res), emailVerified: u.emailVerified }
}

export async function newConcours(user: TestUser, input: Partial<CreateInput> = {}) {
  return createTournament(user, { name: 'Concours test', ...input })
}

type Handler = (req: NextRequest, ctx: { params: Record<string, string> }) => Promise<Response>
type CallRes = { status: number; data: Record<string, unknown>; cookie: string }

export async function call(handler: Handler, params: Record<string, string>, opts: { method?: string; body?: unknown; cookie?: string; path?: string } = {}): Promise<CallRes> {
  const req = new NextRequest(`http://localhost${opts.path ?? '/api/test'}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: { ...(opts.cookie ? { cookie: opts.cookie } : {}), ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), 'x-forwarded-for': '10.0.0.1' },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const res = await handler(req, { params })
  let data: Record<string, unknown> = {}
  try { data = await res.json() } catch { /* corps vide */ }
  return { status: res.status, data, cookie: cookieFrom(res) }
}

type Ctx = {
  ok: (cond: unknown, msg: string, detail?: unknown) => void
  E: typeof import('../src/lib/engine')
  prisma: typeof prisma
  getLiveState: typeof import('../src/lib/live').getLiveState
  invalidateLive: typeof import('../src/lib/live').invalidateLive
  owner: TestUser
}

export async function multiTenantSuite({ ok, E, getLiveState, invalidateLive, owner }: Ctx) {
  // ── Comptes ────────────────────────────────────────────────────────────────────
  console.log('▸ Comptes (Better Auth) : inscription, 16 ans, pseudo unique, bcrypt v1')
  {
    const noAge = await auth.api.signUpEmail({ body: { email: 'jeune@test.local', password: PASSWORD, name: 'Jeune', username: 'jeune' } as never }).catch((e) => e)
    ok(noAge instanceof Error && /16 ans/.test(String(noAge.message)), 'inscription refusée sans la case « 16 ans »', noAge?.message)
    const dupe = await auth.api.signUpEmail({ body: { email: 'autre@test.local', password: PASSWORD, name: 'Autre', username: 'orga-test', ageConfirmed: true } as never }).catch((e) => e)
    ok(dupe instanceof Error, 'pseudo déjà pris refusé')
    const u = await prisma.user.findUniqueOrThrow({ where: { email: owner.email } })
    ok(u.ageConfirmedAt !== null && u.username === 'orga-test', 'âge confirmé et pseudo enregistrés')
    const acc = await prisma.account.findFirstOrThrow({ where: { userId: u.id, providerId: 'credential' } })
    ok(acc.password?.startsWith('$2'), 'mot de passe haché en bcrypt')
    // Compte repris d'un AdminUser v1 : user + account credential avec le hash bcrypt d'origine (comme la migration SQL).
    const legacyHash = await bcrypt.hash('ancien-mdp-v1', 10)
    const legacy = await prisma.user.create({ data: { email: 'v1@test.local', name: 'Orga v1', username: 'orga-v1', emailVerified: true } })
    await prisma.account.create({ data: { id: `acc_${legacy.id}`, accountId: legacy.id, providerId: 'credential', userId: legacy.id, password: legacyHash } })
    const okLogin = await signIn('v1@test.local', 'ancien-mdp-v1').catch((e) => e)
    ok(!(okLogin instanceof Error) && okLogin.cookie.includes('session_token'), 'ancien organisateur v1 : connexion avec son mot de passe bcrypt')
    const bad = await signIn('v1@test.local', 'mauvais').catch((e) => e)
    ok(bad instanceof Error, 'mauvais mot de passe refusé')
  }

  // ── Deux concours en parallèle ────────────────────────────────────────────────────
  console.log('▸ Deux concours en parallèle : aucune fuite')
  const other = await signUp('autre-orga@test.local', 'autre-orga', 'Autre Orga')
  const A = await newConcours(owner, { name: 'Concours A' })
  const B = await newConcours(other, { name: 'Concours B' })
  ok(A.slug !== B.slug && A.slug.startsWith('concours-a-'), 'slugs uniques et lisibles', [A.slug, B.slug])
  for (let i = 0; i < 8; i++) {
    await E.createTeam(A.id, { name: `A${i + 1}` })
    await E.createTeam(B.id, { name: `B${i + 1}` })
  }
  const [ra, rb] = await Promise.all([E.generateSwissRound(A.id), E.generateSwissRound(B.id)])
  await Promise.all([E.publishSwissRound(A.id, ra, 'a'), E.publishSwissRound(B.id, rb, 'b')])
  const mA = await prisma.match.findMany({ where: { roundId: ra }, orderBy: { table: 'asc' } })
  const mB = await prisma.match.findMany({ where: { roundId: rb }, orderBy: { table: 'asc' } })
  // Les deux concours encodent en même temps (verrous indépendants).
  await Promise.all([...mA, ...mB].flatMap((m) => {
    const tid = mA.includes(m) ? A.id : B.id
    return [
      E.applyScore(tid, m.id, { kind: 'team', teamId: m.teamAId! }, { action: 'SUBMIT', us: 1100, them: 844 }),
    ]
  }))
  await Promise.all([...mA, ...mB].map((m) => E.applyScore(mA.includes(m) ? A.id : B.id, m.id, { kind: 'team', teamId: m.teamBId! }, { action: 'CONFIRM' })))
  invalidateLive(A.id); invalidateLive(B.id)
  const [lA, lB] = await Promise.all([getLiveState(A.id), getLiveState(B.id)])
  const namesA = lA.teams.map((t) => t.name)
  ok(lA.teams.length === 8 && namesA.every((n) => n.startsWith('A')), 'live A : seulement les doublettes de A', namesA)
  ok(lB.teams.every((t) => t.name.startsWith('B')) && lB.matches.every((m) => mB.some((x) => x.id === m.id)), 'live B : seulement les parties de B')
  ok(lA.progress.validated === 4 && lB.progress.validated === 4, 'les deux tours validés indépendamment')
  ok(lA.activity.some((a) => a.kind === 'LEADER') && lB.activity.some((a) => a.kind === 'LEADER'), 'annonce de fin de tour dans chaque concours')
  const cross = await E.applyScore(B.id, mA[0].id, { kind: 'staff', name: 'x' }, { action: 'REOPEN' }).catch((e) => e)
  ok(cross instanceof E.EngineError && cross.status === 404, 'moteur : partie de A introuvable via le concours B')

  // Sessions doublette : PIN de A refusé sur B.
  const teamA = await prisma.team.findUniqueOrThrow({ where: { id: mA[0].teamAId! } })
  const unlockOnB = await call(unlockRoute.POST as Handler, { slug: B.slug }, { body: { pin: teamA.pin } })
  const teamBWithSamePin = await prisma.team.findUnique({ where: { tournamentId_pin: { tournamentId: B.id, pin: teamA.pin } } })
  if (!teamBWithSamePin) ok(unlockOnB.status === 401, 'PIN de A refusé sur B')
  const unlock = await call(unlockRoute.POST as Handler, { slug: A.slug }, { body: { pin: teamA.pin, slug: teamA.slug } })
  ok(unlock.status === 200 && unlock.cookie.includes(`rb_team_${A.id}`), 'PIN de A accepté sur A (cookie scopé)')
  const meOnA = await call(teamMeRoute.GET as Handler, { slug: A.slug }, { cookie: unlock.cookie })
  ok(meOnA.status === 200, 'session doublette valable sur A')
  const meOnB = await call(teamMeRoute.GET as Handler, { slug: B.slug }, { cookie: unlock.cookie })
  ok(meOnB.status === 401, 'session doublette de A refusée sur B')
  // Même jeton recopié sous le nom de cookie de B : refusé (tid signé dans le JWT).
  const forged = unlock.cookie.replace(`rb_team_${A.id}`, `rb_team_${B.id}`)
  ok((await call(teamMeRoute.GET as Handler, { slug: B.slug }, { cookie: forged })).status === 401, 'jeton de A renommé pour B : refusé')
  const subOnB = await call(scoreRoute.POST as Handler, { slug: B.slug, id: mB[0].id }, { cookie: unlock.cookie, body: { action: 'SUBMIT', us: 1, them: 2 } })
  ok(subOnB.status === 401, 'doublette de A ne peut rien encoder sur B')

  // Arbitre PIN : créé sur A par l'organisateur, refusé sur B.
  const mkRef = await call(refereesRoute.POST as Handler, { slug: A.slug }, { cookie: owner.cookie, body: { name: 'Josiane' } })
  ok(mkRef.status === 200 && /^\d{4}$/.test(String(mkRef.data.pin)), 'organisateur crée un arbitre PIN')
  const refLogin = await call(refLoginRoute.POST as Handler, { slug: A.slug }, { body: { name: 'josiane', pin: mkRef.data.pin } })
  ok(refLogin.status === 200, 'arbitre PIN connecté sur A')
  const refOnB = await call(refLoginRoute.POST as Handler, { slug: B.slug }, { body: { name: 'Josiane', pin: mkRef.data.pin } })
  ok(refOnB.status === 401, 'arbitre de A inconnu sur B (pas d’auto-création)')
  ok((await call(overviewRoute.GET as Handler, { slug: A.slug }, { cookie: refLogin.cookie })).status === 200, 'arbitre PIN : staff de A')
  ok((await call(overviewRoute.GET as Handler, { slug: B.slug }, { cookie: refLogin.cookie })).status === 403, 'arbitre PIN de A : rien sur B')
  const refForged = refLogin.cookie.replace(`rb_ref_${A.id}`, `rb_ref_${B.id}`)
  ok((await call(overviewRoute.GET as Handler, { slug: B.slug }, { cookie: refForged })).status === 403, 'jeton arbitre de A renommé pour B : refusé')
  const refPublish = await call(actionsRoute.POST as Handler, { slug: A.slug }, { cookie: refLogin.cookie, body: { action: 'generate' } })
  ok(refPublish.status === 403, 'arbitre PIN ne génère pas de tour')

  // Organisateur de A : rien sur B.
  ok((await call(overviewRoute.GET as Handler, { slug: B.slug }, { cookie: owner.cookie })).status === 403, 'organisateur de A : pas staff de B')
  ok((await call(teamsRoute.GET as Handler, { slug: B.slug }, { cookie: owner.cookie })).status === 403, 'organisateur de A ne voit pas les PIN de B')
  const ownerScoresB = await call(scoreRoute.POST as Handler, { slug: B.slug, id: mB[0].id }, { cookie: owner.cookie, body: { action: 'REOPEN' } })
  ok(ownerScoresB.status === 401, 'organisateur de A ne touche pas aux scores de B')
  const viaWrongSlug = await call(scoreRoute.POST as Handler, { slug: A.slug, id: mB[0].id }, { cookie: owner.cookie, body: { action: 'REOPEN' } })
  ok(viaWrongSlug.status === 404, 'partie de B via l’URL de A : introuvable')

  // ── Droits par rôle ─────────────────────────────────────────────────────────────
  console.log('▸ Droits par rôle (OWNER, CO_ORGANIZER, REFEREE, inconnu)')
  {
    const ref = await signUp('arbitre@test.local', 'arbitre-compte', 'Arbitre Compte')
    const co = await signUp('co@test.local', 'co-orga', 'Co Orga')
    const nobody = await signUp('passant@test.local', 'passant', 'Passant')
    const addRef = await call(rolesRoute.POST as Handler, { slug: A.slug }, { cookie: owner.cookie, body: { username: 'Arbitre-Compte', role: 'REFEREE' } })
    ok(addRef.status === 200, 'propriétaire ajoute un arbitre par pseudo')
    const coByRef = await call(rolesRoute.POST as Handler, { slug: A.slug }, { cookie: ref.cookie, body: { username: 'co-orga', role: 'CO_ORGANIZER' } })
    ok(coByRef.status === 403, 'un arbitre n’ajoute personne')
    ok((await call(rolesRoute.POST as Handler, { slug: A.slug }, { cookie: owner.cookie, body: { username: 'co-orga', role: 'CO_ORGANIZER' } })).status === 200, 'propriétaire ajoute un co-organisateur')
    const coAddsCo = await call(rolesRoute.POST as Handler, { slug: A.slug }, { cookie: co.cookie, body: { username: 'passant', role: 'CO_ORGANIZER' } })
    ok(coAddsCo.status === 403, 'seul le propriétaire ajoute des co-organisateurs')

    // Tour 2 de A en prévisualisation : REFEREE ne publie pas, CO_ORGANIZER oui.
    const gen = await call(actionsRoute.POST as Handler, { slug: A.slug }, { cookie: co.cookie, body: { action: 'generate' } })
    ok(gen.status === 200 && typeof gen.data.roundId === 'string', 'co-organisateur génère le tour 2', gen.data)
    const rid = String(gen.data.roundId)
    ok((await call(roundRoute.POST as Handler, { slug: A.slug, id: rid }, { cookie: ref.cookie, body: { action: 'publish' } })).status === 403, 'REFEREE ne peut pas publier')
    ok((await call(actionsRoute.POST as Handler, { slug: A.slug }, { cookie: ref.cookie, body: { action: 'generate' } })).status === 403, 'REFEREE ne génère pas')
    ok((await call(refereesRoute.POST as Handler, { slug: A.slug }, { cookie: ref.cookie, body: { name: 'Pirate' } })).status === 403, 'REFEREE ne crée pas d’arbitre')
    ok((await call(concoursRoute.PATCH as Handler, { slug: A.slug }, { cookie: ref.cookie, method: 'PATCH', body: { name: 'Hack' } })).status === 403, 'REFEREE ne touche pas à la config')
    ok((await call(roundRoute.POST as Handler, { slug: A.slug, id: rid }, { cookie: nobody.cookie, body: { action: 'publish' } })).status === 403, 'non-staff ne publie pas')
    ok((await call(overviewRoute.GET as Handler, { slug: A.slug }, { cookie: nobody.cookie })).status === 403, 'non-staff ne voit pas le staff')
    ok((await call(teamsRoute.GET as Handler, { slug: A.slug }, { cookie: nobody.cookie })).status === 403, 'non-staff ne voit pas les PIN')
    ok((await call(teamsRoute.GET as Handler, { slug: A.slug })).status === 403, 'anonyme ne voit pas les PIN')
    ok((await call(roundRoute.POST as Handler, { slug: A.slug, id: rid }, { cookie: owner.cookie, body: { action: 'publish' } })).status === 200, 'propriétaire publie')
    const m2 = await prisma.match.findFirstOrThrow({ where: { roundId: rid, isBye: false } })
    const refSets = await call(scoreRoute.POST as Handler, { slug: A.slug, id: m2.id }, { cookie: ref.cookie, body: { action: 'STAFF_SET', scoreA: 1100, scoreB: 844 } })
    ok(refSets.status === 200 && refSets.data.status === 'VALIDATED', 'REFEREE (compte) tranche un score', refSets.data)
    const anonSets = await call(scoreRoute.POST as Handler, { slug: A.slug, id: m2.id }, { body: { action: 'REOPEN' } })
    ok(anonSets.status === 401, 'anonyme ne rouvre pas')
    const create = await call(createRoute.POST as Handler, {}, { body: { name: 'Sans compte' } })
    ok(create.status === 401, 'créer un concours exige un compte')
    const pub = await call(createRoute.POST as Handler, {}, { cookie: nobody.cookie, body: { name: 'Public non vérifié', visibility: 'PUBLIC' } })
    ok(pub.status === 403, 'concours PUBLIC refusé sans email vérifié')
    const unl = await call(createRoute.POST as Handler, {}, { cookie: nobody.cookie, body: { name: 'Mon concours', visibility: 'UNLISTED', preset: 'CLASSIQUE' } })
    ok(unl.status === 200, 'concours non listé accepté sans email vérifié', unl.data)
    const classique = await prisma.tournament.findUniqueOrThrow({ where: { slug: String(unl.data.slug) } })
    const cfg = classique.config as Record<string, unknown>
    ok(cfg.swissRounds === 4 && cfg.donnesPerMatch === 12 && cfg.mainBracketSize === 0, 'préréglage « classique 4 × 12 donnes »', cfg)
    const role = await prisma.tournamentRole.findFirst({ where: { tournamentId: classique.id, userId: nobody.id } })
    ok(role?.role === 'OWNER' && classique.ownerId === nobody.id, 'le créateur est OWNER')
  }

  // ── Duplication ─────────────────────────────────────────────────────────────────
  console.log('▸ Dupliquer ce concours')
  {
    await prisma.tournament.update({ where: { id: A.id }, data: { startsAt: new Date('2026-12-09T19:00:00Z'), venueName: 'Café du Commerce' } })
    const dup = await call(actionsRoute.POST as Handler, { slug: A.slug }, { cookie: owner.cookie, body: { action: 'duplicate' } })
    ok(dup.status === 200 && typeof dup.data.slug === 'string' && dup.data.slug !== A.slug, 'nouveau slug', dup.data)
    const copy = await prisma.tournament.findUniqueOrThrow({ where: { slug: String(dup.data.slug) }, include: { roles: true, referees: true, _count: { select: { teams: true, rounds: true } } } })
    const src = await prisma.tournament.findUniqueOrThrow({ where: { id: A.id } })
    ok(JSON.stringify(copy.config) === JSON.stringify(src.config), 'même config')
    ok(copy.venueName === 'Café du Commerce' && copy.startsAt?.toISOString().startsWith('2027-01-09'), 'même lieu, date + 1 mois', copy.startsAt)
    ok(copy._count.teams === 0 && copy._count.rounds === 0 && copy.phase === 'SETUP', 'sans doublettes ni tours')
    ok(copy.roles.some((r) => r.userId === owner.id && r.role === 'OWNER') && copy.roles.some((r) => r.role === 'CO_ORGANIZER'), 'propriétaire et co-organisateurs repris')
    ok(copy.referees.length === 1 && copy.referees[0].name === 'Josiane', 'arbitres PIN repris')
    ok((await prisma.team.count({ where: { tournamentId: A.id } })) === 8, 'le concours d’origine est intact')
    const refDup = await call(actionsRoute.POST as Handler, { slug: A.slug }, { cookie: refLogin.cookie, body: { action: 'duplicate' } })
    ok(refDup.status === 403, 'un arbitre ne duplique pas')
    const viaLib = await duplicateTournament(B.id, owner)
    ok(viaLib.ownerId === owner.id, 'dupliquer le concours d’un autre (si organisateur) : on en devient propriétaire')
  }

  // ── Visibilité privée & inscription en ligne ──────────────────────────────────────
  console.log('▸ Concours privé, inscription en ligne')
  {
    const P = await newConcours(owner, { name: 'Privé', visibility: 'PRIVATE', registrationMode: 'BOTH', maxTeams: 2 })
    ok((await call(liveRoute.GET as Handler, { slug: P.slug })).status === 404, 'privé : live invisible pour un anonyme')
    ok((await call(liveRoute.GET as Handler, { slug: P.slug }, { cookie: owner.cookie })).status === 200, 'privé : visible pour le staff')
    const reg = await call(registerRoute.POST as Handler, { slug: P.slug }, { body: { name: 'Les Inscrits' } })
    ok(reg.status === 404, 'privé : inscription en ligne invisible aux inconnus')
    await prisma.tournament.update({ where: { id: P.id }, data: { visibility: 'UNLISTED' } })
    const r1 = await call(registerRoute.POST as Handler, { slug: P.slug }, { body: { name: 'Les Inscrits', player1: 'Dédé' } })
    ok(r1.status === 200 && /^\d{5}$/.test(String(r1.data.pin)) && r1.cookie.includes(`rb_team_${P.id}`), 'inscription en ligne : PIN + session doublette', r1.data)
    await prisma.tournament.update({ where: { id: P.id }, data: { visibility: 'PRIVATE' } })
    ok((await call(liveRoute.GET as Handler, { slug: P.slug }, { cookie: r1.cookie })).status === 200, 'privé : visible pour une doublette inscrite')
    await prisma.tournament.update({ where: { id: P.id }, data: { visibility: 'UNLISTED' } })
    ok((await call(registerRoute.POST as Handler, { slug: P.slug }, { body: { name: 'Deuxième' } })).status === 200, '2e inscription')
    const full = await call(registerRoute.POST as Handler, { slug: P.slug }, { body: { name: 'Troisième' } })
    ok(full.status === 409, 'complet (maxTeams)', full.data)
    const onsite = await newConcours(owner, { name: 'Sur place', registrationMode: 'ONSITE' })
    ok((await call(registerRoute.POST as Handler, { slug: onsite.slug }, { body: { name: 'X' } })).status === 403, 'mode « sur place » : pas d’inscription en ligne')
    ok((await call(teamsRoute.POST as Handler, { slug: onsite.slug }, { cookie: owner.cookie, body: { name: 'Au comptoir' } })).status === 200, 'le staff inscrit au comptoir')
  }

  // ── Cache live par concours ─────────────────────────────────────────────────────
  console.log('▸ Cache live : un par concours, invalidation ciblée')
  {
    const before = await getLiveState(A.id)
    await prisma.tournament.update({ where: { id: A.id }, data: { name: 'Renommé sans invalidation' } })
    ok((await getLiveState(A.id)).tournament.name === before.tournament.name, 'cache servi (< 1,5 s)')
    invalidateLive(B.id)
    ok((await getLiveState(A.id)).tournament.name === before.tournament.name, 'invalider B ne touche pas A')
    invalidateLive(A.id)
    ok((await getLiveState(A.id)).tournament.name === 'Renommé sans invalidation', 'invalider A rafraîchit A')
    const sim = await call(actionsRoute.POST as Handler, { slug: A.slug }, { cookie: owner.cookie, body: { action: 'simulation', enabled: true } })
    ok(sim.status === 200 && (await E.isSimulationOn(A.id)) && !(await E.isSimulationOn(B.id)), 'simulation : réglage par concours')
    await E.setSimulation(A.id, false)
  }

  // ── Suppression de compte (anonymisation) ──────────────────────────────────────────
  console.log('▸ Export et suppression de compte')
  {
    const gone = await signUp('a-supprimer@test.local', 'a-supprimer', 'À Supprimer')
    const T = await newConcours(gone, { name: 'Concours orphelin' })
    await anonymizeUser(gone.id)
    const u = await prisma.user.findUniqueOrThrow({ where: { id: gone.id } })
    ok(u.name === 'Joueur supprimé' && !u.email.includes('a-supprimer') && u.deletedAt, 'nom, email et pseudo anonymisés')
    ok((await prisma.account.count({ where: { userId: gone.id } })) === 0 && (await prisma.session.count({ where: { userId: gone.id } })) === 0, 'méthodes de connexion et sessions effacées')
    ok((await prisma.tournament.findUnique({ where: { id: T.id } }))?.ownerId === gone.id, 'ses concours restent (résultats pour les autres)')
    ok((await call(overviewRoute.GET as Handler, { slug: T.slug }, { cookie: gone.cookie })).status === 403, 'ancienne session refusée')
    const relog = await signIn('a-supprimer@test.local').catch((e) => e)
    ok(relog instanceof Error, 'plus de connexion possible')
  }
}
