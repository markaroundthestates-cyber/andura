// Tailwind config — NativeWind v4 (Wave 2). The theme mirrors the PWA's Pulse
// token names (bg-paper, text-ink, text-brick…) so RN screens re-skin with the
// SAME class vocabulary as the web app. Default color values = the PULSE DARK
// palette (the CEO-default look since 2026-05-27); the light palette + the
// pre-calculated color-mix() rgba results live in `lib/tokens.ts` for any
// runtime theme swap. Hex sourced 1:1 from src/styles/global.css.
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}', './lib/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Required for NativeWind manual setColorScheme() (runtime light/dark toggle).
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Pulse DARK palette (global.css [data-theme="dark"]).
        paper: '#090b13',
        'paper-2': '#0d101c',
        ink: '#f3f5fc',
        ink2: '#a7adc4',
        ink3: '#82889e',
        line: 'rgba(255,255,255,0.085)',
        'line-strong': '#5c6278',
        brick: '#9fd84a', // PRIMARY ACCENT — Palette A Deep Volt
        'brick-dark': '#ff7d6a',
        olive: '#9fd84a',
        deep: '#45c8da',
        'aqua-ink': '#45c8da',
        'ember-ink': '#f5764a',
        'on-accent': '#0a0c14',
        // Raw accent family (theme-agnostic).
        volt: '#9fd84a',
        aqua: '#45c8da',
        ember: '#f5764a',
        violet: '#a98bff',
      },
      fontFamily: {
        sans: ['Manrope'],
        display: ['SpaceGrotesk'],
        serif: ['SpaceGrotesk'],
        body: ['Manrope'],
        mono: ['SpaceMono'],
      },
      borderRadius: {
        DEFAULT: '22px',
        sm: '14px',
      },
    },
  },
  plugins: [],
};
