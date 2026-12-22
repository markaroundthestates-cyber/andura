// The app database holds health data and the sign-in token: it must not travel in the
// Google backup of the phone, nor come back stale after a reinstall. Expo's default is ON.
import { AndroidConfig } from 'expo/config-plugins';
import appJson from '../../app.json';

it('the Android manifest keeps the app out of the phone backup', () => {
  const manifest = {
    manifest: { $: {}, application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true' } }] },
  } as unknown as AndroidConfig.Manifest.AndroidManifest;
  AndroidConfig.AllowBackup.setAllowBackup(appJson.expo, manifest);
  expect(AndroidConfig.AllowBackup.getAllowBackupFromManifest(manifest)).toBe(false);
});
