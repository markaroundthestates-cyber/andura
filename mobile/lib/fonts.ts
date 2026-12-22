// ══ PULSE FONT LOADER (RN port) ════════════════════════════════════════════
// Bundles the three Pulse font families offline via @expo-google-fonts (.ttf):
//   - Space Grotesk → display/headings (`font-display`)
//   - Manrope       → body (`font-body`)
//   - Space Mono    → labels/mono numerals (`font-mono`)
export const USE_PULSE_FONTS = true;

export function pulseFontMap(): Record<string, number> {
  if (!USE_PULSE_FONTS) return {};
  return {
    SpaceGrotesk: require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
    'SpaceGrotesk-Medium': require('@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf'),
    'SpaceGrotesk-SemiBold': require('@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf'),
    'SpaceGrotesk-Bold': require('@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf'),
    Manrope: require('@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf'),
    'Manrope-Medium': require('@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf'),
    'Manrope-SemiBold': require('@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf'),
    'Manrope-Bold': require('@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf'),
    SpaceMono: require('@expo-google-fonts/space-mono/400Regular/SpaceMono_400Regular.ttf'),
    'SpaceMono-Bold': require('@expo-google-fonts/space-mono/700Bold/SpaceMono_700Bold.ttf'),
    // Signature display face: day titles, exercise names, big numbers (condensed packs).
    Anton: require('@expo-google-fonts/anton/400Regular/Anton_400Regular.ttf'),
  };
}
