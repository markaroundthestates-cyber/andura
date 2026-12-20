import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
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

const flag = (on: boolean): void => kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: on }));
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
