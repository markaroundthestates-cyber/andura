const { withDangerousMod, withGradleProperties } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// Release APK size: real phones are ARM (x86 builds only serve emulators, ~42 MB of
// native code), and R8 shrinks the Java/Kotlin bytecode of the release build.
const PROPS = {
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a',
  'android.enableProguardInReleaseBuilds': 'true',
};

// Classes Expo loads by name (Class.forName), which R8 would otherwise strip: the headless
// app loader runs background work (Health Connect import, background fetch) with no screen.
const KEEP = `
# withReleaseSize: loaded by reflection
-keep class * implements expo.modules.apploader.HeadlessAppLoader { *; }
-keep class expo.modules.ExpoModulesPackageList { *; }
`;

module.exports = function withReleaseSize(config) {
  config = withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(PROPS)) {
      const item = cfg.modResults.find((p) => p.type === 'property' && p.key === key);
      if (item) item.value = value;
      else cfg.modResults.push({ type: 'property', key, value });
    }
    return cfg;
  });
  return withDangerousMod(config, ['android', async (cfg) => {
    const file = path.join(cfg.modRequest.platformProjectRoot, 'app/proguard-rules.pro');
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    if (!text.includes('# withReleaseSize')) await fs.writeFile(file, text + KEEP);
    return cfg;
  }]);
};
