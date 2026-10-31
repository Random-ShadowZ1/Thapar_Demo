/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        relay: {
          navy: '#142333',
          'navy-dark': '#0d1722',
          'navy-surface': '#1b2f44',
          teal: '#167C70',
          'teal-hover': '#12665c',
          'teal-light': '#EBF4F3',
          'teal-border': '#C3E0DC',
          bg: '#F5F7F5',
          card: '#FFFFFF',
          text: '#24332F',
          muted: '#69756F',
          border: '#E2E8E3',
          amber: '#B7791F',
          'amber-light': '#FDF8F0',
          'amber-border': '#F1DEC0',
          red: '#C45B5B',
          'red-light': '#FDF3F3',
          'red-border': '#F2C8C8',
        },
        brand: {
          50: '#f0fdf4',
          100: '#dcfce7',
          500: '#22c55e',
          600: '#16a34a',
          700: '#15803d',
        },
        clinic: {
          50: '#f8fafc',
          100: '#f1f5f9',
          200: '#e2e8f0',
          700: '#334155',
          800: '#1e293b',
          900: '#0f172a',
        }
      }
    },
  },
  plugins: [],
}

