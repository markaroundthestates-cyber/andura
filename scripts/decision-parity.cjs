// Run from the native checkout. Pass the independently checked-out web root.
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const web = path.resolve(process.argv[2]);
const deps = createRequire(path.join(web, 'package.json'));
const native = path.resolve(__dirname, '..');

if (!process.argv[3]) {
  assert.notEqual(web, native);
  function run(platform) {
    const child = spawnSync(process.execPath, [__filename, web, platform], {
      encoding: 'utf8', env: { ...process.env, TZ: 'Europe/Bucharest' },
    });
    if (child.status !== 0) throw Error(child.stderr + child.stdout);
    return JSON.parse(child.stdout.split('PARITY_RESULT:').pop());
  }
  const pwa = run('web');
  assert.deepStrictEqual(run('native'), pwa);
  console.log('Decision parity OK', pwa.score, pwa.plan.sessionType, pwa.plan.exerciseCount, 'partial restore', pwa.partial?.sessionType, pwa.partial?.exerciseCount, 'without readiness', pwa.missing?.sessionType, 'shifted', pwa.shifted.sessionType, pwa.shifted.exerciseCount);
} else {
  replay().catch(e => { console.error(e); process.exit(1); });
}

async function replay() {
  const rn = process.argv[3] === 'native';
  const root = rn ? native : web;
  const { JSDOM } = deps('jsdom');
  const { DatabaseSync } = require('node:sqlite');
  const clock = Date.parse('2026-12-18T13:51:00+02:00');
  const RealDate = Date;
  global.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  };
  if (rn) {
    global.window = global;
    delete global.localStorage;
    // Simulate Android Hermes small-ICU where 'sv' falls back to en-US MM/DD/YYYY,
    // plus real @op-engineering/op-sqlite v16 where execute() is async Promise.
    const origToLocaleDateString = global.Date.prototype.toLocaleDateString;
    global.Date.prototype.toLocaleDateString = function (locale, ...rest) {
      if (locale === 'sv' || locale === 'sv-SE') {
        return origToLocaleDateString.call(this, 'en-US', ...rest);
      }
      return origToLocaleDateString.call(this, locale, ...rest);
    };
    const db = new DatabaseSync(':memory:');
    global.openTestDb = () => ({
      executeSync(sql, args = []) {
        const stmt = db.prepare(sql);
        const upper = String(sql).trim().toUpperCase();
        if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA TABLE_INFO') || (upper.startsWith('PRAGMA USER_VERSION') && !upper.includes('='))) {
          return { rows: stmt.all(...args) };
        }
        const info = stmt.run(...args);
        return { rows: [], insertId: Number(info.lastInsertRowid ?? 0) };
      },
      execute(sql, args = []) {
        return Promise.resolve(this.executeSync(sql, args));
      },
      close() {},
    });
  } else {
    const { window } = new JSDOM('', { url: 'https://test.invalid' });
    window.Date = global.Date;
    Object.assign(global, { window, document: window.document, CustomEvent: window.CustomEvent });
    Object.defineProperty(global, 'localStorage', { value: window.localStorage, configurable: true });
  }
  const profile = { experience: 'intermediar', frequency: '5', weight: 80, targetWeight: 75, height: 180, age: 35, sex: 'm', goal: 'forta' };
  const history = Array.from({ length: 10 }, (_, i) => {
    const ts = clock - (i * 4 + 1) * 86400000;
    return { ts, exercises: [{ exerciseName: 'Bench Press',
      sets: [{ timestamp: ts, kg: 80 - i, reps: 8 }] }], rating: 3 };
  }).reverse(); // Oldest first, as the store keeps it (finishSession appends, hydrate sorts by ts).
  const days = ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'];
  const snapshot = {
    readiness: { '2026-12-18': 3 },
    kcals: { '2026-12-17': 3500 }, prots: { '2026-12-17': 200 },
    weights: { '2026-12-17': 80 },
    sf_userConfig: profile, 'unavailable-equipment': ['smith'],
    wv2: {
      schedule: { data: { weekStartISO: '2026-12-14', days, editedAt: clock - 1000 } },
      settings: { updatedAt: clock - 1000, data: { unitSystem: 'lb' } },
      workout: { data: { sessionsHistory: history } },
      onboarding: { data: { completed: true, completedAt: clock - 1000, data: profile } },
    },
  };
  let legacyAvailable = false;
  const reads = [];
  global.fetch = async (url, opts) => {
    const key = String(url).split('/users/parity')[1]?.split('.json')[0];
    reads.push([key, opts?.method || 'GET']);
    if (key === '' && !legacyAvailable) return new Response(null, { status: 503 });
    const value = key === '' ? snapshot : snapshot.wv2[key?.split('/').pop()];
    return Response.json(value ?? null);
  };
  const bundle = await deps('esbuild').build({
    logLevel: 'error', absWorkingDir: root, write: false, bundle: true, platform: 'node', format: 'cjs',
    // Match the mobile package's React and persisted store implementation.
    alias: rn ? { react: path.join(root, 'mobile/node_modules/react'),
      zustand: path.join(root, 'mobile/node_modules/zustand') } : {},
    resolveExtensions: [...(rn ? ['.native.ts', '.native.js'] : ['.web.ts', '.web.js']), '.tsx', '.ts', '.js', '.json'],
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
    plugins: [{ name: 'sqlite', setup(build) {
      build.onResolve({ filter: /^@op-engineering\/op-sqlite$/ }, () => ({ path: 'sqlite', namespace: 'stub' }));
      build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const open = globalThis.openTestDb' }));
    }}],
    stdin: { resolveDir: root, contents: `
      ${rn ? "import './mobile/lib/nativePolyfills'; export {storageBackend} from './src/storage/mmkv.native.js';" : ''}
      export { syncFromFirebase } from './src/firebase.js';
      export { hydrateStoresFromCloud } from './src/react/lib/storeSync';
      export { useWorkoutStore } from './src/react/stores/workoutStore';
      export { useOnboardingStore } from './src/react/stores/onboardingStore';
      export { buildUserStateForPipeline } from './src/react/lib/scheduleAdapterAggregate.builder';
      export { activeWeekFromScheduleStore } from './src/engine/schedule/scheduleAdapter/frequencySplit.js';
      export { readGoalForecast } from './src/react/lib/goalForecast';
      export { useScheduleStore } from './src/react/stores/scheduleStore';
      export { useSettingsStore } from './src/react/stores/settingsStore';
      export { planFingerprint } from './src/react/lib/planCache';
      export { getCoachToday } from './src/react/lib/coachDirectorAggregate';
      export { DB, tod } from './src/db.js';
      export { getTodayReadiness } from './src/engine/readiness.js';
      ${rn ? "export { tier1Add, tier1All, STORES } from './src/storage/db.native.js';" : ''}
    ` },
  });
  function loadApp() {
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, deps);
    return mod.exports;
  }
  const api = loadApp();
  if (rn) {
    assert.equal(api.storageBackend, 'sqlite');
    await api.tier1Add(api.STORES.LOGS_TIER1, { id: 'smoke-1', ex: 'Bench Press', w: 80 });
    const t1 = await api.tier1All(api.STORES.LOGS_TIER1);
    assert.equal(t1.length, 1);
  }
  localStorage.setItem('firebase-uid', 'parity');
  localStorage.setItem('firebase-id-token', 'synthetic');
  localStorage.setItem('firebase-id-token-expiry', String(clock + 3600000));
  // The root GET and wv2/* GETs are independent. Simulate a partial restore.
  assert.equal(await api.syncFromFirebase(), false);
  await api.hydrateStoresFromCloud();
  assert.deepEqual(api.useWorkoutStore.getState().sessionsHistory, history);
  const partial = await api.getCoachToday();
  assert.equal(partial.readiness, null);
  assert.equal(api.DB.get('unavailable-equipment'), null);
  legacyAvailable = true;
  assert.equal(await api.syncFromFirebase(), true, JSON.stringify(reads));
  await api.hydrateStoresFromCloud();
  assert.equal(api.tod(), '2026-12-18');
  assert.equal(api.getTodayReadiness(), 3);
  const sessions = api.useWorkoutStore.getState().sessionsHistory;
  assert.deepEqual(sessions, history);
  assert.deepEqual(api.useScheduleStore.getState().days, days);
  assert.equal(api.useSettingsStore.getState().unitSystem, 'lb');
  assert.deepEqual(api.DB.get('sf.userConfig'), profile);
  const data = api.useOnboardingStore.getState().data;
  assert.equal(data.targetWeight, 75);
  const equipment = api.DB.get('unavailable-equipment');
  assert.deepEqual(equipment, ['smith']);
  const inputs = api.buildUserStateForPipeline();
  const activeWeek = api.activeWeekFromScheduleStore();
  assert.deepEqual(api.DB.get('kcals'), snapshot.kcals);
  assert.deepEqual(api.DB.get('prots'), snapshot.prots);
  assert.deepEqual(activeWeek, days.map(day => day === 'training'));
  assert.ok(inputs.recentSessions.length > 0);
  const coach = await api.getCoachToday();
  assert.equal(coach.readiness?.score, 85);
  assert.equal(coach.readiness.key, 'PR_DAY');
  assert.ok(coach.plannedWorkout?.exerciseCount > 0);
  const warm = await api.getCoachToday();
  assert.deepEqual(warm.plannedWorkout, coach.plannedWorkout);
  const { strength } = await api.readGoalForecast(clock);
  assert.ok(strength[0]?.workKg > 0, JSON.stringify(strength));
  const before = api.planFingerprint();
  assert.ok(before);
  api.DB.set('readiness', {});
  assert.notEqual(api.planFingerprint(), before);
  const missing = await api.getCoachToday();
  assert.equal(missing.readiness, null);
  assert.equal(await api.syncFromFirebase(), true);
  const restored = await api.getCoachToday();
  assert.deepEqual(restored.readiness, coach.readiness);
  assert.deepEqual(restored.plannedWorkout, coach.plannedWorkout);
  // Same frequency, Friday becomes training day #3 instead of #4.
  const schedule = snapshot.wv2.schedule.data;
  schedule.days = ['training', 'training', 'rest', 'rest', 'training', 'training', 'training'];
  schedule.editedAt = clock;
  await api.hydrateStoresFromCloud();
  assert.deepEqual(api.useScheduleStore.getState().days, schedule.days);
  const shifted = await api.getCoachToday();
  assert.notEqual(shifted.plannedWorkout?.sessionType, coach.plannedWorkout.sessionType);
  assert.ok(shifted.plannedWorkout?.exerciseCount > 0);
  // Reload the JS modules and stores, retaining only the platform storage.
  if (rn) delete global.localStorage;
  const restarted = loadApp();
  assert.equal(restarted.getTodayReadiness(), 3);
  assert.deepEqual(restarted.useScheduleStore.getState().days, schedule.days);
  assert.deepEqual(restarted.useWorkoutStore.getState().sessionsHistory, history);
  const resumed = await restarted.getCoachToday();
  assert.deepEqual(resumed.readiness, shifted.readiness);
  assert.deepEqual(resumed.plannedWorkout, shifted.plannedWorkout);
  assert.ok(reads.every(([, method]) => method === 'GET'));
  require('node:fs').writeFileSync(1, 'PARITY_RESULT:' + JSON.stringify({ partial: partial.plannedWorkout, inputs, activeWeek, shifted: shifted.plannedWorkout, sessions, data, equipment, strength, missing: missing.plannedWorkout, score: coach.readiness.score,
    readiness: coach.readiness, fatigue: coach.fatigue, plan: coach.plannedWorkout }));
  process.exit(0);
}
