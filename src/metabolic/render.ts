// ══ METABOLIC DASHBOARD — DOM + SVG (no framework) ═══════════════════════
// Plain DOM so the page stays tiny and runs inside a WebView2 window: no
// window.open, no alert/confirm, text only through textContent.

import type { DashboardVM } from './viewModel';
import {
  ENERGY_LABELS,
  LAB_HORIZONS,
  VERDICT_TEXT,
  fmtDayMonth,
  fmtKcal,
  fmtNum,
  fmtSigned,
  labPrediction,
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
  loading: 'Se incarca...',
  'no-token': 'Lipseste tokenul feed-ului. Deschide linkul din Andura: Setari > Preferinte > Avansat > Date metabolice in feed.',
  'no-config': 'Pagina nu are adresa bazei de date configurata.',
  error: 'Nu am putut citi feed-ul. Reincerc automat in 5 minute.',
  'no-feed': 'Feed-ul nu exista. Porneste Feed desktop in Andura (Setari > Preferinte > Avansat).',
  'no-block': 'Activeaza Date metabolice in feed in Andura (Setari > Preferinte > Avansat).',
};

// ── Overview ─────────────────────────────────────────────────────────────

function overview(vm: DashboardVM): HTMLElement {
  const rows: Kid[] = [];
  if (vm.maintenance) {
    const m = vm.maintenance;
    const half = Math.round((m.hi - m.lo) / 2);
    rows.push(
      h('div', { class: 'hero' },
        h('span', { class: 'big num', 'data-testid': 'maintenance' }, fmtKcal(m.value)),
        h('span', { class: 'unit' }, 'kcal notate/zi'),
      ),
      h('p', { class: 'sub' }, `Mentenanta, estimare oficiala (B2)${half > 0 ? ` · interval 80%: ±${fmtKcal(half)}` : ''}`),
    );
  } else if (vm.calibration) {
    const need: string[] = [];
    if (vm.calibration.days > 0) need.push(`${vm.calibration.days} zile cu date`);
    if (vm.calibration.weighIns > 0) need.push(`${vm.calibration.weighIns} cantariri`);
    rows.push(h('p', { class: 'sub', 'data-testid': 'calibration' }, `Calibrare: mai trebuie ${need.join(' si ') || 'cateva zile'} pentru prima estimare.`));
  } else {
    rows.push(h('p', { class: 'sub' }, 'Mentenanta nu se poate estima inca (lipsesc calorii notate in ultimele 28 de zile).'));
  }
  const stats: Kid[] = [];
  if (vm.engine) {
    stats.push(stat('Motor (in test)', `${fmtKcal(vm.engine.value)} ±${fmtKcal((vm.engine.hi - vm.engine.lo) / 2)}`, 'kcal notate/zi', 'engine'));
  }
  if (vm.todayKcal !== null) {
    const extra = vm.energy && vm.maintenance ? `${ENERGY_LABELS[vm.energy]} (${fmtSigned(vm.todayKcal - vm.maintenance.value, 0)})` : 'kcal notate';
    stats.push(stat('Azi', fmtKcal(vm.todayKcal), extra, 'today'));
  }
  if (vm.trendKgWeek !== null) stats.push(stat('Trend', fmtSigned(vm.trendKgWeek, 2), 'kg/sapt (ultimele 28 zile)', 'trend'));
  const phase = phaseLabel(vm.phase);
  if (phase) stats.push(stat('Faza', phase, '', 'phase'));
  return card('Sumar', 'overview', ...rows, stats.length ? h('div', { class: 'stats' }, ...stats) : null);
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

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Greutate si calorii notate, ultimele 120 de zile' });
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
      s('title', {}, `${fmtDayMonth(dates[i] ?? '')}: ${fmtKcal(k)} kcal notate`)));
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
  return card('Cronologie', 'timeline',
    svg ?? h('p', { class: 'sub' }, 'Inca nu sunt cantariri de afisat.'),
    svg ? h('p', { class: 'legend' },
      h('span', { class: 'lg dot' }), 'cantarire ',
      h('span', { class: 'lg line' }), 'trend (motor) ',
      h('span', { class: 'lg bar' }), 'kcal notate (axa dreapta)',
    ) : null,
  );
}

// ── Prediction Lab ───────────────────────────────────────────────────────

function lab(vm: DashboardVM): HTMLElement {
  let kcal = vm.defaultPlanKcal;
  let days: number = LAB_HORIZONS[1];
  const range = h('input', { type: 'range', min: '1000', max: '5000', step: '25', value: String(kcal), 'aria-label': 'Calorii planificate pe zi' });
  const num = h('input', { type: 'number', min: '1000', max: '5000', step: '25', value: String(kcal), class: 'num', 'data-testid': 'lab-kcal' });
  const out = h('div', { class: 'lab-out', 'data-testid': 'lab-out', 'aria-live': 'polite' });
  const buttons = LAB_HORIZONS.map((d) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(d === days), 'data-days': String(d) }, `${d} zile`);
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
      out.append(h('p', { class: 'sub' }, 'Predictia porneste dupa calibrare.'));
      return;
    }
    const start = vm.summary.b2?.atOrigin;
    if (start !== undefined) out.append(h('p', { class: 'sub' }, `Azi (trend B2): ${fmtNum(start, 1)} kg`));
    if (p.b2) {
      out.append(h('p', { 'data-testid': 'lab-b2' },
        h('span', { class: 'label' }, 'B2 (oficial): '),
        h('span', { class: 'num value' }, `${fmtNum(p.b2.mean, 1)} kg`),
        h('span', { class: 'unit' }, ` (${fmtNum(p.b2.lo, 1)} - ${fmtNum(p.b2.hi, 1)}, din intervalul mentenantei)`)));
    }
    if (p.engine) {
      out.append(h('p', { 'data-testid': 'lab-engine' },
        h('span', { class: 'label' }, 'Motor (in test): '),
        h('span', { class: 'num value' }, `${fmtNum(p.engine.mean, 1)} kg`),
        h('span', { class: 'unit' }, ` (interval 80%: ${fmtNum(p.engine.lo80, 1)} - ${fmtNum(p.engine.hi80, 1)})`)));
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

  return card('Laborator predictie', 'lab',
    h('div', { class: 'lab-in' },
      h('label', {}, 'kcal notate/zi planificate', range, num),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Orizont' }, ...buttons),
    ),
    out,
  );
}

// ── Validation ───────────────────────────────────────────────────────────

function validation(vm: DashboardVM): HTMLElement {
  const v = vm.validation;
  if (!v) {
    return card('Validare', 'validation',
      h('p', { class: 'sub' }, `Inca nu se poate verifica: primul test cere ${vm.backtestNeedsDays} de zile de istoric. Estimarea oficiala ramane B2.`));
  }
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return card('Validare', 'validation',
    h('p', {}, `Teste verificate: ${v.horizons} (cate 14 zile, fara suprapunere).`),
    h('p', {}, 'Eroare medie a greutatii prezise: ',
      h('span', { class: 'num' }, `B1 ${fmtNum(v.maeB1, 2)} kg · B2 ${fmtNum(v.maeB2, 2)} kg · motor ${fmtNum(v.maeEngine, 2)} kg`)),
    Number.isFinite(v.coverage80) ? h('p', {}, `Intervalul de 80% al motorului a prins ${pct(v.coverage80)} din cantariri (tinta 65-95%).`) : null,
    h('p', {}, `Regula stabilita dinainte: motorul trebuie sa fie cu cel putin 10% mai precis decat ${v.best} si intervalul de incredere 90% al diferentei sa fie sub zero. `,
      h('strong', { 'data-testid': 'rule' }, v.ruleMet ? 'Indeplinita.' : 'Neindeplinita.')),
    v.ci90 ? h('p', { class: 'sub num' }, `Diferenta motor - ${v.best}: ${fmtSigned(v.meanDiff, 2)} kg (CI 90%: ${fmtSigned(v.ci90[0], 2)} ... ${fmtSigned(v.ci90[1], 2)})`) : null,
    h('p', { 'data-testid': 'verdict' }, `${VERDICT_TEXT[v.verdict]} Estimarea oficiala ramane B2.`),
  );
}

// ── Page ─────────────────────────────────────────────────────────────────

function stamp(ts: number): string {
  const d = new Date(ts);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function render(root: HTMLElement, state: ViewState): void {
  const status = state.kind === 'ok'
    ? h('span', { class: `badge ${state.vm.status.toLowerCase()}`, 'data-testid': 'status' }, state.vm.status)
    : null;
  const header = h('header', {},
    h('h1', {}, 'Andura ', h('span', { class: 'accent' }, 'metabolic')),
    status,
    state.kind === 'ok' ? h('span', { class: 'updated' }, `${state.stale ? 'date vechi · ' : ''}actualizat ${stamp(state.vm.ts)}`) : null,
  );
  if (state.kind !== 'ok') {
    root.replaceChildren(header, h('p', { class: 'msg', 'data-testid': 'message' }, MESSAGES[state.kind]));
    return;
  }
  const { vm } = state;
  root.replaceChildren(
    header,
    h('main', { class: 'grid' }, overview(vm), timeline(vm), lab(vm), validation(vm)),
    h('footer', {}, 'kcal notate = caloriile asa cum le notezi; mentenanta e masurata in aceeasi unitate.'),
  );
}
