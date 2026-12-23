// The classic theme's gym look: dark and light, the picked accent, and nothing of it on the
// character themes or with the flag off.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

let mockScheme: 'light' | 'dark' = 'dark';
jest.mock('nativewind', () => ({
  ...jest.requireActual('nativewind'),
  useColorScheme: () => ({ colorScheme: mockScheme, setColorScheme: jest.fn() }),
}));
let mockReduced = false;
jest.mock('../../lib/useReducedMotion', () => ({ useReducedMotion: () => mockReduced }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor',
  useLocalSearchParams: () => ({}),
}));
jest.mock('../../lib/skins/packs', () => {
  const img = { src: 7, x: 0, y: 0, width: 100, height: 100 };
  return {
    PACKS: {
      sig: {
        id: 'sig', name: 'sig', images: { face: img }, decor: [],
        palette: {
          background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0',
          line: '#50607a', accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
        },
        layers: { home: ['face'], rest: ['face'], win: ['face'], pr: ['face'], avatar: ['face'], emblem: ['face'] },
        pr: { title: 'INVENTED', tracks: [] },
        signature: { accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'cut', title: 'condensed' },
      },
    },
  };
});

import { kv } from '../../../src/storage/kv';
import { DEV_FLAGS_KEY, isEnabled } from '../../../src/util/featureFlags.js';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { useSettingsStore, type Accent } from '../../../src/react/stores/settingsStore';
import { t } from '../../../src/i18n/index.js';
import { contrast, mixHex } from '../../lib/skins/skinColors';
import { GYM_ACCENT, GYM_PICTURES, GYM_SHIELD, GYM_SHIELD_END, GYM_VEIL, type GymSceneName, type GymVeil } from '../../lib/skins/classic';
import { useSkinStore } from '../../lib/skins/skinStore';
import { useTheme, type ThemeColors } from '../../lib/theme';
import { dark, light } from '../../lib/tokens';
import { SignatureButton, primaryFill } from '../signature/SignatureButton';
import { SignatureReadinessRing } from '../signature/ReadinessRing';
import { RatingsStrip90Day } from '../Istoric/RatingsStrip90Day';
import Istoric from '../../app/app/istoric';
import { Calendar7Day } from '../Calendar7Day';
import { OverlayHost } from '../OverlayModal';
import { useScheduleStore } from '../../../src/react/stores/scheduleStore';
import LogWeight from '../../app/app/progres/log-weight';
import { useSignature, type Signature } from '../signature';
import { GYM_SCROLL_COVER, GymBackdrop, GymScene, gymScroll } from '../skins/GymScene';
import { SkinScene } from '../skins/SkinScene';
import { RestOverlay } from '../Workout/RestOverlay';
import { PrFlash } from '../Workout/PrFlash';
import { TransitionScreen } from '../Workout/TransitionScreen';
import { SessionTimer } from '../Workout/SessionTimer';
import { SetRatingButtons } from '../Workout/SetRatingButtons';
import { SubHeader } from '../SubHeader';
import SettingsAppearance from '../../app/app/cont/settings-appearance';

const hidden = { includeHiddenElements: true };
const MODES = ['dark', 'light'] as const;
const ACCENTS: Accent[] = ['volt', 'aqua', 'ember', 'violet'];
const LONG = 'Extensii triceps deasupra capului la cablu cu franghie, din picioare';
const flag = (on: boolean): void => kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ classic_gym_look_v1: on }));
const css = (node: { props: { style?: unknown } }): Record<string, unknown> => (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

let seen: { colors: ThemeColors; isDark: boolean; sig: Signature };
function Probe(): null {
  seen = { ...useTheme(), sig: useSignature() };
  return null;
}

beforeEach(() => {
  flag(true);
  mockScheme = 'dark';
  mockReduced = false;
  act(() => {
    useSkinStore.setState({ id: null, mode: 'full' });
    useSettingsStore.setState({ theme: 'dark', accent: 'volt' });
  });
});

describe('which look is on', () => {
  it('ships on', () => {
    kv.removeItem(DEV_FLAGS_KEY);
    expect(isEnabled('classic_gym_look_v1')).toBe(true);
  });

  it('dark and light each have their page, and Auto follows the phone', () => {
    render(<Probe />);
    expect([seen.colors.paper, seen.isDark, seen.sig.shape]).toEqual(['#110f0f', true, 'gym']);
    act(() => useSettingsStore.setState({ theme: 'light' }));
    expect([seen.colors.paper, seen.isDark, seen.sig.shape]).toEqual(['#f8f3eb', false, 'gym']);
    mockScheme = 'light';
    act(() => useSettingsStore.setState({ theme: 'auto' }));
    expect(seen.colors.paper).toBe('#f8f3eb');
    mockScheme = 'dark';
    render(<Probe />);
    expect(seen.colors.paper).toBe('#110f0f');
  });

  it('flag off: the plain palette, no pictures', () => {
    flag(false);
    render(<><Probe /><GymScene scene="bara" /><GymBackdrop pathname="/app/antrenor" /></>);
    expect([seen.colors.paper, seen.sig.shape]).toEqual([dark.paper, 'plain']);
    act(() => useSettingsStore.setState({ theme: 'light' }));
    expect(seen.colors.paper).toBe(light.paper);
    expect(screen.queryByTestId('gym-scene-bara', hidden)).toBeNull();
  });

  it('a character theme renders the same with the flag on and off', () => {
    act(() => {
      useSkinStore.setState({ id: 'sig' });
      useSettingsStore.setState({ theme: 'light', accent: 'aqua' });
    });
    const draw = (): string => {
      const r = render(
        <>
          <Probe />
          <GymBackdrop pathname="/app/antrenor" />
          <SkinScene slot="home" />
          <SubHeader title="T" onBack={() => {}} testIdBack="b" />
          <SessionTimer exerciseName="Curl" exIdx={0} totalExercises={4} sessionStart={null} onExit={() => {}} setsDone={1} setsTotal={9} />
          <RestOverlay countdownSec={40} initialRestSec={90} onSkip={() => {}} nextSetKg={30} nextSetReps={10} />
          <TransitionScreen nextExerciseName="Curl" coachLine="Go" />
          <PrFlash exercise="Curl" deltaKg={2.5} onClose={() => {}} />
        </>,
      );
      const path: unknown[] = [];
      // Reanimated styles point back at themselves.
      const out = JSON.stringify(r.toJSON(), (k, v: unknown) => {
        if (['viewDescriptors', 'jestInlineStyle', 'reanimatedID'].includes(k)) return undefined; // Reanimated internals
        if (typeof v !== 'object' || v === null) return v;
        if (path.includes(v)) return undefined;
        path.push(v);
        return v;
      });
      r.unmount();
      return out;
    };
    const on = draw();
    expect(seen.sig.shape).toBe('cut');
    flag(false);
    expect(draw() === on).toBe(true);
    expect(on).not.toContain('gym-');
  });
});

describe.each(MODES)('contrast in %s', (theme) => {
  it.each(ACCENTS)('text reads on every surface (%s)', (accent) => {
    act(() => useSettingsStore.setState({ theme, accent }));
    render(<Probe />);
    const { colors: c, sig } = seen;
    const low: string[] = [];
    const check = (name: string, a: string, b: string): void => {
      if (contrast(a, b) < 4.5) low.push(`${name} ${contrast(a, b).toFixed(2)}`);
    };
    for (const bg of [c.paper, c.paper2, c.surface.base, c.surface.s2, c.surface.rest]) {
      for (const k of ['ink', 'ink2', 'ink3', 'brick', 'brickDark', 'olive', 'deep', 'aquaInk', 'emberInk', 'quote', 'quoteWarn', 'warn'] as const) check(`${k} on ${bg}`, c[k], bg);
      for (const k of ['recovered', 'partial', 'fatigued'] as const) check(`${k} on ${bg}`, c.recovery[k], bg);
    }
    for (const fill of [...c.cta, ...c.ctaPair, c.accent.volt, c.accent.aqua, c.accent.ember]) check(`onAccent on ${fill}`, c.onAccent, fill);
    for (const fill of primaryFill(sig)) check(`button on ${fill}`, sig.onAccent, fill);
    check('onBrick', c.onBrick, c.brick);
    check('danger', c.status.dangerText, c.status.dangerBg);
    check('info', c.status.infoText, c.status.infoBg);
    check('neutral', c.status.neutralText, c.status.neutralBg);
    expect(low).toEqual([]);
    expect(contrast(c.lineStrong, c.paper)).toBeGreaterThanOrEqual(3);
  });
});

// The real pictures under the real veil: the share of the area behind a text where it does
// not reach 4.5:1. Rows are fractions of the scene's height, columns of its width.
describe('text over the pictures', () => {
  const W = 108;
  const H = 240;
  // sharp is the web app's dev dependency and does not load inside Jest: read in a child node.
  const pixels = (file: string): Buffer =>
    execFileSync(process.execPath, ['-e', `require('sharp')(process.argv[1]).resize(${W}, ${H}).removeAlpha().raw().toBuffer().then((b) => process.stdout.write(b))`, file], { cwd: join(__dirname, '../../..') });
  const at = (stops: readonly (readonly [number, number])[], y: number): number => {
    const i = Math.max(1, stops.findIndex(([p]) => p >= y));
    const [p0, a0] = stops[i - 1]!;
    const [p1, a1] = stops[i]!;
    return a0 + ((a1 - a0) * (y - p0)) / (p1 - p0);
  };
  const hex = (d: Buffer, i: number): string => `#${d.subarray(i, i + 3).toString('hex')}`;

  type Area = readonly [ink: 'ink' | 'ink2' | 'brick', rows: readonly [number, number], cols: readonly [number, number]];
  const CASES: readonly [GymSceneName, GymVeil, readonly Area[]][] = [
    // Coach: brand, then date + title + muscles; rest: the header's two lines.
    ['bara', 'open', [['ink', [0.03, 0.1], [0.04, 0.45]], ['ink', [0.24, 0.4], [0.04, 0.8]], ['ink', [0.03, 0.12], [0.04, 0.96]], ['ink', [0.44, 0.6], [0.06, 0.94]]]],
    // Transition: accent label, name, coach line in the middle.
    ['gantere', 'open', [['ink', [0.42, 0.6], [0.06, 0.94]], ['ink2', [0.5, 0.6], [0.06, 0.94]]]],
    ['gantere', 'dense', [['ink', [0.03, 0.2], [0.04, 0.96]], ['ink2', [0.17, 1], [0.04, 0.96]], ['brick', [0.18, 1], [0.04, 0.96]]]],
    ['sala', 'dense', [['ink', [0.03, 0.2], [0.04, 0.96]], ['ink2', [0.17, 1], [0.04, 0.96]], ['brick', [0.18, 1], [0.04, 0.96]]]],
    ['sala', 'list', [['ink', [0.03, 0.12], [0.04, 0.96]], ['ink2', [0.12, 1], [0.04, 0.96]], ['brick', [0.13, 1], [0.04, 0.96]]]],
    ['gantere', 'list', [['ink', [0.03, 0.12], [0.04, 0.96]], ['ink2', [0.12, 1], [0.04, 0.96]], ['brick', [0.13, 1], [0.04, 0.96]]]],
  ];

  it.each(CASES.flatMap((c) => MODES.map((m) => [c[0], c[1], m, c[2]] as const)))('%s %s %s', (scene, veil, mode, areas) => {
    act(() => useSettingsStore.setState({ theme: mode }));
    render(<Probe />);
    const c = seen.colors;
    const data: Buffer = pixels(join(__dirname, `../../assets/gym/${scene}-${mode}.webp`));
    const bad = areas.map(([ink, rows, cols]) => {
      let n = 0;
      let low = 0;
      for (let y = Math.ceil(rows[0] * H); y < rows[1] * H; y += 1) {
        for (let x = Math.ceil(cols[0] * W); x < cols[1] * W; x += 1) {
          const veiled = mixHex(hex(data, (y * W + x) * 3), c.paper, at(GYM_VEIL[veil][mode], y / H));
          const behind = mixHex(veiled, c.paper, GYM_SHIELD * Math.max(0, 1 - x / W / GYM_SHIELD_END));
          n += 1;
          if (contrast(c[ink], behind) < 4.5) low += 1;
        }
      }
      return `${ink} ${rows.join('-')} ${low / n < 0.03 ? 'ok' : (low / n).toFixed(3)}`;
    });
    expect(bad.filter((b) => !b.endsWith('ok'))).toEqual([]);
  });
});

it('the six pictures are in the repo', () => {
  for (const s of Object.keys(GYM_PICTURES)) for (const m of MODES) expect(existsSync(join(__dirname, `../../assets/gym/${s}-${m}.webp`))).toBe(true);
});

describe('backdrop', () => {
  it.each([
    ['/app/antrenor', 'bara'], ['/app/antrenor/workout', 'gantere'], ['/app/antrenor/workout-preview', 'gantere'], ['/app/istoric', 'gantere'],
    ['/app/istoric/pr-wall', 'gantere'], ['/app/antrenor/post-summary', 'sala'], ['/app/progres', 'sala'], ['/app/cont/settings-prefs', 'sala'],
  ])('%s stands on %s, in the mode in use', (pathname, scene) => {
    act(() => useSettingsStore.setState({ theme: 'light' }));
    render(<GymBackdrop pathname={pathname} />);
    const box = screen.getByTestId(`gym-scene-${scene}`, hidden);
    expect(box.props.pointerEvents).toBe('none');
    expect(screen.getByTestId('gym-picture', hidden).props.source).toBe(GYM_PICTURES[scene as GymSceneName].light);
  });

  it('a picture that fails leaves the plain page', () => {
    render(<GymScene scene="sala" />);
    fireEvent(screen.getByTestId('gym-picture', hidden), 'error');
    expect(screen.queryByTestId('gym-scene-sala', hidden)).toBeNull();
  });
});

it.each(MODES)('a secondary button in %s stands on its own surface, also over the picture', (theme) => {
  act(() => useSettingsStore.setState({ theme, accent: 'aqua' }));
  render(<SignatureButton variant="secondary" label="Verifica-ti energia azi" testID="sec" onPress={() => {}} />);
  const fill = css(screen.getByTestId('sec').children[0] as never).backgroundColor as string;
  expect(contrast(css(screen.getByText('Verifica-ti energia azi')).color as string, fill)).toBeGreaterThanOrEqual(4.5);
});

describe.each(MODES)('finishing touches in %s', (theme) => {
  beforeEach(() => act(() => useSettingsStore.setState({ theme })));
  const distance = (a: string, b: string): number =>
    Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));

  it.each(ACCENTS)('easy, right and hard are three different colours (%s)', (accent) => {
    act(() => useSettingsStore.setState({ accent }));
    render(<><Probe /><SetRatingButtons onRate={() => {}} /></>);
    const [easy, right, hard] = ['usor', 'potrivit', 'greu'].map((r) => css(screen.getByText(t(`setRating.options.${r}`))).color as string) as [string, string, string];
    for (const [a, b] of [[easy, right], [right, hard], [easy, hard]] as const) expect(distance(a, b)).toBeGreaterThan(75);
    for (const c of [easy, right, hard]) for (const bg of [seen.colors.paper, seen.colors.surface.base, seen.colors.surface.s2]) expect(contrast(c, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['primary', 'secondary'] as const)('an inactive %s button still reads', (variant) => {
    render(<SignatureButton variant={variant} label="Salveaza" testID="off" disabled onPress={() => {}} />);
    expect(css(screen.getByTestId('off')).opacity).toBe(1);
    const fill = css(screen.getByTestId('off').children[0] as never).backgroundColor as string;
    expect(contrast(css(screen.getByText('Salveaza')).color as string, fill)).toBeGreaterThanOrEqual(4.5);
  });

  it('the clock over the picture takes the full ink', () => {
    render(<><Probe /><SessionTimer exerciseName="Curl" exIdx={0} totalExercises={4} sessionStart={null} onExit={() => {}} setsDone={1} setsTotal={9} /></>);
    expect(css(screen.getByTestId('workout-elapsed')).color).toBe(seen.colors.ink);
  });

  it('scrolling Coach closes the page over the barbell; the other scenes have no cover', () => {
    render(<GymBackdrop pathname="/app/antrenor" />);
    const cover = (): number => Number(css(screen.getByTestId('gym-scroll-cover', hidden)).opacity);
    expect(cover()).toBe(0);
    act(() => gymScroll.setValue(400));
    expect(cover()).toBeCloseTo(GYM_SCROLL_COVER.opacity);
    act(() => gymScroll.setValue(0));
    screen.unmount();
    render(<GymBackdrop pathname="/app/istoric" />);
    expect(screen.queryByTestId('gym-scroll-cover', hidden)).toBeNull();
  });

  it('the readiness ring without a score stands on its own disc', () => {
    render(<SignatureReadinessRing score={null} testID="ring" />);
    expect(screen.getByTestId('ring-disc', hidden)).toBeTruthy();
    expect(css(screen.getByTestId('ring-value')).opacity).toBe(1);
  });

  it('Log weight carries the display title', () => {
    render(<><Probe /><LogWeight /></>);
    expect(css(screen.getByText(t('progres.logWeight.title')))).toMatchObject({ fontFamily: 'Anton', color: seen.colors.ink });
  });
});

it('the 90-day strip draws a right-on session in its own colour, not a grey line', () => {
  const sessionsHistory = [{ ts: Date.now() - 86_400_000, exercises: [{ sets: [{ rating: 'potrivit' }] }] }];
  act(() => useWorkoutStore.setState({ sessionsHistory } as never));
  render(<><Probe /><RatingsStrip90Day /></>);
  expect(css(screen.getByTestId('rh-cell-12-0', hidden)).backgroundColor).toBe(seen.colors.rating?.aqua);
  act(() => useWorkoutStore.setState({ sessionsHistory: [] }));
});

it('History has no 90-day strip in the gym look', () => {
  render(<Istoric />);
  expect(screen.getByTestId('calendar-heatmap')).toBeTruthy();
  expect(screen.queryByTestId('ratings-strip-90day')).toBeNull();
});

describe('which day is open', () => {
  afterEach(() => { jest.useRealTimers(); act(() => useWorkoutStore.setState({ sessionsHistory: [] })); });

  it.each(MODES)('%s: a day picked in History is filled, unlike today and the trained days', (mode) => {
    act(() => useSettingsStore.setState({ theme: mode }));
    jest.useFakeTimers({ now: new Date(2026, 11, 22, 12), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    const day = (d: number) => ({ ts: new Date(2026, 11, d, 10).getTime(), exercises: [{ sets: [{ rating: 'potrivit' }] }] });
    act(() => useWorkoutStore.setState({ sessionsHistory: [day(20), day(21), day(22)] } as never));
    render(<><Probe /><Istoric /></>);
    fireEvent.press(screen.getByTestId('cal-cell-21'));
    const bg = (d: number) => css(screen.getByTestId(`cal-cell-${d}`)).backgroundColor;
    expect(bg(21)).toBe(seen.sig.accent);
    expect(bg(20)).not.toBe(bg(21));
    expect(bg(22)).not.toBe(bg(21));
    expect(contrast(seen.colors.onAccent, seen.sig.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('the day sheet names its day in full, and the strip outlines that day instead of today', () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 22, 12), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    act(() => useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'], weekStartISO: '2026-12-21', editMode: false }));
    render(<><Probe /><Calendar7Day /><OverlayHost /></>);
    const ring = (i: number) => css(screen.getByTestId(`calendar-day-${i}`)).borderWidth;
    expect([ring(1), ring(2)]).toEqual([2, 1]);
    fireEvent.press(screen.getByTestId('calendar-day-2'));
    expect([ring(1), ring(2)]).toEqual([1, 2]);
    expect(screen.getByTestId('schedule-day-preview-day').props.children).toBe(`${t('weekdays.full.3')}, 23 ${t('months.fullGenitive.11')}`);
  });

  it.each(MODES)('%s: planned days are filled, rest days are not, today is outlined', (mode) => {
    act(() => useSettingsStore.setState({ theme: mode }));
    jest.useFakeTimers({ now: new Date(2026, 11, 23, 9), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'] });
    act(() => useScheduleStore.setState({ days: ['training', 'training', 'rest', 'training', 'training', 'training', 'rest'], weekStartISO: '2026-12-21', editMode: false }));
    render(<><Probe /><Calendar7Day /></>);
    const day = (i: number) => css(screen.getByTestId(`calendar-day-${i}`));
    for (const i of [0, 1, 3, 4, 5]) expect(day(i).backgroundColor).toBe(seen.sig.accent);
    for (const i of [2, 6]) expect(day(i).backgroundColor).not.toBe(seen.sig.accent);
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => day(i).borderWidth)).toEqual([1, 1, 2, 1, 1, 1, 1]);
  });
});

describe('workout pieces', () => {
  it.each(MODES)('rest in %s: one tall card, a large time, every text reads on it', (theme) => {
    act(() => useSettingsStore.setState({ theme }));
    render(<><Probe /><RestOverlay countdownSec={82} initialRestSec={120} onSkip={() => {}} currentExerciseName={LONG} nextSetKg={55} nextSetReps={10} /></>);
    const card = css(screen.getByTestId('rest-overlay'));
    expect(card).toMatchObject({ flexDirection: 'column', backgroundColor: seen.colors.surface.rest });
    expect(css(screen.getByTestId('rest-ring-time'))).toMatchObject({ fontFamily: 'Anton' });
    expect(css(screen.getByTestId('rest-ring-time')).fontSize).toBeGreaterThanOrEqual(48);
    for (const node of [screen.getByTestId('rest-ring-time'), screen.getByTestId('rest-context-line'), screen.getByTestId('rest-next-set'), screen.getByText(t('restOverlay.kicker')), screen.getByText(t('restOverlay.skipCta'))]) {
      expect(contrast(css(node).color as string, card.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    }
    expect(screen.getByTestId('rest-context-line').props.numberOfLines).toBeUndefined();
  });

  it('flag off: the rest card is the old row', () => {
    flag(false);
    render(<RestOverlay countdownSec={82} initialRestSec={120} onSkip={() => {}} />);
    expect(css(screen.getByTestId('rest-overlay'))).toMatchObject({ flexDirection: 'row', left: 12 });
    expect(css(screen.getByTestId('rest-ring-time'))).toMatchObject({ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold' });
  });

  it('a record: the barbell and a burst of light, no confetti, no theme title', () => {
    render(<PrFlash exercise={LONG} deltaKg={2.5} onClose={() => {}} />);
    expect(screen.getByTestId('gym-scene-bara', hidden)).toBeTruthy();
    expect(screen.getByTestId('gym-burst', hidden).props.pointerEvents).toBe('none');
    expect(screen.queryByTestId('confetti-burst', hidden)).toBeNull();
    expect(screen.getByTestId('pr-flash-text')).toHaveTextContent(`${t('workout.prFlash.title')}${t('workout.prFlash.detail', { exercise: LONG, deltaKg: 2.5 })}`);
  });

  it.each(['lite', 'reduced'])('a record in %s starts on the settled light', (why) => {
    mockReduced = why === 'reduced';
    act(() => useSkinStore.setState({ mode: why === 'lite' ? 'lite' : 'full' }));
    render(<PrFlash exercise="Ramat la cablu" deltaKg={2.5} onClose={() => {}} />);
    expect(css(screen.getByTestId('gym-burst', hidden)).opacity).toBe(0.4);
  });

  it('a level set stays calm: no scene, no light', () => {
    render(<PrFlash exercise="Ramat la cablu" deltaKg={0} onClose={() => {}} variant="calibration" />);
    expect(screen.queryByTestId('gym-burst', hidden)).toBeNull();
    expect(screen.queryByTestId('gym-scene-bara', hidden)).toBeNull();
  });

  it('a long next exercise wraps instead of being cut; the ratings keep their action', () => {
    const onRate = jest.fn();
    render(<><TransitionScreen nextExerciseName={LONG} coachLine="Coboara bara controlat" /><SetRatingButtons onRate={onRate} /></>);
    expect(screen.getByTestId('transition-next-name').props.numberOfLines).toBeUndefined();
    fireEvent.press(screen.getByTestId('setrating-greu'));
    expect(onRate).toHaveBeenCalledWith('greu');
  });
});

describe('Appearance', () => {
  it('the swatches show the look\'s accents and System is a mode', () => {
    render(<SettingsAppearance />);
    expect(screen.getByText(t('cont.appearance.accentWarm'))).toBeTruthy();
    expect(screen.queryByText(t('cont.appearance.accentVolt'))).toBeNull();
    fireEvent.press(screen.getByTestId('cont-theme-auto'));
    expect(useSettingsStore.getState().theme).toBe('auto');
    expect(screen.getByTestId('cont-theme-auto').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('cont-theme-dark').props.accessibilityState).toMatchObject({ selected: false });
  });

  it('a picked accent colours the look', () => {
    render(<><Probe /><Text>x</Text></>);
    act(() => useSettingsStore.setState({ accent: 'violet' }));
    expect(seen.colors.brick).toBe(GYM_ACCENT.violet.dark);
  });

  it('flag off: the old swatches and the two modes', () => {
    flag(false);
    render(<SettingsAppearance />);
    expect(screen.getByText(t('cont.appearance.accentVolt'))).toBeTruthy();
    expect(screen.queryByTestId('cont-theme-auto')).toBeNull();
  });
});
