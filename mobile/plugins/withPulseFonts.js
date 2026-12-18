const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// Android resolves assets/fonts/<family>[_bold].ttf synchronously, including
// the first render. Keep the Expo font aliases used by React Native styles.
async function installPulseFonts(androidRoot) {
  const dir = path.join(androidRoot, 'app/src/main/assets/fonts');
  await fs.mkdir(dir, { recursive: true });
  for (const weight of ['500Medium', '600SemiBold']) {
    await fs.copyFile(require.resolve('@expo-google-fonts/manrope/' + weight + '/Manrope_' + weight + '.ttf'),
      path.join(dir, 'Manrope-' + weight.slice(3) + '.ttf'));
  }
  const fonts = {
    SpaceGrotesk: 'space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf',
    Manrope: 'manrope/400Regular/Manrope_400Regular.ttf',
    SpaceMono: 'space-mono/400Regular/SpaceMono_400Regular.ttf',
  };
  for (const [family, regular] of Object.entries(fonts)) {
    const bold = regular.replaceAll('400Regular', '700Bold');
    for (const [suffix, file] of [['', regular], ['_bold', bold], ['-Bold', bold]]) {
      await fs.copyFile(require.resolve('@expo-google-fonts/' + file), path.join(dir, family + suffix + '.ttf'));
    }
  }
}

module.exports = (config) => withDangerousMod(config, ['android', async (mod) => {
  await installPulseFonts(mod.modRequest.platformProjectRoot);
  return mod;
}]);

if (require.main === module) installPulseFonts(path.resolve(__dirname, '../android'));
