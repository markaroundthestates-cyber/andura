// Tailwind config — NativeWind v4. Layout, fonts and radii only; colours come from
// useTheme() (lib/theme.ts).
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './components/**/*.{js,jsx,ts,tsx}', './lib/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Required for NativeWind manual setColorScheme() (runtime light/dark toggle).
  darkMode: 'class',
  theme: {
    extend: {
      // No colours here on purpose: a class is fixed at build time and cannot follow the
      // theme. Read them from useTheme() (lib/theme.ts).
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
