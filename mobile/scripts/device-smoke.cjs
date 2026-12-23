#!/usr/bin/env node
// Device smoke: walks every main screen on every theme of the app installed on a
// connected Android phone, saves a screenshot of each, checks the app never died or
// threw, and (with --baseline) compares each screen with an earlier run.
//
//   node scripts/device-smoke.cjs --out <dir> [--baseline <dir>] [--themes a,b] [--lite]
//   env: ADB (path to adb, default "adb"), ANDROID_SERIAL (which phone)
//
// Read-only for the account: it only navigates (deep links + taps by testID), never
// starts a session or edits anything. It does change the app's theme while it runs
// and puts back the one that was active (pass --themes to limit).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i < 0 ? dflt : args[i + 1]; };
const OUT = path.resolve(opt('out', 'device-smoke-out'));
const BASE = opt('baseline', null) && path.resolve(opt('baseline'));
const LITE = args.includes('--lite');
const PKG = 'app.andura.mobile';
const ALL_THEMES = ['andura', 'malevolent-shrine', 'iron-judgment', 'heavenly-restriction', 'shadow-monarch', 'the-one', 'unlimited-void'];
const THEMES = (opt('themes', '') || ALL_THEMES.join(',')).split(',').filter(Boolean);

const ADB = process.env.ADB || 'adb';
const serial = process.env.ANDROID_SERIAL ? ['-s', process.env.ANDROID_SERIAL] : [];
const adb = (...a) => execFileSync(ADB, [...serial, ...a], { maxBuffer: 64 << 20 });
const sh = (cmd) => adb('shell', cmd).toString().trim();
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function dump() { return adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString(); }
/** Tap the element whose resource-id (testID) is `id`; false when it is not on screen. */
function tapId(id) {
  const m = dump().match(new RegExp(`resource-id="${id}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));
  if (!m) return false;
  const [x1, y1, x2, y2] = m.slice(1).map(Number);
  sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
  return true;
}
function open(route, ms = 4500) { sh(`am start -a android.intent.action.VIEW -d "andura://app/${route}" ${PKG}`); sleep(ms); }
function shot(file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, adb('exec-out', 'screencap', '-p')); }
function pid() { return sh(`pidof ${PKG}`); }

// Screens: [name, route, then an optional testID to tap].
const SCREENS = [
  ['coach', 'antrenor'],
  ['progress-recovery', 'progres', 'focus-recovery'],
  ['progress-body', 'progres', 'focus-body'],
  ['progress-strength', 'progres', 'focus-strength'],
  ['progress-nutrition', 'progres', 'focus-nutrition'],
  ['history', 'istoric'],
  ['records', 'istoric/pr-wall'],
  ['account', 'cont'],
  ['appearance', 'cont/settings-appearance'],
  ['exercise-library', 'cont/exercise-library'],
  ['workout-preview', 'antrenor/workout-preview', null, 8000],
];

function activeTheme() {
  open('cont/settings-appearance', 3000);
  const m = dump().match(/resource-id="skin-([a-z-]+)"[^>]*selected="true"|resource-id="skin-([a-z-]+)"[^>]*checked="true"/);
  return m ? (m[1] || m[2]) : null;
}
// Full/Lite as the owner had it. The switch shows only under a character theme, so it is read
// at the first one and put back before leaving the last one.
let ownMode = null;
let lastSkin = null;
function pickTheme(id, mode = LITE ? 'lite' : 'full') {
  open('cont/settings-appearance', 3000);
  if (!tapId(`skin-${id}`)) { sh('input swipe 360 1200 360 500 300'); sleep(800); if (!tapId(`skin-${id}`)) return false; }
  sleep(2500);
  if (id !== 'andura') {
    lastSkin = id;
    if (!ownMode) ownMode = (dump().match(/resource-id="skin-mode-(full|lite)"[^>]*checked="true"/) || [])[1]
      || (dump().match(/checked="true"[^>]*resource-id="skin-mode-(full|lite)"/) || [])[1] || null;
    if (mode) tapId(`skin-mode-${mode}`);
  }
  sleep(1500);
  return true;
}

/** Fraction of pixels that changed beyond a small tolerance, status bar excluded. */
async function diff(a, b) {
  const sharp = require('sharp');
  const load = (f) => sharp(f).resize(180, 400, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const [x, y] = await Promise.all([load(a), load(b)]);
  let changed = 0, total = 0;
  for (let i = 180 * 3 * 14; i < x.length; i += 3) {
    total++;
    if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 60) changed++;
  }
  return changed / total;
}

(async () => {
  // A fresh process: a running one can hold a stale config (font scale, theme) and
  // make the whole run differ from the baseline for no reason in the code.
  sh(`am force-stop ${PKG}`);
  sh('logcat -c');
  sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  sleep(12000);
  const startPid = pid();
  const before = activeTheme();
  const report = [];
  for (const theme of THEMES) {
    if (!pickTheme(theme)) { report.push({ theme, screen: '-', problem: 'theme not found in picker' }); continue; }
    for (const [name, route, tap, wait] of SCREENS) {
      // The Focus tabs exist only under a character theme; the standard one is a single page.
      if (tap && theme === 'andura' && tap.startsWith('focus-') && name !== 'progress-recovery') continue;
      open(route, wait);
      if (tap && theme !== 'andura' && !tapId(tap)) report.push({ theme, screen: name, problem: `no ${tap} on screen` });
      if (tap) sleep(1800);
      const file = path.join(OUT, theme, name + '.png');
      shot(file);
      const row = { theme, screen: name };
      if (BASE && fs.existsSync(path.join(BASE, theme, name + '.png'))) row.changed = +(await diff(path.join(BASE, theme, name + '.png'), file)).toFixed(3);
      report.push(row);
      process.stdout.write('.');
    }
  }
  if (lastSkin && ownMode) pickTheme(lastSkin, ownMode);
  else if (lastSkin) console.log('\nWARNING: could not read Full/Lite, check it by hand');
  if (before) pickTheme(before, ownMode);
  const endPid = pid();
  // Only the app's own process: other apps' noise (and this very grep) stay out.
  const errors = endPid ? sh(`logcat -d -v brief --pid=${endPid} | grep -E "FATAL EXCEPTION|ClassNotFoundException|NoSuchMethodError|ReactNativeJS.*(Error|TypeError)" | head -40 || true`) : 'app died';
  const summary = {
    pid: startPid === endPid ? 'stable' : `CHANGED ${startPid} -> ${endPid || 'dead'}`,
    errors: errors ? errors.split('\n') : [],
    screens: report,
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(summary, null, 2));
  console.log(`\nprocess: ${summary.pid}; errors: ${summary.errors.length}`);
  for (const r of report.filter((r) => r.problem || r.changed > 0.08)) console.log(r.theme, r.screen, r.problem || `changed ${r.changed}`);
  console.log('report: ' + path.join(OUT, 'report.json'));
  process.exit(summary.pid === 'stable' && summary.errors.length === 0 ? 0 : 1);
})();
