// Metabolic dashboard (metabolic.html, D178/D180): view model from synthetic
// feeds + render smoke in jsdom + the token/GET loader. Synthetic values only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatedValue } from '../../engine/metabolic/summary';
import { addDaysIso, buildSeries, energyBand, summarize } from '../../engine/metabolic/summary';
import { buildDashboard, fmtDayMonth, fmtKcal, fmtNum, fmtSigned, labPrediction, parseToken, readFeed } from '../viewModel';
import { render, timelineSvg } from '../render';
import { createTick, loadState } from '../main';
import { createRng } from '../../engine/metabolic/rng';

const TOKEN = '3f9a1c7e5b2d48a0c6e1f7b39d2a5e84';
const DB = 'https://fittracker-c34e8-default-rtdb.example.app';
// Wed 16 Dec 2026 18:20 local.
const TS = new Date(2026, 11, 16, 18, 20, 0).getTime();
const TODAY = '2026-12-16';

/** `n` days of a slow synthetic cut ending today: weigh-ins 5/7 days, kcal every past day. */
function synthFeed(n: number): { weights: DatedValue[]; kcal: DatedValue[] } {
  const weights: DatedValue[] = [];
  const kcal: DatedValue[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = addDaysIso(TODAY, -i);
    const t = n - 1 - i;
    if (t % 7 !== 2 && t % 7 !== 5) weights.push([d, Math.round((91.4 - 0.065 * t + 0.35 * Math.sin(t * 2.3)) * 10) / 10]);
    if (i > 0) kcal.push([d, 2140 + ((t * 37) % 180)]);
  }
  kcal.push([TODAY, 1720]);
  return { weights, kcal };
}

function feedJson(n: number): unknown {
  const { weights, kcal } = synthFeed(n);
  return { v: 1, ts: TS, lang: 'ro', metabolic: { v: 1, weights, kcal, phase: 'CUT', today: { kcal: 1720, status: 'Provizoriu' } } };
}

describe('parseToken / readFeed', () => {
  it('token only from #<32 hex>', () => {
    expect(parseToken(`#${TOKEN}`)).toBe(TOKEN);
    expect(parseToken('')).toBeNull();
    expect(parseToken('#3F9A1C7E5B2D48A0C6E1F7B39D2A5E84')).toBeNull();
    expect(parseToken(`#${TOKEN}x`)).toBeNull();
  });

  it('missing feed / missing block / junk rows', () => {
    expect(readFeed(null)).toEqual({ kind: 'no-feed' });
    expect(readFeed({ v: 1, ts: TS })).toEqual({ kind: 'no-block' });
    const r = readFeed({ v: 1, ts: TS, metabolic: { v: 1, weights: [['2026-12-15', 86.4], ['x', 1], [3], 'no'], kcal: 'no', phase: 7 } });
    expect(r).toEqual({ kind: 'ok', ts: TS, m: { weights: [['2026-12-15', 86.4]], kcal: [], phase: null } });
  });
});

describe('buildDashboard', () => {
  it('120 days of data: B2, its replayed error and its line + timeline window', () => {
    const r = readFeed(feedJson(120));
    if (r.kind !== 'ok') throw new Error('feed');
    const vm = buildDashboard(r.ts, r.m);
    const s = summarize(buildSeries(r.m.weights, r.m.kcal, TODAY));
    expect(vm.todayIso).toBe(TODAY);
    expect(vm.status).not.toBe('Calibrare');
    expect(vm.maintenance?.value).toBeCloseTo(s.b2!.maintenance, 6);
    expect(vm.maintenance!.lo).toBeLessThan(vm.maintenance!.value);
    expect(vm.todayKcal).toBe(1720);
    const yKcal = r.m.kcal.find(([d]) => d === addDaysIso(TODAY, -1))![1];
    expect(vm.yesterday).toEqual({ kcal: yKcal, energy: energyBand(yKcal, vm.maintenance!.value) });
    expect(vm.trendKgWeek).toBeCloseTo(s.b2!.slope * 7, 9);
    expect(vm.trendKgWeek!).toBeLessThan(0);
    expect(vm.phase).toBe('CUT');
    expect(vm.timeline.dates).toHaveLength(120);
    expect(vm.timeline.dates[119]).toBe(TODAY);
    expect(vm.timeline.kcal[119]).toBe(1720); // today's partial day is shown, not modelled
    expect(vm.accuracy).toEqual({ windows: s.validation!.horizons.length, mae: s.validation!.maeB2 });
    // The line is B2's own: 28 days, ending at the weight the projection starts from.
    expect(vm.timeline.trend.filter((x) => x !== null)).toHaveLength(28);
    expect(vm.timeline.trend[119]).toBe(s.b2!.atOrigin);
    expect(vm.timeline.trend[119]! - vm.timeline.trend[112]!).toBeCloseTo(vm.trendKgWeek!, 9);
    expect(vm.defaultPlanKcal % 50).toBe(0);
  });

  it('timeline keeps only the last 120 days of a long history', () => {
    const r = readFeed(feedJson(300));
    if (r.kind !== 'ok') throw new Error('feed');
    const vm = buildDashboard(r.ts, r.m);
    expect(vm.timeline.dates).toHaveLength(120);
    expect(vm.timeline.dates[0]).toBe(addDaysIso(TODAY, -119));
  });

  it('too little data: Calibrare, no numbers, no predictions', () => {
    const r = readFeed(feedJson(6));
    if (r.kind !== 'ok') throw new Error('feed');
    const vm = buildDashboard(r.ts, r.m);
    expect(vm.status).toBe('Calibrare');
    expect(vm.maintenance).toBeNull();
    expect(vm.calibration).toEqual({ days: 9, weighIns: 2 }); // 5 data days (today's partial kcal does not count), 4 weigh-ins
    expect(vm.accuracy).toBeNull();
    expect(vm.timeline.trend.every((x) => x === null)).toBe(true);
    expect(labPrediction(vm, 2000, 28)).toEqual({ b2: null, engine: null });
  });

  it('Prediction Lab is deterministic and monotone in planned kcal and days', () => {
    const r = readFeed(feedJson(120));
    if (r.kind !== 'ok') throw new Error('feed');
    const vm = buildDashboard(r.ts, r.m);
    const a = labPrediction(vm, 1900, 28);
    expect(labPrediction(vm, 1900, 28)).toEqual(a);
    expect(labPrediction(vm, 2600, 28).b2!.mean).toBeGreaterThan(a.b2!.mean);
    expect(labPrediction(vm, 1900, 56).b2!.mean).toBeLessThan(a.b2!.mean);
    expect(a.engine).toBeNull();
    // B2 at exactly maintenance stays at today's regression weight.
    expect(labPrediction(vm, vm.maintenance!.value, 14).b2!.mean).toBeCloseTo(vm.summary.b2!.atOrigin, 9);
  });
});

describe('formatting', () => {
  it('en-US numbers and dates', () => {
    expect(fmtKcal(2486.4)).toBe('2,486');
    expect(fmtKcal(1943)).toBe('1,943');
    expect(fmtKcal(-312)).toBe('-312');
    expect(fmtKcal(-1250)).toBe('-1,250');
    expect(fmtNum(86.44, 1)).toBe('86.4');
    expect(fmtSigned(-0.78, 2)).toBe('-0.78');
    expect(fmtSigned(-0.4567, 2)).toBe('-0.46');
    expect(fmtSigned(-0.001, 2)).toBe('0.00');
    expect(fmtSigned(0.001, 2)).toBe('0.00');
    expect(fmtSigned(0.31, 2)).toBe('+0.31');
    expect(fmtDayMonth('2026-12-06')).toBe('Dec 6');
  });
});

describe('render (jsdom smoke)', () => {
  it('full dashboard: overview, timeline SVG, lab reacts to input, validation', () => {
    const r = readFeed(feedJson(120));
    if (r.kind !== 'ok') throw new Error('feed');
    const vm = buildDashboard(r.ts, r.m);
    const root = document.createElement('div');
    render(root, { kind: 'ok', vm });
    const q = (id: string) => root.querySelector(`[data-testid="${id}"]`);
    expect(q('status')?.textContent).toBe({ Calibrare: 'CALIBRATING', Provizoriu: 'PROVISIONAL', Validat: 'VALIDATED' }[vm.status]);
    expect(q('maintenance')?.textContent).toBe(fmtKcal(vm.maintenance!.value));
    expect(q('maintenance-note')?.textContent).toBe('estimate from your recent history, not a target');
    expect(q('stat-today')?.textContent).toBe('Today so far1,720Dec 16 · kcal');
    expect(q('stat-yesterday')?.textContent).toContain('Yesterday');
    expect(q('stat-yesterday')?.textContent).toContain(fmtKcal(vm.yesterday!.kcal));
    expect(q('stat-phase')?.textContent).toContain('Cut');
    expect(q('timeline')?.querySelectorAll('svg circle').length).toBe(vm.timeline.weights.filter((w) => w !== null).length);
    expect(q('trend-line')).not.toBeNull();
    expect(q('accuracy')?.textContent).toBe(`${Math.round(vm.accuracy!.mae * 1000)} g`);
    expect(q('stat-trend-weight')?.textContent).toContain(`${fmtNum(vm.summary.b2!.atOrigin, 1)} kg`);
    expect([...root.querySelectorAll('h2')].map(el => el.textContent)).toEqual(['Energy', 'Body', 'Metabolism', 'Projection', 'Model confidence']);
    expect(q('metabolism')?.querySelector('path')).not.toBeNull();
    expect(q('stat-delta-28')?.textContent).not.toContain('—');
    for (const days of [7, 14, 30]) expect(root.querySelector(`button[data-days="${days}"]`)).not.toBeNull();
    expect(q('stat-trend')?.textContent).toContain('kg/week (last 28 days)');
    expect(root.textContent).toContain('logged kcal/day');
    expect(root.textContent).toContain('updated Dec 16 18:20');

    const before = q('lab-b2')?.textContent;
    const input = q('lab-kcal') as HTMLInputElement;
    input.value = '3000';
    input.dispatchEvent(new Event('change'));
    expect(q('lab-b2')?.textContent).not.toBe(before);
    (root.querySelector('button[data-days="56"]') as HTMLButtonElement).click();
    expect(root.querySelector('button[data-days="56"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(root.textContent).not.toMatch(/[ăâîșşțţ]/i);
  });

  it('shows one model: no engine, no win rule, and no VALIDATED earned by them', () => {
    // Three noisy weigh-ins a week, steady needs: a history on which the old engine wins its replay.
    const won = Array.from({ length: 20 }, (_, seed) => {
      const rng = createRng(seed + 1);
      const feed: { weights: DatedValue[]; kcal: DatedValue[] } = { weights: [], kcal: [] };
      for (let b = 329; b >= 0; b--) {
        if ([0, 2, 5].includes(b % 7)) feed.weights.push([addDaysIso(TODAY, -b), Math.round((78.4 + 0.05 * b + 0.7 * rng.normal()) * 10) / 10]);
        if (b > 0) feed.kcal.push([addDaysIso(TODAY, -b), 1840 + ((b * 53) % 210)]);
      }
      return feed;
    }).find((f) => summarize(buildSeries(f.weights, f.kcal, TODAY)).status === 'Validat');
    expect(won).toBeDefined();
    const root = document.createElement('div');
    render(root, { kind: 'ok', vm: buildDashboard(TS, { ...won!, phase: null }) });
    expect(root.querySelector('[data-testid="status"]')?.textContent).toBe('PROVISIONAL');
    expect(root.textContent).not.toMatch(/engine|experimental|smoothed|rule|\bMet\b|B1|verdict/i);
  });

  it('keeps missing days visible and excludes partial intake from the 28-day average', () => {
    const root = document.createElement('div');
    const data = synthFeed(90);
    data.kcal = data.kcal.slice(0, -2);
    const show = () => render(root, { kind: 'ok', vm: buildDashboard(TS, { ...data, phase: null }) });
    show();
    const energy = root.querySelector('[data-testid="overview"]')!;
    expect(energy.textContent?.match(/No entry/g)).toHaveLength(2);
    const average = () => root.querySelector('[data-testid="stat-average"]')?.textContent;
    const before = average();
    expect(before).toContain('27/28 days logged');
    data.kcal.push([TODAY, 600]);
    show();
    expect(average()).toBe(before);
    expect(root.querySelector('[data-testid="stat-today"]')?.textContent).toContain('600');
  });

  it('updates the chart, inverts B2 and preserves inputs only across same-feed refreshes', () => {
    const root = document.createElement('div');
    const vm = buildDashboard(TS, { ...synthFeed(120), phase: 'CUT' });
    const show = () => render(root, { kind: 'ok', vm });
    const input = (id: string) => root.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
    show();
    const line = () => root.querySelector('.forecast .trend')?.getAttribute('y2');
    const before = line();
    const range = root.querySelector<HTMLInputElement>('input[type=range]')!;
    range.value = '3200';
    range.dispatchEvent(new Event('input'));
    expect(input('lab-kcal').value).toBe('3200');
    expect(line()).not.toBe(before);
    input('inverse').click();
    input('goal').value = (vm.summary.b2!.atOrigin - 1).toFixed(1);
    input('goal-date').value = addDaysIso(TODAY, 28);
    input('goal-date').dispatchEvent(new Event('input'));
    const result = Number(input('scenario').textContent!.replace(/\D/g, ''));
    expect(labPrediction(vm, result, 28).b2!.mean).toBeCloseTo(input('goal').valueAsNumber, 2);
    show();
    expect(input('inverse').checked).toBe(true);
    input('goal-date').value = TODAY;
    input('goal-date').dispatchEvent(new Event('input'));
    expect(root.querySelector('.forecast')).toBeNull();
    input('goal-date').value = addDaysIso(TODAY, 1);
    input('goal-date').dispatchEvent(new Event('input'));
    expect(input('lab-out').textContent).toContain('Outside the simulator range');
    render(root, { kind: 'loading' });
    show();
    expect(input('inverse').checked).toBe(false);
  });

  it('empty states', () => {
    const root = document.createElement('div');
    render(root, { kind: 'no-block' });
    expect(root.textContent).toContain('Turn on Date metabolice in feed in Andura');
    render(root, { kind: 'no-token' });
    expect(root.querySelector('[data-testid="message"]')?.textContent).toContain('The feed token is missing');
    const r = readFeed(feedJson(6));
    if (r.kind !== 'ok') throw new Error('feed');
    render(root, { kind: 'ok', vm: buildDashboard(r.ts, r.m) });
    expect(root.querySelector('[data-testid="calibration"]')?.textContent).toBe('Calibrating: needs 9 more days of logged food and 2 more weigh-ins for the first estimate.');
    expect(root.querySelector('[data-testid="status"]')?.textContent).toBe('CALIBRATING');
    expect(root.querySelector('[data-testid="maintenance"]')).toBeNull();
  });

  it('no weigh-ins → no chart', () => {
    const vm = buildDashboard(TS, { weights: [], kcal: [['2026-12-15', 2100]], phase: null });
    expect(timelineSvg(vm)).toBeNull();
  });
});

describe('loadState', () => {
  it('unauthenticated no-store GET of feeds/<token>.json', async () => {
    const fetchFn = vi.fn(async () => ({ ok: true, json: async () => feedJson(60) }) as Response);
    const st = await loadState(`#${TOKEN}`, DB, fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledWith(`${DB}/feeds/${TOKEN}.json`, { cache: 'no-store' });
    expect(st.kind).toBe('ok');
  });

  it('no token / no config / network error / null feed / no block', async () => {
    const fetchFn = vi.fn();
    expect(await loadState('', DB, fetchFn)).toEqual({ kind: 'no-token' });
    expect(await loadState(`#${TOKEN}`, '', fetchFn)).toEqual({ kind: 'no-config' });
    expect(fetchFn).not.toHaveBeenCalled();
    const fail = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await loadState(`#${TOKEN}`, DB, fail as unknown as typeof fetch)).toEqual({ kind: 'error' });
    const nul = vi.fn(async () => ({ ok: true, json: async () => null }) as Response);
    expect(await loadState(`#${TOKEN}`, DB, nul as unknown as typeof fetch)).toEqual({ kind: 'no-feed' });
    const bare = vi.fn(async () => ({ ok: true, json: async () => ({ v: 1, ts: TS }) }) as Response);
    expect(await loadState(`#${TOKEN}`, DB, bare as unknown as typeof fetch)).toEqual({ kind: 'no-block' });
  });
});

describe('refDate: the publisher day, in any time zone (Codex review 12-16)', () => {
  const tz0 = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz0;
  });

  it('the same publication gives the same figures in two time zones', () => {
    // Published at 23:30 in Bucharest on Dec 16 = 21:30Z: Dec 16 in New York, Dec 17 in Tokyo.
    const ts = Date.UTC(2026, 11, 16, 21, 30);
    const { weights, kcal } = synthFeed(120);
    const raw = { v: 1, ts, metabolic: { v: 1, refDate: TODAY, weights, kcal, phase: 'CUT' } };
    const run = (tz: string) => {
      process.env.TZ = tz;
      const r = readFeed(raw);
      if (r.kind !== 'ok') throw new Error('feed');
      const vm = buildDashboard(r.ts, r.m);
      return { todayIso: vm.todayIso, m: vm.maintenance, y: vm.yesterday, t: vm.trendKgWeek, k: vm.todayKcal, a: vm.accuracy };
    };
    const ny = run('America/New_York');
    const tokyo = run('Asia/Tokyo');
    expect(ny.todayIso).toBe(TODAY);
    expect(tokyo).toEqual(ny);
    expect(tokyo.k).toBe(1720);
    // Without refDate the browser's own day is used (Tokyo is already on Dec 17).
    process.env.TZ = 'Asia/Tokyo';
    const r = readFeed({ ...raw, metabolic: { ...raw.metabolic, refDate: undefined } });
    if (r.kind !== 'ok') throw new Error('feed');
    expect(buildDashboard(r.ts, r.m).todayIso).toBe('2026-12-17');
  });

  it('a junk refDate is ignored', () => {
    const r = readFeed({ v: 1, ts: TS, metabolic: { v: 1, refDate: '16/12/2026', weights: [], kcal: [] } });
    if (r.kind !== 'ok') throw new Error('feed');
    expect(r.m.refDate).toBeUndefined();
  });
});

describe('food log paused (Codex review 12-16)', () => {
  it('weigh-ins continue, food logging stopped: no numbers, a paused message, the chart stays', () => {
    const { weights, kcal } = synthFeed(120);
    const old = kcal.filter(([d]) => d < addDaysIso(TODAY, -20));
    const vm = buildDashboard(TS, { refDate: TODAY, weights, kcal: old, phase: null });
    expect(vm.foodLog).toBe('paused');
    expect(vm.status).toBe('Calibrare');
    expect(vm.maintenance).toBeNull();
    expect(vm.accuracy).toBeNull();
    expect(vm.calibration).toBeNull();
    expect(labPrediction(vm, 2000, 28)).toEqual({ b2: null, engine: null });
    const root = document.createElement('div');
    render(root, { kind: 'ok', vm });
    expect(root.querySelector('[data-testid="food-paused"]')?.textContent).toContain('Food logging paused');
    expect(root.querySelectorAll('svg circle').length).toBeGreaterThan(0);
  });
});

describe('token switch (Codex review 12-16)', () => {
  const OTHER = 'aa'.repeat(16);
  const okFeed = (n: number) => ({ ok: true, json: async () => feedJson(n) }) as Response;

  it('a failed load of token B never shows token A as stale', async () => {
    const root = document.createElement('div');
    let fail = false;
    const fetchFn = vi.fn(async () => {
      if (fail) throw new TypeError('Failed to fetch');
      return okFeed(60);
    });
    const tick = createTick(root, DB, fetchFn as unknown as typeof fetch);
    location.hash = `#${TOKEN}`;
    await tick();
    expect(root.querySelector('[data-testid="status"]')).not.toBeNull();
    location.hash = `#${OTHER}`;
    fail = true;
    await tick();
    expect(root.querySelector('[data-testid="message"]')?.textContent).toContain('Could not read the feed');
    expect(root.textContent).not.toContain('stale data');
    // Same token, failed refresh after a good one → stale view of THAT token.
    fail = false;
    await tick();
    fail = true;
    await tick();
    expect(root.textContent).toContain('stale data');
    location.hash = '';
  });

  it('a late response for token A cannot overwrite token B', async () => {
    const root = document.createElement('div');
    let releaseA: (r: Response) => void = () => {};
    const fetchFn = vi.fn((url: string) =>
      url.includes(TOKEN) ? new Promise<Response>((res) => { releaseA = res; }) : Promise.resolve({ ok: true, json: async () => null } as Response),
    );
    const tick = createTick(root, DB, fetchFn as unknown as typeof fetch);
    location.hash = `#${TOKEN}`;
    const a = tick();
    location.hash = `#${OTHER}`;
    await tick();
    expect(root.querySelector('[data-testid="message"]')?.textContent).toContain('The feed does not exist');
    releaseA(okFeed(60));
    await a;
    expect(root.querySelector('[data-testid="status"]')).toBeNull();
    expect(root.querySelector('[data-testid="message"]')?.textContent).toContain('The feed does not exist');
    location.hash = '';
  });
});

describe('official reading from the app', () => {
  it('on hold: says so with the last stable number, predicts nothing', () => {
    const { weights, kcal } = synthFeed(70);
    const r = readFeed({ v: 1, ts: TS, metabolic: { v: 1, weights, kcal, refDate: TODAY, today: { official: 1, status: 'Provizoriu', regime: 'TRANSITION', lastStableMaintenance: { value: 2310, asOfDate: '2026-12-11' } } } });
    if (r.kind !== 'ok') throw new Error(r.kind);
    const vm = buildDashboard(r.ts, r.m);
    const root = document.createElement('div');
    render(root, { kind: 'ok', vm });
    expect(root.querySelector('[data-testid="hold"]')?.textContent).toContain('2,310 kcal, Dec 11');
    expect(root.querySelector('[data-testid="maintenance"]')).toBeNull();
    expect(root.textContent).toContain('Predictions resume when the estimate is stable again.');
    expect(labPrediction(vm, 2000, 14)).toEqual({ b2: null, engine: null });
  });

  it('junk or an unknown status falls back to the page\'s own reading', () => {
    const { weights, kcal } = synthFeed(70);
    for (const today of [null, 7, { official: 1, status: 'toString' }, { status: 'Validat' }]) {
      const r = readFeed({ v: 1, ts: TS, metabolic: { weights, kcal, today } });
      expect(r.kind === 'ok' && r.m.official).toBe(undefined);
    }
  });
});
