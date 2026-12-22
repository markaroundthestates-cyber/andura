// Health Connect's "privacy policy" link used to land on the home screen: MainActivity
// turns its two intents into the /privacy deep link, cold (onCreate) and warm (onNewIntent).
const { addPolicyLink } = require('../../plugins/withHealthConnectAndroid');

const TEMPLATE = `package app.andura.mobile

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }
}
`;

describe('MainActivity privacy policy link', () => {
  const out: string = addPolicyLink(TEMPLATE);

  it('maps both Health Connect actions to the privacy page', () => {
    expect(out).toContain('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE');
    expect(out).toContain('android.intent.action.VIEW_PERMISSION_USAGE');
    expect(out).toContain('Uri.parse("andura:///privacy")');
    expect(out.match(/^import android\.(content\.Intent|net\.Uri)$/gm)).toHaveLength(2);
  });

  it('cold start: before React Native reads the initial URL', () => {
    expect(out.indexOf('setIntent(policyIntent(intent))')).toBeGreaterThan(0);
    expect(out.indexOf('setIntent(policyIntent(intent))')).toBeLessThan(out.indexOf('super.onCreate(null)'));
  });

  it('already running: the new intent is mapped too', () => {
    expect(out).toContain('super.onNewIntent(policyIntent(intent))');
  });

  it('runs once on an existing android folder, and refuses a template it does not know', () => {
    expect(addPolicyLink(out)).toBe(out);
    expect(() => addPolicyLink('package x\nclass Other {}')).toThrow(/template changed/);
  });
});
