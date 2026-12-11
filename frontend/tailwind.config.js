/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
        serif: ['Playfair Display', 'Georgia', 'serif'],
      },
      colors: {
        nsBg: '#080711',
        nsSurface: '#121022',
        nsPurple: '#8B5CF6',
        nsPurpleDeep: '#6D28D9',
        nsYellow: '#FACC15',
        nsGold: '#EAB308',
        nsWhite: '#F5F3FF',
        nsMuted: '#9B96B0',
      },
    },
  },
  plugins: [],
}
