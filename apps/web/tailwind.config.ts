import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Abril Fatface"', 'Georgia', 'serif'],
        sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
        mono: ['"DM Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        rb: {
          felt: '#0d3b2e', // feutrine verte (fond principal)
          felt2: '#124a3a', // panneaux
          felt3: '#17594a', // panneaux survolés
          wood: '#2b1d14', // bois comptoir (header, bandeaux)
          wood2: '#3d2a1c',
          paper: '#f3ead7', // papier crème (cartes, feuille de marque)
          paper2: '#e6dbc2',
          ink: '#1b1b1b', // encre noire (texte sur papier)
          red: '#c8102e', // rouge carte ♥ ♦
          brass: '#c9a227', // laiton / or (accents, carte maître, 1er)
          brass2: '#e6c65c',
          green: '#3ddc84', // validé
          amber: '#ffb020', // en attente de confirmation
        },
      },
    },
  },
  plugins: [],
}
export default config
