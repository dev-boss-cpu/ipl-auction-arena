import type { Config } from 'tailwindcss';
export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        night: '#07021a', stage: '#120634', violet: { 950: '#160743', 900: '#1f0b5c', 800: '#2c1180', 700: '#3d18a8' },
        neon: '#8b5cf6', magenta: '#c026d3', gold: { 300: '#ffe08a', 400: '#f8cf55', 500: '#e8b62c', 600: '#b98a12' },
      },
      fontFamily: { display: ['"Barlow Condensed"', 'Inter', 'system-ui', 'sans-serif'], sans: ['Inter', 'system-ui', 'sans-serif'] },
      boxShadow: { gold: '0 0 0 1px rgba(248,207,85,.55), 0 0 24px rgba(248,207,85,.25)', neon: '0 0 0 1px rgba(139,92,246,.5), 0 0 30px rgba(139,92,246,.35)' },
      keyframes: { sweep: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(100%)' } }, pulseGlow: { '0%,100%': { opacity: '.55' }, '50%': { opacity: '1' } } },
      animation: { sweep: 'sweep 3.5s linear infinite', pulseGlow: 'pulseGlow 2.4s ease-in-out infinite' },
    },
  },
  plugins: [],
} satisfies Config;
