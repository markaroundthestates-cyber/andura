// Health Connect wiring the react-native-health-connect plugin does not do
// (2026-12-19, A13 / Android 14: tapping "Health" just backgrounded the app and
// Health Connect never listed Andura):
// - MainActivity must register the library's permission launcher
//   (HealthConnectPermissionDelegate.setPermissionDelegate) — without it the
//   permission request cannot start;
// - Android 14+ only lists an app that exposes the permission-usage alias
//   (VIEW_PERMISSION_USAGE + HEALTH_PERMISSIONS);
// - the library's own plugin appends its rationale intent-filter on every
//   prebuild, so duplicates are collapsed here;
// - Health Connect's "privacy policy" link starts MainActivity with one of those two
//   actions, which opened the home screen: they become the deep link to /privacy (a
//   public route, so it works signed out too).
// Idempotent: safe to run on an existing android/ folder.
const { withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const RATIONALE = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const PERMISSION_USAGE = 'android.intent.action.VIEW_PERMISSION_USAGE';
const ALIAS_NAME = 'ViewPermissionUsageActivity';
const POLICY_URL = 'andura:///privacy';

/** Cold start: the intent is rewritten before React Native reads the initial URL.
 *  Already running (singleTask): the same, in onNewIntent. */
function addPolicyLink(src) {
  if (src.includes('policyIntent')) return src;
  const out = src
    .replace(/^(package [^\n]+\n)/, '$1\nimport android.content.Intent\nimport android.net.Uri\n')
    .replace(/( *)(super\.onCreate\()/, '$1setIntent(policyIntent(intent))\n$1$2')
    .replace(
      /(class MainActivity : ReactActivity\(\) \{\n)/,
      `$1  /** Health Connect asks for the privacy policy: open that page, not the home screen. */
  private fun policyIntent(from: Intent): Intent =
    if (from.action == "${RATIONALE}" || from.action == "${PERMISSION_USAGE}")
      Intent(Intent.ACTION_VIEW, Uri.parse("${POLICY_URL}"), this, MainActivity::class.java)
    else from

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(policyIntent(intent))
  }

`,
    );
  // A changed template must fail the prebuild, not ship an app without the link.
  if ((out.match(/policyIntent\(/g) || []).length !== 3) throw new Error('withHealthConnectAndroid: MainActivity template changed');
  return out;
}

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
    mod.modResults.contents = addPolicyLink(src);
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
            action: [{ $: { 'android:name': PERMISSION_USAGE } }],
            category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
          },
        ],
      });
    }
    return mod;
  });
}

module.exports = (config) => withManifestEntries(withPermissionDelegate(config));
module.exports.addPolicyLink = addPolicyLink;
