// Health Connect wiring the react-native-health-connect plugin does not do
// (2026-12-19, A13 / Android 14: tapping "Health" just backgrounded the app and
// Health Connect never listed Andura):
// - MainActivity must register the library's permission launcher
//   (HealthConnectPermissionDelegate.setPermissionDelegate) — without it the
//   permission request cannot start;
// - Android 14+ only lists an app that exposes the permission-usage alias
//   (VIEW_PERMISSION_USAGE + HEALTH_PERMISSIONS);
// - the library's own plugin appends its rationale intent-filter on every
//   prebuild, so duplicates are collapsed here.
// Idempotent: safe to run on an existing android/ folder.
const { withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const RATIONALE = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const ALIAS_NAME = 'ViewPermissionUsageActivity';

function withPermissionDelegate(config) {
  return withMainActivity(config, (mod) => {
    let src = mod.modResults.contents;
    if (!src.includes('HealthConnectPermissionDelegate')) {
      src = src.replace(
        /^(package [^\n]+\n)/,
        '$1\nimport dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate\n',
      );
      src = src.replace(
        /(super\.onCreate\([^)]*\)\n)/,
        '$1    HealthConnectPermissionDelegate.setPermissionDelegate(this)\n',
      );
    }
    mod.modResults.contents = src;
    return mod;
  });
}

function withManifestEntries(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application[0];
    const main = app.activity[0];

    // Collapse duplicate rationale intent-filters (the library plugin re-adds one per prebuild).
    let seenRationale = false;
    main['intent-filter'] = (main['intent-filter'] || []).filter((f) => {
      const isRationale = (f.action || []).some((a) => a.$['android:name'] === RATIONALE);
      if (!isRationale) return true;
      if (seenRationale) return false;
      seenRationale = true;
      return true;
    });

    app['activity-alias'] = app['activity-alias'] || [];
    if (!app['activity-alias'].some((a) => a.$['android:name'] === ALIAS_NAME)) {
      app['activity-alias'].push({
        $: {
          'android:name': ALIAS_NAME,
          'android:exported': 'true',
          'android:targetActivity': '.MainActivity',
          'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
            category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
          },
        ],
      });
    }
    return mod;
  });
}

module.exports = (config) => withManifestEntries(withPermissionDelegate(config));
