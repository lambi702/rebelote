import type { BotLevel } from './protocol'

/** Les Habitués du Café (handover v2 §7.1) disponibles en phase 1. */
export type Persona = { level: BotLevel; name: string; short: string; tagline: string; style: string }

export const PERSONAS: Record<BotLevel, Persona> = {
  ginette: {
    level: 'ginette',
    name: 'Mémé Ginette',
    short: 'Ginette',
    tagline: '« C’est quoi l’atout, déjà ? »',
    style: 'Gentille, distraite. Idéale pour apprendre.',
  },
  dede: {
    level: 'dede',
    name: 'Dédé du comptoir',
    short: 'Dédé',
    tagline: '« J’ai le valet, j’y vais ! »',
    style: 'Prend trop souvent, joue au panache.',
  },
  josiane: {
    level: 'josiane',
    name: 'Josiane',
    short: 'Josiane',
    tagline: '« On ne me la fait pas, à moi. »',
    style: 'Prudente, compte les atouts, défend dur.',
  },
}

export const BOT_LEVELS: BotLevel[] = ['ginette', 'dede', 'josiane']
