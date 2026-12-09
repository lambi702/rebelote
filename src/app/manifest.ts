import type { MetadataRoute } from 'next'

// "Ajouter à l'écran d'accueil" sur les téléphones des joueurs.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'La Rebelote — tournoi de belote',
    short_name: 'La Rebelote',
    description: 'Appariements, scores, classement et tableaux en direct.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0d3b2e',
    theme_color: '#2b1d14',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
  }
}
