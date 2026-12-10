import nodemailer from 'nodemailer'

/**
 * Envoi d'emails (lien magique, vérification d'adresse). Désactivé tant que
 * SMTP_HOST et SMTP_FROM ne sont pas définis : les fonctionnalités qui en
 * dépendent sont alors masquées (voir `features`).
 */
export const mailEnabled = Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM)

let transport: ReturnType<typeof nodemailer.createTransport> | null = null

export async function sendMail(to: string, subject: string, text: string) {
  if (!mailEnabled) throw new Error('Envoi d’email non configuré (SMTP_HOST / SMTP_FROM)')
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? '' } : undefined,
  })
  await transport.sendMail({ from: process.env.SMTP_FROM, to, subject, text })
}
