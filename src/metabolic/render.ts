// ══ METABOLIC DASHBOARD — DOM + SVG (no framework) ═══════════════════════
// Plain DOM so the page stays tiny and runs inside a WebView2 window: no
// window.open, no alert/confirm, text only through textContent.

import type { DashboardVM } from './viewModel';
import { addDaysIso, energyBand, guardedB2 } from '../engine/metabolic/summary';
import { DEFAULT_PARAMS } from '../engine/metabolic/model';
import {
  ENERGY_LABELS,
  LAB_HORIZONS,
  STATUS_LABELS,
  VERDICT_TEXT,
  fmtDayMonth,
  fmtKcal,
  fmtNum,
  fmtSigned,
  labPrediction,
  localIso,
  phaseLabel,
} from './viewModel';

export type ViewState =
  | { kind: 'loading' }
  | { kind: 'no-token' }
  | { kind: 'no-config' }
  | { kind: 'error' }
  | { kind: 'no-feed' }
  | { kind: 'no-block' }
  | { kind: 'ok'; vm: DashboardVM; stale?: boolean };

type Kid = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function s(tag: string, attrs: Record<string, string | number> = {}, ...kids: Kid[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

function card(title: string, testId: string, ...kids: Kid[]): HTMLElement {
  return h('section', { class: 'card', 'data-testid': testId }, h('h2', {}, title), ...kids);
}

const MESSAGES: Record<Exclude<ViewState['kind'], 'ok'>, string> = {
  loading: 'Loading...',
  'no-token': 'The feed token is missing. Open the link from Andura: Setari > Preferinte > Avansat > Date metabolice in feed.',
  'no-config': 'This page has no database address configured.',
  error: 'Could not read the feed. Retrying automatically in 5 minutes.',
  'no-feed': 'The feed does not exist. Turn on Feed desktop in Andura (Setari > Preferinte > Avansat).',
  'no-block': 'Turn on Date metabolice in feed in Andura (Setari > Preferinte > Avansat).',
};

// ── Overview ─────────────────────────────────────────────────────────────

function overview(vm: DashboardVM): HTMLElement {
  const rows: Kid[] = [];
  if (vm.maintenance) {
    const m = vm.maintenance;
    const half = m.lo !== null && m.hi !== null ? Math.round((m.hi - m.lo) / 2) : 0;
    rows.push(
      h('div', { class: 'hero' },
        h('span', { class: 'big num', 'data-testid': 'maintenance' }, fmtKcal(m.value)),
        h('span', { class: 'unit' }, 'logged kcal/day'),
      ),
      h('p', { class: 'sub' }, `Estimated maintenance (B2)${half > 0 ? ` · 80% range: ±${fmtKcal(half)}` : ''}`),
      h('p', { class: 'sub', 'data-testid': 'maintenance-note' }, 'estimate from your recent history, not a target'),
    );
  } else if (vm.foodLog === 'paused') {
    rows.push(h('p', { class: 'sub', 'data-testid': 'food-paused' }, 'Food logging paused: no logged day in the last 2 weeks. Estimates resume after 2 weeks of logging again.'));
  } else if (vm.hold) {
    const last = vm.hold.lastStable;
    rows.push(h('p', { class: 'sub', 'data-testid': 'hold' }, 'Your body is adjusting: water shifts hide the real picture right now.' + (last ? ` Last stable estimate: ${fmtKcal(last.value)} kcal, ${fmtDayMonth(last.asOfDate)}.` : '')));
  } else if (vm.calibration) {
    const need: string[] = [];
    if (vm.calibration.days > 0) need.push(`${vm.calibration.days} more days of logged food`);
    if (vm.calibration.weighIns > 0) need.push(`${vm.calibration.weighIns} more weigh-ins`);
    rows.push(h('p', { class: 'sub', 'data-testid': 'calibration' }, `Calibrating: needs ${need.join(' and ') || 'a few more days'} for the first estimate.`));
  } else {
    rows.push(h('p', { class: 'sub' }, 'Maintenance cannot be estimated yet: needs 4+ weigh-ins over 14+ days and food logged on 70% of the last 28 days.'));
  }
  const logged = vm.summary.series.days.slice(-29, -1).map(d => d.intake).filter((x): x is number => x !== null);
  const mean = logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : null;
  const intake = (x: number | null) => x === null ? 'No entry' : fmtKcal(x);
  const stats: Kid[] = [
    stat('Today so far', intake(vm.todayKcal), fmtDayMonth(vm.todayIso) + (vm.todayKcal === null ? '' : ' · kcal'), 'today'),
    stat('Yesterday', intake(vm.yesterdayKcal), fmtDayMonth(addDaysIso(vm.todayIso, -1)) + (vm.yesterdayKcal === null ? '' : ' · kcal') + (vm.yesterday ? ' · ' + ENERGY_LABELS[vm.yesterday.energy] : ''), 'yesterday'),
    stat('Avg intake', intake(mean), `kcal/day · ${logged.length}/28 days logged`, 'average'),
  ];
  if (vm.maintenance && mean !== null) {
    const gap = Math.round(vm.maintenance.value - mean);
    stats.push(stat(gap < 0 ? 'Est. avg surplus' : gap > 0 ? 'Est. avg deficit' : 'At maintenance', fmtKcal(Math.abs(gap)), 'kcal/day · last 28 days', 'balance'));
  }
  const phase = phaseLabel(vm.phase);
  if (phase) stats.push(stat('Phase', phase, '', 'phase'));
  return card('Energy', 'overview', ...rows, h('div', { class: 'stats' }, ...stats),
    h('p', { class: 'sub' }, 'Last food log: ', vm.lastFood ? fmtDayMonth(vm.lastFood) : 'No entry', ' · Today is excluded from the average.'));
}

function stat(label: string, value: string, unit: string, id: string): HTMLElement {
  return h('div', { class: 'stat', 'data-testid': `stat-${id}` },
    h('span', { class: 'label' }, label),
    h('span', { class: 'num value' }, value),
    unit ? h('span', { class: 'unit' }, unit) : null,
  );
}

// ── Timeline ─────────────────────────────────────────────────────────────

const W = 760;
const H = 280;
const PAD = { l: 46, r: 50, t: 14, b: 28 };

export function timelineSvg(vm: DashboardVM): SVGElement | null {
  const { dates, weights, trend, kcal } = vm.timeline;
  const n = dates.length;
  if (n === 0) return null;
  const ws = [...weights, ...trend].filter((v): v is number => v !== null);
  if (ws.length === 0) return null;
  let lo = Math.min(...ws);
  let hi = Math.max(...ws);
  if (hi - lo < 1) {
    const mid = (hi + lo) / 2;
    lo = mid - 0.5;
    hi = mid + 0.5;
  }
  lo -= 0.2;
  hi += 0.2;
  // kcal bars live in the bottom 40% band on their own (labelled) right axis, so the
  // day-to-day spread stays visible under the weigh-ins.
  const ks = kcal.filter((v): v is number => v !== null);
  const khi = ks.length ? Math.max(...ks) : 1;
  const klo = ks.length ? Math.max(0, Math.floor((Math.min(...ks) - 100) / 250) * 250) : 0;
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n === 1 ? pw / 2 : (i * pw) / (n - 1));
  const y = (kg: number) => PAD.t + ((hi - kg) / (hi - lo)) * ph;
  const yk = (k: number) => PAD.t + ph - (khi > klo ? ((k - klo) / (khi - klo)) * ph * 0.4 : ph * 0.2);
  const bw = Math.max(1, (pw / n) * 0.7);

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Weight and logged kcal, last 120 days' });
  // grid + weight axis
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    svg.append(
      s('line', { x1: PAD.l, x2: W - PAD.r, y1: y(v), y2: y(v), class: 'gridline' }),
      s('text', { x: PAD.l - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'axis' }, fmtNum(v, 1)),
    );
  }
  if (ks.length) {
    for (const k of khi > klo ? [klo, khi] : [khi]) {
      svg.append(s('text', { x: W - PAD.r + 6, y: yk(k) + 4, class: 'axis' }, fmtKcal(k)));
    }
  }
  for (const i of [0, Math.floor((n - 1) / 2), n - 1]) {
    svg.append(s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'axis' }, fmtDayMonth(dates[i] ?? '')));
  }
  // kcal bars (second axis)
  kcal.forEach((k, i) => {
    if (k === null) return;
    svg.append(s('rect', { x: x(i) - bw / 2, y: yk(k), width: bw, height: Math.max(1, PAD.t + ph - yk(k)), class: 'bar' },
      s('title', {}, `${fmtDayMonth(dates[i] ?? '')}: ${fmtKcal(k)} logged kcal`)));
  });
  // Kalman trend line
  const pts = trend.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
  if (pts.length > 1) svg.append(s('polyline', { points: pts.join(' '), class: 'trend', 'data-testid': 'trend-line' }));
  // weigh-ins
  weights.forEach((w, i) => {
    if (w === null) return;
    svg.append(s('circle', { cx: x(i), cy: y(w), r: 2.8, class: 'dot' },
      s('title', {}, `${fmtDayMonth(dates[i] ?? '')}: ${fmtNum(w, 1)} kg`)));
  });
  return svg;
}

function timeline(vm: DashboardVM): HTMLElement {
  const svg = timelineSvg(vm);
  const { trend } = vm.timeline;
  const current = trend[trend.length - 1];
  return card('Body', 'timeline',
    h('div', { class: 'stats' },
      stat('Last weigh-in', vm.lastWeight ? fmtNum(vm.lastWeight[1], 1) + ' kg' : 'No entry', vm.lastWeight ? fmtDayMonth(vm.lastWeight[0]) : '', 'weight'),
      stat('Smoothed weight', current == null ? '—' : fmtNum(current, 1) + ' kg', 'Engine estimate', 'smoothed'),
      stat('Trend', vm.trendKgWeek === null ? '—' : fmtSigned(vm.trendKgWeek, 2), 'kg/week (last 28 days)', 'trend')),
    h('p', { class: 'sub' }, 'Smoothed change · ', [7, 14, 28].map(n => {
      const prev = trend[trend.length - 1 - n];
      return n + 'd: ' + (current == null || prev == null ? '—' : fmtSigned(current - prev, 1) + ' kg');
    }).join('   /   ')),
    svg ?? h('p', { class: 'sub' }, 'No weigh-ins to show yet.'),
    svg ? h('p', { class: 'legend' },
      h('span', { class: 'lg dot' }), 'weigh-in ',
      h('span', { class: 'lg line' }), 'trend (engine) ',
      h('span', { class: 'lg bar' }), 'logged kcal (right axis)',
    ) : null,
  );
}

// ── Prediction Lab ───────────────────────────────────────────────────────

function metabolism(vm: DashboardVM): HTMLElement {
  const { days, dates } = vm.summary.series;
  const first = Math.max(0, days.length - 29);
  const values = days.slice(first).map((_, i) => guardedB2(days, first + i)?.maintenance ?? null);
  const valid = values.filter((x): x is number => x !== null);
  if (!vm.maintenance || valid.length < 2) return card('Metabolism', 'metabolism', h('p', { class: 'sub' }, 'Waiting for more maintenance estimates.'));
  const low = Math.min(...valid);
  const span = Math.max(100, Math.max(...valid) - low);
  const chart = s('svg', { viewBox: '0 0 320 88', class: 'chart', role: 'img', 'aria-label': 'Estimated maintenance in kcal/day over four weeks' });
  let path = '';
  values.forEach((v, i) => {
    if (v === null) return;
    const x = 6 + 308 * i / (values.length - 1);
    const y = 80 - 72 * (v - low) / span;
    path += (values[i - 1] == null ? 'M' : 'L') + x + ' ' + y;
    chart.append(s('circle', { cx: x, cy: y, r: 2, class: 'dot' }, s('title', {}, fmtDayMonth(dates[first + i]!) + ' · ' + fmtKcal(v))));
  });
  chart.append(s('path', { d: path, class: 'trend', fill: 'none' }));
  const now = vm.maintenance.value;
  return card('Metabolism', 'metabolism',
    h('p', { class: 'sub' }, 'Estimated maintenance · kcal/day · ', fmtDayMonth(dates[first]!), ' – ', fmtDayMonth(vm.todayIso)),
    chart, h('div', { class: 'stats' }, ...[7, 28].map(n => {
      const prev = values[values.length - 1 - n];
      return stat('vs. ' + n + ' days ago', prev == null ? '—' : fmtSigned(now - prev, 0), 'kcal/day', 'delta-' + n);
    })), h('p', { class: 'sub' }, 'Each point uses a rolling 28-day window. Older entries drop out even without new logs. Changes include estimation noise.'));
}

function projectionChart(start: number, end: number, lo: number | null, hi: number | null, days: number): SVGElement {
  const span = Math.max(1, Math.abs((lo ?? end) - start), Math.abs((hi ?? end) - start));
  const y = (kg: number) => 51 - (kg - start) * 41 / span;
  const weight = (kg: number) => fmtNum(kg, 1) + ' kg';
  return s('svg', { class: 'chart forecast', viewBox: '0 0 360 112', role: 'img',
    'aria-label': `From ${weight(start)} to ${weight(end)} in ${days} days` },
    s('line', { class: 'gridline', x1: 58, x2: 300, y1: 51, y2: 51, 'stroke-dasharray': '4 4' }),
    lo !== null && hi !== null ? s('polygon', { class: 'bar', points: `58,51 300,${y(lo)} 300,${y(hi)}` }) : null,
    s('line', { class: 'trend', x1: 58, y1: 51, x2: 300, y2: y(end) }),
    s('circle', { class: 'dot', cx: 58, cy: 51, r: 3 }),
    s('circle', { class: 'dot', cx: 300, cy: y(end), r: 3 }),
    s('text', { x: 2, y: 55 }, weight(start)), s('text', { x: 359, y: y(end) + 4, 'text-anchor': 'end' }, weight(end)),
    s('text', { class: 'axis', x: 58, y: 108, 'text-anchor': 'middle' }, 'Start'),
    s('text', { class: 'axis', x: 300, y: 108, 'text-anchor': 'middle' }, 'Day ' + days));
}

function lab(vm: DashboardVM, previous: HTMLElement | null): HTMLElement {
  const fit = vm.summary.b2;
  if (!fit || !vm.maintenance) return card('Projection', 'lab', h('p', { class: 'sub' }, vm.hold ? 'Predictions resume when the estimate is stable again.' : 'Predictions start after calibration.'));
  const start = fit.atOrigin;
  const maintenance = fit.maintenance;
  const saved = (id: string) => previous?.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)?.value;
  let days = Number(previous?.querySelector('[data-days][aria-pressed="true"]')?.getAttribute('data-days') ?? 28);
  const limits = { min: '1000', max: '5000', step: '1', value: saved('lab-kcal') ?? String(vm.defaultPlanKcal) };
  const range = h('input', { type: 'range', ...limits, 'aria-label': 'Planned kcal per day' });
  const num = h('input', { type: 'number', ...limits, class: 'num', 'data-testid': 'lab-kcal', 'aria-label': 'Daily calories' });
  const goal = h('input', { type: 'number', step: '0.1', min: '0.1', value: saved('goal') ?? start.toFixed(1), 'data-testid': 'goal' });
  const date = h('input', { type: 'date', min: addDaysIso(vm.todayIso, 1), max: addDaysIso(vm.todayIso, 56),
    value: saved('goal-date') ?? addDaysIso(vm.todayIso, days), 'data-testid': 'goal-date' });
  const inverse = h('input', { type: 'checkbox', 'data-testid': 'inverse' });
  inverse.checked = previous?.querySelector<HTMLInputElement>('[data-testid="inverse"]')?.checked ?? false;
  const out = h('div', { class: 'lab-out', 'data-testid': 'lab-out', 'aria-live': 'polite' });
  const buttons = LAB_HORIZONS.map((d) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(d === days), 'data-days': String(d) }, `${d} days`);
    b.addEventListener('click', () => {
      days = d;
      for (const o of buttons) o.setAttribute('aria-pressed', String(o === b));
      update();
    });
    return b;
  });

  const forward = h('div', {}, h('div', { class: 'calories' }, range, num, 'kcal/day'),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Horizon' }, ...buttons));
  const reverse = h('div', {}, h('div', { class: 'goal' }, h('label', {}, 'Goal (kg)', goal), h('label', {}, 'By date', date)),
    h('p', { class: 'sub' }, 'Up to 56 days from the feed date. A model estimate, not a prescribed intake.'));
  function update(): void {
    forward.hidden = inverse.checked;
    reverse.hidden = !inverse.checked;
    out.replaceChildren();
    const horizon = inverse.checked ? (date.valueAsNumber - Date.parse(vm.todayIso)) / 86400000 : days;
    if (inverse.checked && (!date.value || !date.validity.valid || !goal.value || !goal.validity.valid)) {
      out.append('Enter a positive weight and a date within the next 56 days.');
      return;
    }
    const kcal = inverse.checked ? maintenance + (goal.valueAsNumber - start) * DEFAULT_PARAMS.rho / horizon : num.valueAsNumber;
    if (!Number.isFinite(kcal) || kcal < 1000 || kcal > 5000) {
      out.append(inverse.checked ? 'Outside the simulator range. Try a later date or a closer weight.' : 'Enter 1,000 to 5,000 kcal/day.');
      return;
    }
    const { b2, engine } = labPrediction(vm, kcal, horizon);
    if (!b2) { out.append('Predictions start after calibration.'); return; }
    const delta = b2.mean - start;
    const band = energyBand(kcal, maintenance)!;
    const end = fmtDayMonth(addDaysIso(vm.todayIso, horizon));
    out.append(
      h('p', { class: 'question', 'data-testid': 'scenario' }, inverse.checked
        ? `Estimated intake: ${fmtKcal(kcal)} kcal/day` : `What if I eat ${fmtKcal(kcal)} kcal/day?`),
      h('div', { class: 'forecast-values', 'data-testid': 'lab-b2' },
        stat('Start · ' + fmtDayMonth(vm.todayIso), fmtNum(start, 1) + ' kg', 'Trend weight', 'start'),
        stat('In ' + horizon + ' days', fmtNum(b2.mean, 1) + ' kg', end, 'end'),
        stat('Change', fmtSigned(delta, 1) + ' kg', 'Estimated', 'change')),
      h('p', { class: 'outcome' }, h('strong', {}, ENERGY_LABELS[band].toUpperCase()), band === 'mentenanta'
        ? ' · Intake is close to estimated maintenance.' : delta < 0 ? ' · Weight is projected to fall.' : ' · Weight is projected to rise.'),
      projectionChart(start, b2.mean, b2.lo, b2.hi, horizon));
    if (b2.lo !== null && b2.hi !== null) out.append(h('p', { class: 'sub' },
      `Shaded range: ${fmtNum(b2.lo, 1)}–${fmtNum(b2.hi, 1)} kg from maintenance uncertainty alone.`));
    if (engine) out.append(h('p', { class: 'sub', 'data-testid': 'lab-engine' },
      `Experimental model: ${fmtNum(engine.mean, 1)} kg (80% range ${fmtNum(engine.lo80, 1)}–${fmtNum(engine.hi80, 1)}). B2 is official.`));
  }

  range.addEventListener('input', () => { num.value = range.value; update(); });
  num.addEventListener('input', () => { if (num.value && num.validity.valid) range.value = num.value; update(); });
  num.addEventListener('change', update);
  inverse.addEventListener('change', update);
  goal.addEventListener('input', update);
  date.addEventListener('input', update);
  update();

  return card('Projection', 'lab',
    h('label', { class: 'mode' }, inverse, 'Calculate calories from a goal weight and date'),
    forward, reverse,
    out,
  );
}

// ── Validation ───────────────────────────────────────────────────────────

function validation(vm: DashboardVM): HTMLElement {
  const v = vm.validation;
  const engine = vm.engine ? stat('Engine (testing)', `${fmtKcal(vm.engine.value)} ±${fmtKcal((vm.engine.hi - vm.engine.lo) / 2)}`, 'logged kcal/day', 'engine') : null;
  if (!v) {
    return card('Model confidence', 'validation', engine,
      h('p', { class: 'sub' }, `Not testable yet: the first test needs ${vm.backtestNeedsDays} days of history. The official estimate stays B2.`));
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return card('Model confidence', 'validation',
    h('p', {}, 'Average weight prediction error across ', String(v.horizons), ' two-week tests: ',
      h('strong', {}, Math.round(v.maeB2 * 1000) + ' g official'), ' · ', Math.round(v.maeEngine * 1000) + ' g experimental.'),
    h('details', {}, h('summary', {}, 'Advanced diagnostics'), engine,
    h('p', {}, `Tests run: ${v.horizons} (14 days each, no overlap).`),
    h('p', {}, 'Mean error of the predicted weight: ',
      h('span', { class: 'num' }, `B1 ${fmtNum(v.maeB1, 2)} kg · B2 ${fmtNum(v.maeB2, 2)} kg · engine ${fmtNum(v.maeEngine, 2)} kg`)),
    Number.isFinite(v.coverage80) ? h('p', {}, `The engine's 80% range caught ${pct(v.coverage80)} of weigh-ins (target 65-95%).`) : null,
    h('p', {}, `Rule set in advance: the engine must be at least 10% more accurate than ${v.best} and the 90% confidence interval of the difference must be below zero. `,
      h('strong', { 'data-testid': 'rule' }, v.ruleMet ? 'Met.' : 'Not met.')),
    v.ci90 ? h('p', { class: 'sub num' }, `Difference engine - ${v.best}: ${fmtSigned(v.meanDiff, 2)} kg (CI 90%: ${fmtSigned(v.ci90[0], 2)} ... ${fmtSigned(v.ci90[1], 2)})`) : null,
    h('p', { 'data-testid': 'verdict' }, `${VERDICT_TEXT[v.verdict]} The official estimate stays B2.`),
    ),
  );
}

// ── Page ─────────────────────────────────────────────────────────────────

function stamp(ts: number): string {
  const d = new Date(ts);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${fmtDayMonth(localIso(ts))} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function render(root: HTMLElement, state: ViewState): void {
  const status = state.kind === 'ok'
    ? h('span', { class: `badge ${state.vm.status.toLowerCase()}`, 'data-testid': 'status' }, STATUS_LABELS[state.vm.status])
    : null;
  const header = h('header', {},
    h('h1', {}, 'Andura ', h('span', { class: 'accent' }, 'metabolic')),
    status,
    state.kind === 'ok' ? h('span', { class: 'updated' }, `${state.stale ? 'stale data · ' : ''}updated ${stamp(state.vm.ts)}`) : null,
  );
  if (state.kind !== 'ok') {
    root.replaceChildren(header, h('p', { class: 'msg', 'data-testid': 'message' }, MESSAGES[state.kind]));
    return;
  }
  const { vm } = state;
  root.replaceChildren(
    header,
    h('main', { class: 'grid' }, overview(vm), timeline(vm), metabolism(vm), lab(vm, root.querySelector('[data-testid="lab"]')), validation(vm)),
    h('footer', {}, 'logged kcal = calories as you log them; maintenance is measured in the same unit.'),
  );
}
