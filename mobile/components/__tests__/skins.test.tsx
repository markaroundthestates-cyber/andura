import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Keyboard, Text } from 'react-native';
import type { SkinPack, SkinSlot } from '../../lib/skins/types';

// An invented pack: the engine must take a theme it has never heard of.
jest.mock('../../lib/skins/packs', () => {
  const img = (x: number) => ({ src: 1, x, y: 0, width: 100, height: 200 });
  const pack = (id: string): unknown => ({
    id,
    name: `Pack ${id}`,
    palette: {
      background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0',
      line: '#50607a', accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
    },
    images: { background: img(0), hero: img(10), aura: img(20), back: img(0), arm: { ...img(5), pivot: [40, 60] }, fx_1: img(7), face: img(0) },
    layers: { home: ['background', 'aura', 'hero'], rest: ['background', 'hero'], win: ['background', 'hero'], pr: ['back', 'arm', 'fx_1'], avatar: ['face'], emblem: ['face'] },
    decor: ['aura', 'fx_1'],
    pr: { title: 'INVENTED', tracks: [{ layer: 'arm', delayMs: 100, durationMs: 300, from: { rotate: -3, opacity: 0 }, easing: 'impact' }] },
  });
  return { PACKS: { alpha: pack('alpha'), beta: pack('beta') } };
});

const mockPlayer = { listeners: {} as Record<string, (e: unknown) => void>, playing: false, play: jest.fn() } as Record<string, unknown> & { listeners: Record<string, (e: unknown) => void> };
jest.mock('expo-video', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  return {
    VideoView: View,
    useVideoPlayer: (_src: unknown, setup: (p: unknown) => void) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('react').useState(() => setup(mockPlayer));
      mockPlayer.addListener = (name: string, fn: (e: unknown) => void) => {
        mockPlayer.listeners[name] = fn;
        return { remove: jest.fn() };
      };
      return mockPlayer;
    },
  };
});

let mockReduced = false;
jest.mock('../../lib/useReducedMotion', () => ({ useReducedMotion: () => mockReduced }));

import { kv } from '../../../src/storage/kv';
import { DEV_FLAGS_KEY } from '../../../src/util/featureFlags.js';
import { PACKS } from '../../lib/skins/packs';
import { SKIN_KEY, packFor, useSkinStore } from '../../lib/skins/skinStore';
import { contrast, skinColors } from '../../lib/skins/skinColors';
import { useTheme } from '../../lib/theme';
import { dark } from '../../lib/tokens';
import { SkinScene, SkinWarm, _forgetBrokenScenes } from '../skins/SkinScene';
import { SkinPicker } from '../skins/SkinPicker';
import { PrFlash } from '../Workout/PrFlash';
import { SkinStrip } from '../skins/SkinLoop';
import { UserAvatar } from '../Avatar/UserAvatar';

const flag = (on: boolean): void => kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: on, classic_gym_look_v1: false }));
const hidden = { includeHiddenElements: true };
const pictures = (slot: SkinSlot) => screen.getByTestId(`skin-scene-${slot}`, hidden).findAllByType('Image' as never);
const loadAll = (slot: SkinSlot): void => {
  act(() => pictures(slot).forEach((p: { props: { onLoad: () => void } }) => p.props.onLoad()));
};

function Probe(): React.JSX.Element {
  const { colors, isDark } = useTheme();
  return <Text testID="probe">{`${colors.paper} ${isDark}`}</Text>;
}

beforeEach(() => {
  flag(true);
  _forgetBrokenScenes();
  useSkinStore.setState({ id: null, mode: 'full' });
});
afterEach(() => jest.useRealTimers());

describe('skins', () => {
  it('nothing picked: the usual colours, no scene', () => {
    render(<><Probe /><SkinScene slot="home" /></>);
    expect(screen.getByTestId('probe')).toHaveTextContent(`${dark.paper} true`);
    expect(screen.queryByTestId('skin-scene-home', hidden)).toBeNull();
  });

  it('flag off or unknown id: a saved choice is ignored', () => {
    expect(packFor('gone')).toBeNull();
    expect(packFor('constructor')).toBeNull();
    flag(false);
    expect(packFor('alpha')).toBeNull();
  });

  it('a pick colours the app at once and is kept on the phone', () => {
    render(<Probe />);
    act(() => useSkinStore.getState().pick('alpha'));
    expect(screen.getByTestId('probe')).toHaveTextContent('#05070c true');
    expect(JSON.parse(kv.getItem(SKIN_KEY)!)).toEqual({ id: 'alpha', mode: 'full' });
  });

  it.each(['home', 'rest', 'win', 'pr'] as const)('draws the %s layers of an invented theme', (slot) => {
    act(() => useSkinStore.getState().pick('beta'));
    const onShown = jest.fn();
    render(<SkinScene slot={slot} onShown={onShown} />);
    expect(pictures(slot)).toHaveLength(PACKS.beta!.layers[slot].length);
    expect(onShown).not.toHaveBeenCalled();
    loadAll(slot);
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  it('the home particles float; still for reduced motion, gone in Lite', () => {
    const alpha = PACKS.alpha as { layers: Record<string, readonly string[]>; images: Record<string, unknown>; decor: readonly string[] };
    const before = { ...alpha };
    alpha.images = { ...alpha.images, particles: { src: 1, x: 0, y: 0, width: 100, height: 100 } };
    alpha.layers = { ...alpha.layers, home: ['background', 'particles', 'hero'] };
    alpha.decor = ['particles'];
    try {
      act(() => useSkinStore.getState().pick('alpha'));
      const onShown = jest.fn();
      const view = render(<SkinScene slot="home" onShown={onShown} />);
      expect(screen.getByTestId('skin-floating', hidden).findAllByType('Image' as never)).toHaveLength(2);
      act(() => pictures('home').forEach((p: { props: { onLoad?: () => void } }) => p.props.onLoad?.()));
      expect(onShown).toHaveBeenCalledTimes(1);
      act(() => useSkinStore.setState({ mode: 'lite' }));
      expect(screen.queryByTestId('skin-floating', hidden)).toBeNull();
      view.unmount();
      mockReduced = true;
      useSkinStore.setState({ mode: 'full' });
      render(<SkinScene slot="home" />);
      expect(pictures('home')).toHaveLength(3);
      expect(screen.queryByTestId('skin-floating', hidden)).toBeNull();
    } finally {
      mockReduced = false;
      Object.assign(alpha, before);
    }
  });

  it('Lite leaves the effects out', () => {
    useSkinStore.setState({ id: 'alpha', mode: 'lite' });
    render(<><SkinScene slot="home" /><SkinScene slot="pr" /></>);
    expect(pictures('home')).toHaveLength(2);
    expect(pictures('pr')).toHaveLength(2);
  });

  it('a picture that fails removes the scene, and it stays off', () => {
    act(() => useSkinStore.getState().pick('alpha'));
    const first = render(<SkinScene slot="home" />);
    act(() => pictures('home')[1]!.props.onError());
    expect(screen.queryByTestId('skin-scene-home', hidden)).toBeNull();
    first.unmount();
    render(<SkinScene slot="home" />);
    expect(screen.queryByTestId('skin-scene-home', hidden)).toBeNull();
  });

  it('record: the text is there before the pictures, then the scene takes over', () => {
    act(() => useSkinStore.getState().pick('alpha'));
    render(<PrFlash exercise="Bench Press" deltaKg={2.5} onClose={jest.fn()} />);
    expect(screen.getByTestId('pr-flash-detail')).toBeTruthy();
    expect(screen.getByTestId('pr-flash-text').props.entering).toBeUndefined();
    expect(screen.queryByText('INVENTED')).toBeNull();
    loadAll('pr');
    expect(screen.getByText('INVENTED')).toBeTruthy();
    expect(screen.getByTestId('pr-flash-detail')).toBeTruthy();
  });

  it('record: pictures later than 500 ms leave the usual flash', () => {
    jest.useFakeTimers();
    act(() => useSkinStore.getState().pick('alpha'));
    render(<PrFlash exercise="Bench Press" deltaKg={2.5} onClose={jest.fn()} />);
    act(() => jest.advanceTimersByTime(501));
    expect(screen.queryByTestId('skin-scene-pr', hidden)).toBeNull();
    expect(screen.getByTestId('pr-flash-detail')).toBeTruthy();
  });

  it('the record pictures can be decoded ahead, without effects in Lite, and not after a failure', () => {
    render(<SkinWarm slot="pr" />);
    expect(screen.queryByTestId('skin-warm-pr', hidden)).toBeNull();
    act(() => useSkinStore.setState({ id: 'alpha' }));
    const warm = () => screen.getByTestId('skin-warm-pr', hidden).findAllByType('Image' as never);
    expect(warm()).toHaveLength(3);
    act(() => useSkinStore.setState({ mode: 'lite' }));
    expect(warm()).toHaveLength(2);
  });

  it('a level set never gets the scene', () => {
    act(() => useSkinStore.getState().pick('alpha'));
    render(<PrFlash exercise="Bench Press" deltaKg={2.5} variant="calibration" onClose={jest.fn()} />);
    expect(screen.queryByTestId('skin-scene-pr', hidden)).toBeNull();
  });

  it('the picker switches and goes back to Andura; hidden when the flag is off', () => {
    const view = render(<SkinPicker />);
    fireEvent.press(screen.getByTestId('skin-beta'));
    fireEvent.press(screen.getByTestId('skin-mode-lite'));
    expect(useSkinStore.getState()).toMatchObject({ id: 'beta', mode: 'lite' });
    fireEvent.press(screen.getByTestId('skin-andura'));
    expect(useSkinStore.getState().id).toBeNull();
    view.unmount();
    flag(false);
    render(<SkinPicker />);
    expect(screen.queryByTestId('skin-picker')).toBeNull();
  });

  it('every text colour made from a palette reads on its three surfaces', () => {
    const p = (PACKS.alpha as SkinPack).palette;
    const c = skinColors(p);
    for (const bg of [p.background, p.surface, p.surface2]) {
      for (const k of ['ink', 'ink2', 'ink3', 'brick', 'brickDark', 'olive', 'deep', 'aquaInk', 'emberInk', 'warn'] as const) {
        expect({ k, bg, ok: contrast(c[k], bg) >= 4.5 }).toEqual({ k, bg, ok: true });
      }
    }
  });
});

it('the user is shown as the theme character, and as themselves without it', () => {
  render(<><UserAvatar own avatarId="ai-01" /><UserAvatar avatarId="ai-02" /></>);
  expect(screen.queryByTestId('avatar-character')).toBeNull();
  act(() => useSkinStore.getState().pick('alpha'));
  expect(screen.getAllByTestId('avatar-character')).toHaveLength(1);
  act(() => useSkinStore.getState().pick(null));
  expect(screen.queryByTestId('avatar-character')).toBeNull();
});

describe('a pack with a record clip', () => {
  const pr = (): { video?: number } => (PACKS.alpha as unknown as { pr: { video?: number } }).pr;
  const flash = (onClose = jest.fn()): jest.Mock => {
    render(<PrFlash exercise="Bench" deltaKg={2.5} onClose={onClose} />);
    return onClose;
  };
  beforeEach(() => {
    pr().video = 7;
    act(() => useSkinStore.getState().pick('alpha'));
  });
  afterEach(() => {
    delete pr().video;
    mockReduced = false;
  });

  it('plays silently beside music, and closes a full time after it starts', () => {
    jest.useFakeTimers();
    const onClose = flash();
    expect(screen.getByTestId('skin-clip', hidden)).toBeTruthy();
    expect(screen.queryByTestId('skin-scene-pr', hidden)).toBeNull();
    // The text waits for nothing and does not move when the clip starts.
    const place = screen.getByTestId('pr-flash-text').props.style;
    expect(place).toMatchObject({ position: 'absolute' });
    expect(mockPlayer).toMatchObject({ muted: true, loop: false, audioMixingMode: 'mixWithOthers' });
    act(() => { jest.advanceTimersByTime(800); });
    act(() => mockPlayer.listeners.playingChange!({ isPlaying: true }));
    expect(screen.getByTestId('pr-flash-text').props.style).toEqual(place);
    act(() => { jest.advanceTimersByTime(2500); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(200); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('too late or broken: the usual flash, still closing on time', () => {
    jest.useFakeTimers();
    const onClose = flash();
    act(() => { jest.advanceTimersByTime(1300); });
    expect(screen.queryByTestId('skin-clip', hidden)).toBeNull();
    expect(screen.getByTestId('pr-flash-detail')).toBeTruthy();
    expect(screen.getByTestId('pr-flash-text').props.style).not.toMatchObject({ position: 'absolute' });
    act(() => { jest.advanceTimersByTime(1400); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Lite and reduced motion keep the still scene', () => {
    act(() => useSkinStore.setState({ mode: 'lite' }));
    flash();
    expect(screen.queryByTestId('skin-clip', hidden)).toBeNull();
    expect(screen.getByTestId('skin-scene-pr', hidden)).toBeTruthy();
    screen.unmount();
    act(() => useSkinStore.setState({ mode: 'full' }));
    mockReduced = true;
    flash();
    expect(screen.queryByTestId('skin-clip', hidden)).toBeNull();
  });
});

describe('a pack with living clips', () => {
  const pack = (): { live?: Record<string, number> } => PACKS.alpha as unknown as { live?: Record<string, number> };
  beforeEach(() => {
    pack().live = { home: 11, rest: 12, ready: 13, win: 14, active: 15 };
    delete mockPlayer.currentTime;
    act(() => useSkinStore.getState().pick('alpha'));
  });
  afterEach(() => {
    delete pack().live;
    mockReduced = false;
  });
  const loop = () => screen.queryByTestId('skin-loop', hidden);

  it('Coach: a silent clip in a loop, its own particles, the stills only until its first frame', () => {
    render(<SkinScene slot="home" />);
    loadAll('home');
    expect(loop()).toBeTruthy();
    expect(mockPlayer).toMatchObject({ muted: true, loop: true, audioMixingMode: 'mixWithOthers' });
    expect(screen.queryByTestId('skin-floating', hidden)).toBeNull();
    const stills = () => screen.getByTestId('skin-stills', hidden);
    expect(stills().props.style).toContainEqual({ opacity: 1 });
    act(() => mockPlayer.listeners.playingChange!({ isPlaying: true }));
    expect(stills().props.style).toContainEqual({ opacity: 0 });
  });

  it('rest: breathing, then the last 10 s in step with the timer, back when the rest is extended', () => {
    const { rerender } = render(<SkinScene slot="rest" restLeft={42} />);
    expect(loop()!.props.player).toMatchObject({ loop: true });
    rerender(<SkinScene slot="rest" restLeft={7} />);
    expect(mockPlayer).toMatchObject({ loop: false, currentTime: 3 });
    rerender(<SkinScene slot="rest" restLeft={40} />);
    expect(mockPlayer).toMatchObject({ loop: true });
  });

  it('a record over the rest stops its clip; Lite and reduced motion keep the stills', () => {
    render(<SkinScene slot="rest" restLeft={42} still />);
    expect(loop()).toBeNull();
    expect(pictures('rest').length).toBeGreaterThan(0);
    screen.unmount();
    act(() => useSkinStore.setState({ mode: 'lite' }));
    render(<SkinScene slot="win" />);
    expect(loop()).toBeNull();
    screen.unmount();
    act(() => useSkinStore.setState({ mode: 'full' }));
    mockReduced = true;
    render(<SkinScene slot="home" />);
    expect(loop()).toBeNull();
  });

  it('the app away: no clip decodes', () => {
    let onChange: (s: string) => void = () => undefined;
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
      onChange = fn as (s: string) => void;
      return { remove: jest.fn() } as never;
    });
    render(<SkinScene slot="home" />);
    expect(loop()).toBeTruthy();
    act(() => onChange('background'));
    expect(loop()).toBeNull();
    act(() => onChange('active'));
    expect(loop()).toBeTruthy();
    spy.mockRestore();
  });

  it('a strip lies behind the real header, plays once, and leaves it alone without a clip or with the keyboard up', () => {
    const header = <Text testID="header">Bench</Text>;
    const keys: Record<string, () => void> = {};
    const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation((e, fn) => {
      keys[e] = fn as () => void;
      return { remove: jest.fn() } as never;
    });
    render(<SkinStrip kind="active" once bleed={20}>{header}</SkinStrip>);
    expect(screen.getByTestId('skin-strip-active')).toBeTruthy();
    expect(screen.getByTestId('header')).toBeTruthy();
    expect(mockPlayer).toMatchObject({ loop: false });
    act(() => keys.keyboardDidShow!());
    expect(loop()).toBeNull();
    expect(screen.getByTestId('header')).toBeTruthy();
    screen.unmount();
    render(<SkinStrip kind="progress" bleed={24}>{header}</SkinStrip>);
    expect(screen.queryByTestId('skin-strip-progress')).toBeNull();
    expect(loop()).toBeNull();
    expect(screen.getByTestId('header')).toBeTruthy();
    spy.mockRestore();
  });
});

describe('clips that follow one another', () => {
  const pack = (): { live?: Record<string, number> } => PACKS.alpha as unknown as { live?: Record<string, number> };
  beforeEach(() => {
    pack().live = { rest: 12, ready: 13, active: 15 };
    delete mockPlayer.currentTime;
    act(() => useSkinStore.getState().pick('alpha'));
  });
  afterEach(() => {
    delete pack().live;
  });
  const stills = () => screen.getByTestId('skin-stills', hidden);

  it('the ready clip keeps the stills until its own first frame, and a failed one gives them back', () => {
    const { rerender } = render(<SkinScene slot="rest" restLeft={42} />);
    act(() => mockPlayer.listeners.playingChange!({ isPlaying: true }));
    expect(stills().props.style).toContainEqual({ opacity: 0 });
    rerender(<SkinScene slot="rest" restLeft={9} />);
    expect(stills().props.style).toContainEqual({ opacity: 1 });
    act(() => mockPlayer.listeners.playingChange!({ isPlaying: true }));
    expect(stills().props.style).toContainEqual({ opacity: 0 });
    act(() => mockPlayer.listeners.statusChange!({ status: 'error' }));
    expect(stills().props.style).toContainEqual({ opacity: 1 });
  });

  it('a once strip that has played comes back on its last frame after the keyboard, not from the start', () => {
    const keys: Record<string, () => void> = {};
    const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation((e, fn) => {
      keys[e] = fn as () => void;
      return { remove: jest.fn() } as never;
    });
    mockPlayer.duration = 4;
    render(<SkinStrip kind="active" once bleed={20}><Text>Bench</Text></SkinStrip>);
    expect(mockPlayer.currentTime).toBeUndefined();
    act(() => mockPlayer.listeners.playToEnd!(undefined));
    act(() => keys.keyboardDidShow!());
    act(() => keys.keyboardDidHide!());
    expect(mockPlayer.currentTime).toBeCloseTo(3.95);
    spy.mockRestore();
    delete mockPlayer.duration;
  });
});

// Synced since 2026-12-22 (src/firebase.js SYNC_KEYS).
describe('a theme picked on another phone', () => {
  const arrives = (v: unknown): void => {
    if (v === null) kv.removeItem(SKIN_KEY); else kv.setItem(SKIN_KEY, JSON.stringify(v));
    act(() => { globalThis.dispatchEvent(new CustomEvent('andura:choices')); });
  };
  const Paper = () => <Text testID="paper">{useTheme().colors.paper}</Text>;

  it('comes on without a restart, and goes away with the account', () => {
    arrives({ id: 'alpha', mode: 'lite' });
    expect(useSkinStore.getState()).toMatchObject({ id: 'alpha', mode: 'lite' });
    arrives(null);
    expect(useSkinStore.getState()).toMatchObject({ id: null, mode: 'full' });
  });

  it('not in this build: the classic look, and the choice is not written over', () => {
    arrives(null);
    render(<Paper />);
    const classic = screen.getByTestId('paper').props.children;
    const stamps = kv.getItem('sync-lww-ts');
    arrives({ id: 'not-in-this-build', mode: 'full' });
    expect(screen.getByTestId('paper').props.children).toBe(classic);
    render(<SkinPicker />);
    expect(packFor(useSkinStore.getState().id)).toBeNull();
    expect(kv.getItem(SKIN_KEY)).toBe(JSON.stringify({ id: 'not-in-this-build', mode: 'full' }));
    expect(kv.getItem('sync-lww-ts')).toBe(stamps);
  });
});
