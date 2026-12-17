// ══ METABOLIC DASHBOARD — DOM + SVG (no framework) ═══════════════════════
// Plain DOM so the page stays tiny and runs inside a WebView2 window: no
// window.open, no alert/confirm, text only through textContent.

import type { DashboardVM } from './viewModel';
import { addDaysIso, guardedB2 } from '../engine/metabolic/summary';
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

function lab(vm: DashboardVM): HTMLElement {
  let kcal = vm.defaultPlanKcal;
  let days: number = 28;
  const range = h('input', { type: 'range', min: '1000', max: '5000', step: '25', value: String(kcal), 'aria-label': 'Planned kcal per day' });
  const num = h('input', { type: 'number', min: '1000', max: '5000', step: '25', value: String(kcal), class: 'num', 'data-testid': 'lab-kcal' });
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

  function update(): void {
    const p = labPrediction(vm, kcal, days);
    out.replaceChildren();
    if (!p.b2 && !p.engine) {
      out.append(h('p', { class: 'sub' }, 'Predictions start after calibration.'));
      return;
    }
    const start = vm.summary.b2?.atOrigin;
    if (start !== undefined) out.append(h('p', { class: 'sub' }, `Today (B2 trend): ${fmtNum(start, 1)} kg`));
    if (p.b2) {
      out.append(h('p', { 'data-testid': 'lab-b2' },
        h('span', { class: 'label' }, 'B2 (official): '),
        h('span', { class: 'num value' }, `${fmtNum(p.b2.mean, 1)} kg`),
        p.b2.lo !== null && p.b2.hi !== null
          ? h('span', { class: 'unit' }, ` (${fmtNum(p.b2.lo, 1)} - ${fmtNum(p.b2.hi, 1)}, from the maintenance range)`)
          : null));
    }
    if (p.engine) {
      out.append(h('p', { 'data-testid': 'lab-engine' },
        h('span', { class: 'label' }, 'Engine (testing): '),
        h('span', { class: 'num value' }, `${fmtNum(p.engine.mean, 1)} kg`),
        h('span', { class: 'unit' }, ` (80% range: ${fmtNum(p.engine.lo80, 1)} - ${fmtNum(p.engine.hi80, 1)})`)));
    }
  }

  const set = (v: number) => {
    if (!Number.isFinite(v)) return;
    kcal = Math.min(5000, Math.max(1000, Math.round(v)));
    range.value = String(kcal);
    num.value = String(kcal);
    update();
  };
  range.addEventListener('input', () => set(Number(range.value)));
  num.addEventListener('change', () => set(Number(num.value)));
  update();

  return card('Projection', 'lab',
    h('div', { class: 'lab-in' },
      h('label', {}, 'Planned logged kcal/day', range, num),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Horizon' }, ...buttons),
    ),
    out,
  );
}

// ── Validation ───────────────────────────────────────────────────────────

function validation(vm: DashboardVM): HTMLElement {
  const v = vm.validation;
  const engine = vm.engine ? stat('Engine (testing)', `${fmtKcal(vm.engine.value)} ±${fmtKcal((vm.engine.hi - vm.engine.lo) / 2)}`, 'logged kcal/day', 'engine') : null;
  if (!v) {
    return card('Engine Lab', 'validation', engine,
      h('p', { class: 'sub' }, `Not testable yet: the first test needs ${vm.backtestNeedsDays} days of history. The official estimate stays B2.`));
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return card('Engine Lab', 'validation', engine,
    h('p', {}, `Tests run: ${v.horizons} (14 days each, no overlap).`),
    h('p', {}, 'Mean error of the predicted weight: ',
      h('span', { class: 'num' }, `B1 ${fmtNum(v.maeB1, 2)} kg · B2 ${fmtNum(v.maeB2, 2)} kg · engine ${fmtNum(v.maeEngine, 2)} kg`)),
    Number.isFinite(v.coverage80) ? h('p', {}, `The engine's 80% range caught ${pct(v.coverage80)} of weigh-ins (target 65-95%).`) : null,
    h('p', {}, `Rule set in advance: the engine must be at least 10% more accurate than ${v.best} and the 90% confidence interval of the difference must be below zero. `,
      h('strong', { 'data-testid': 'rule' }, v.ruleMet ? 'Met.' : 'Not met.')),
    v.ci90 ? h('p', { class: 'sub num' }, `Difference engine - ${v.best}: ${fmtSigned(v.meanDiff, 2)} kg (CI 90%: ${fmtSigned(v.ci90[0], 2)} ... ${fmtSigned(v.ci90[1], 2)})`) : null,
    h('p', { 'data-testid': 'verdict' }, `${VERDICT_TEXT[v.verdict]} The official estimate stays B2.`),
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
    h('main', { class: 'grid' }, overview(vm), timeline(vm), metabolism(vm), lab(vm), validation(vm)),
    h('footer', {}, 'logged kcal = calories as you log them; maintenance is measured in the same unit.'),
  );
}
