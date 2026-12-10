import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { username } from 'better-auth/plugins/username'
import { magicLink } from 'better-auth/plugins/magic-link'
import { nextCookies } from 'better-auth/next-js'
import bcrypt from 'bcryptjs'
import { prisma } from './prisma'
import { mailEnabled, sendMail } from './mailer'

/**
 * Comptes joueurs/organisateurs (handover §3) avec Better Auth.
 *
 * - Email + mot de passe : toujours actif. Hash **bcrypt** (et non scrypt, le
 *   défaut de Better Auth) pour que les AdminUser v1 migrés gardent leur mot
 *   de passe tel quel (le hash est recopié dans account.password).
 * - Lien magique + vérification d'email : seulement si SMTP est configuré.
 * - Google / Apple : seulement si leurs variables OAuth sont définies.
 * - Pseudo unique (plugin username), case « 16 ans » obligatoire à l'inscription.
 */

export const features = {
  email: mailEnabled,
  magicLink: mailEnabled,
  google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  apple: Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET),
}
export type AuthFeatures = typeof features

export const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,23}$/

const baseURL = process.env.BETTER_AUTH_URL ?? process.env.PUBLIC_URL ?? 'http://localhost:3000'

export const auth = betterAuth({
  appName: 'La Rebelote',
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET ?? process.env.JWT_SECRET ?? 'dev-secret-change-me-dev-secret-change-me',
  trustedOrigins: [baseURL, ...(features.apple ? ['https://appleid.apple.com'] : [])],
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  advanced: {
    // Cookies `secure` seulement en prod (test en HTTP local), comme les cookies PIN v1.
    useSecureCookies: process.env.NODE_ENV === 'production',
    cookiePrefix: 'rb',
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
    requireEmailVerification: false,
    password: {
      hash: (password) => bcrypt.hash(password, 10),
      verify: ({ hash, password }) => bcrypt.compare(password, hash),
    },
  },
  emailVerification: mailEnabled
    ? {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: async ({ user, url }) => {
          await sendMail(user.email, 'Confirme ton adresse — La Rebelote', `Bonjour ${user.name},\n\nConfirme ton adresse en ouvrant ce lien :\n${url}\n\nÀ bientôt autour du tapis !`)
        },
      }
    : undefined,
  socialProviders: {
    ...(features.google ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } } : {}),
    ...(features.apple ? { apple: { clientId: process.env.APPLE_CLIENT_ID!, clientSecret: process.env.APPLE_CLIENT_SECRET!, appBundleIdentifier: process.env.APPLE_APP_BUNDLE_IDENTIFIER } } : {}),
  },
  user: {
    additionalFields: {
      region: { type: 'string', required: false },
      ageConfirmedAt: { type: 'date', required: false, input: false },
      deletedAt: { type: 'date', required: false, input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: { enabled: process.env.NODE_ENV === 'production', window: 60, max: 60 },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-up/email') return
      const body = (ctx.body ?? {}) as Record<string, unknown>
      if (body.ageConfirmed !== true) {
        throw new APIError('BAD_REQUEST', { message: 'Il faut avoir au moins 16 ans pour créer un compte.' })
      }
      if (typeof body.username !== 'string' || !USERNAME_RE.test(body.username.toLowerCase())) {
        throw new APIError('BAD_REQUEST', { message: 'Pseudo : 3 à 24 caractères (lettres, chiffres, . _ -).' })
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        // Inscription email : la case « 16 ans » a été vérifiée dans le hook ci-dessus.
        // Google / Apple : l'interface exige la même case avant d'afficher les boutons.
        before: async (user) => ({ data: { ...user, ageConfirmedAt: new Date() } }),
      },
    },
  },
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 24,
      usernameValidator: (u) => USERNAME_RE.test(u),
    }),
    ...(features.magicLink
      ? [magicLink({
          // Pas de création de compte par lien magique : le pseudo et la case 16 ans sont requis.
          disableSignUp: true,
          sendMagicLink: async ({ email, url }) => {
            await sendMail(email, 'Ton lien de connexion — La Rebelote', `Voici ton lien de connexion (valable 5 minutes) :\n${url}`)
          },
        })]
      : []),
    nextCookies(),
  ],
})

export type SessionUser = { id: string; name: string; email: string; emailVerified: boolean; username: string | null }

/** Utilisateur connecté (cookie Better Auth), ou null. Compte supprimé = null. */
export async function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  const s = await auth.api.getSession({ headers }).catch(() => null)
  if (!s?.user) return null
  const u = s.user as typeof s.user & { username?: string | null; deletedAt?: Date | null }
  if (u.deletedAt) return null
  return { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, username: u.username ?? null }
}
