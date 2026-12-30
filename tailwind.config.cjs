/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 50: '#eef3fa', 100: '#d9e3f3', 600: '#1f4a8a', 700: '#173a6f', 800: '#112c55', 900: '#0b1f3d' },
        surface: '#f5f6f8'
      },
      fontFamily: { sans: ['"Segoe UI"', 'system-ui', 'sans-serif'] }
    }
  },
  plugins: []
}
