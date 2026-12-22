import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text, StyleSheet } from 'react-native';

// Invented packs: one with a Signature and ring art, one older pack without either.
jest.mock('../../lib/skins/packs', () => {
  const img = { src: 7, x: 0, y: 0, width: 100, height: 100 };
  const palette = {
    background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0',
    line: '#50607a', accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
  };
  const base = (id: string) => ({
    id, name: id, palette, images: { face: img }, decor: [],
    layers: { home: ['face'], rest: ['face'], win: ['face'], pr: ['face'], avatar: ['face'], emblem: ['face'] },
    pr: { title: 'X', tracks: [] },
  });
  return {
    PACKS: {
      sig: {
        ...base('sig'),
        signature: {
          accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'cut', title: 'condensed',
          recovery: { fresh: '#64efaf', easing: '#ffca62', loaded: '#ff8079' },
        },
        ring: { src: 9, size: 580, center: [290, 290], radius: 194, band: 25, neutral: '#391924', progress: '#ff697d' },
      },
      old: base('old'),
    },
  };
});

import { kv } from '../../../src/storage/kv';
import { DEV_FLAGS_KEY } from '../../../src/util/featureFlags.js';
import { PACKS } from '../../lib/skins/packs';
import { useSkinStore } from '../../lib/skins/skinStore';
import { signaturePalette, skinColors } from '../../lib/skins/skinColors';
import { ringArc, ringGeometry, signatureOf, useSignature } from '../../lib/skins/signature';
import type { SkinPack } from '../../lib/skins/types';
import { useTheme } from '../../lib/theme';
import { dark, radius } from '../../lib/tokens';
import {
  DisplayTitle,
  SectionLabel,
  SignatureButton,
  SignatureCard,
  SignatureReadinessRing,
  SignatureSeal,
  SignatureSegmented,
  decorProps,
} from '../signature';
import { _forgetBrokenRings } from '../signature/ReadinessRing';
import { displayTitleStyle } from '../signature/SignatureText';

const hidden = { includeHiddenElements: true };
const sigPack = (PACKS as Record<string, SkinPack>).sig!;
const oldPack = (PACKS as Record<string, SkinPack>).old!;

function Probe() {
  const s = useSignature();
  const { colors } = useTheme();
  return <Text testID="probe">{JSON.stringify({ shape: s.shape, accent: s.accent, radius: s.radius, paper: colors.paper, fresh: colors.recovery.recovered, ring: s.ring !== null, emblem: s.emblem })}</Text>;
}
const probe = () => JSON.parse(String(screen.getByTestId('probe').props.children)) as Record<string, unknown>;

beforeEach(() => {
  kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: true, classic_gym_look_v1: false }));
  useSkinStore.setState({ id: null, mode: 'full' });
  _forgetBrokenRings();
});

describe('signature tokens', () => {
  it('no skin: plain shape on the standard colours', () => {
    render(<Probe />);
    expect(probe()).toEqual({ shape: 'plain', accent: dark.brick, radius: radius.DEFAULT, paper: dark.paper, fresh: expect.any(String), ring: false, emblem: null });
  });

  it('a pack with a signature: its shape, radius, colours, recovery scale, ring and emblem', () => {
    act(() => useSkinStore.getState().pick('sig'));
    render(<Probe />);
    expect(probe()).toEqual({ shape: 'cut', accent: '#ff655e', radius: 4, paper: '#13080d', fresh: '#64efaf', ring: true, emblem: 7 });
  });

  it('an older pack without signature keeps its palette, plain cards and no ring', () => {
    act(() => useSkinStore.getState().pick('old'));
    render(<Probe />);
    const p = probe();
    expect(p.shape).toBe('plain');
    expect(p.paper).toBe('#05070c');
    expect(p.ring).toBe(false);
    expect(p.fresh).toBe(skinColors(oldPack.palette).recovery.recovered);
  });

  it('signature colours replace the palette ones, the rest of the palette stays', () => {
    const p = signaturePalette(sigPack.palette, sigPack.signature);
    expect(p).toMatchObject({ background: '#13080d', surface: '#391319', accent: '#ff655e', accentText: '#100d12', surface2: '#243046', danger: '#aa2233' });
    expect(signaturePalette(oldPack.palette, undefined)).toBe(oldPack.palette);
    const c = skinColors(sigPack.palette, sigPack.signature);
    expect(c.recovery).toEqual({ recovered: '#64efaf', partial: '#ffca62', fatigued: '#ff8079' });
    expect(c.onAccent).toBe('#100d12');
  });

  it('signatureOf takes the edge from the accent and the title face from the pack', () => {
    const s = signatureOf(sigPack, skinColors(sigPack.palette, sigPack.signature));
    expect(s.edge).toMatch(/^rgba?\(|^#/);
    expect(s.title).toBe('condensed');
    expect(signatureOf(null, skinColors(oldPack.palette)).ring).toBeNull();
  });
});

describe('ring progress math', () => {
  const r = 32;
  const c = 2 * Math.PI * r;
  it('85 fills 85% of the circle, not all of it', () => {
    const a = ringArc(85, r);
    expect(a).toMatchObject({ empty: false, fraction: 0.85, value: 85 });
    expect(a.dash[0]).toBeCloseTo(c * 0.85);
    expect(a.dash[1]).toBeCloseTo(c);
    expect(a.dash[0]).toBeLessThan(c);
  });
  it('clamps and rounds', () => {
    expect(ringArc(120, r).value).toBe(100);
    expect(ringArc(-4, r)).toMatchObject({ value: 0, fraction: 0, empty: false });
    expect(ringArc(84.6, r).value).toBe(85);
  });
  it('no score is empty, not zero', () => {
    for (const v of [null, undefined, Number.NaN]) expect(ringArc(v, r)).toEqual({ empty: true, fraction: 0, value: null, dash: [0, c] });
  });
  it('places the band of the art at the drawn size', () => {
    const g = ringGeometry(sigPack.ring!, 96);
    expect(g.cx).toBeCloseTo(48);
    expect(g.r).toBeCloseTo((194 * 96) / 580);
    expect(g.band).toBeCloseTo((25 * 96) / 580);
  });
});

describe('readiness ring', () => {
  it('draws the art and the real score on its band', () => {
    act(() => useSkinStore.getState().pick('sig'));
    render(<SignatureReadinessRing score={85} />);
    expect(screen.getByTestId('signature-ring-value')).toHaveTextContent('85');
    expect(screen.getByTestId('signature-ring-image', hidden)).toBeTruthy();
    const arc = screen.getByTestId('signature-ring-arc', hidden);
    const r = (194 * 96) / 580;
    expect(arc.props.strokeDasharray[0]).toBeCloseTo(2 * Math.PI * r * 0.85);
  });

  it('no score: a dash, no arc, and the ring still opens Energy Check', () => {
    act(() => useSkinStore.getState().pick('sig'));
    const open = jest.fn();
    render(<SignatureReadinessRing score={null} onPress={open} accessibilityLabel="Check your energy" />);
    expect(screen.getByTestId('signature-ring-value')).toHaveTextContent('—');
    expect(screen.queryByTestId('signature-ring-arc', hidden)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Check your energy' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('a ring picture that fails falls back to a plain arc, without crashing', () => {
    act(() => useSkinStore.getState().pick('sig'));
    render(<SignatureReadinessRing score={60} />);
    act(() => screen.getByTestId('signature-ring-image', hidden).props.onError());
    expect(screen.queryByTestId('signature-ring-image', hidden)).toBeNull();
    expect(screen.getByTestId('signature-ring-arc', hidden)).toBeTruthy();
    expect(screen.getByTestId('signature-ring-value')).toHaveTextContent('60');
  });

  it('an older pack or no skin: plain arc, no picture', () => {
    act(() => useSkinStore.getState().pick('old'));
    const { rerender } = render(<SignatureReadinessRing score={40} />);
    expect(screen.queryByTestId('signature-ring-image', hidden)).toBeNull();
    expect(screen.getByTestId('signature-ring-arc', hidden)).toBeTruthy();
    act(() => useSkinStore.getState().pick(null));
    rerender(<SignatureReadinessRing score={40} />);
    expect(screen.getByTestId('signature-ring-value')).toHaveTextContent('40');
  });
});

describe('decorations stay out of touch and screen readers', () => {
  it('ring art and seal are hidden and untouchable', () => {
    act(() => useSkinStore.getState().pick('sig'));
    render(<><SignatureReadinessRing score={85} /><SignatureSeal /></>);
    for (const id of ['signature-ring-art', 'signature-seal']) {
      expect(screen.queryByTestId(id)).toBeNull();
      const el = screen.getByTestId(id, hidden);
      expect(el.props).toMatchObject({ pointerEvents: 'none', importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true });
    }
    expect(decorProps.pointerEvents).toBe('none');
  });

  it('no seal without a skin', () => {
    render(<SignatureSeal />);
    expect(screen.queryByTestId('signature-seal', hidden)).toBeNull();
  });
});

describe('primitives', () => {
  it('standard theme: card and primary button are the usual Pulse ones', () => {
    const press = jest.fn();
    render(<SignatureCard testID="c"><SignatureButton label="View summary" onPress={press} testID="b" /></SignatureCard>);
    expect(screen.queryByTestId('c-body')).toBeNull();
    fireEvent.press(screen.getByTestId('b'));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('every shape renders a card and working buttons', () => {
    for (const shape of ['cut', 'steel', 'edge', 'offset', 'filigree', 'arc'] as const) {
      sigPack.signature!.shape = shape;
      act(() => useSkinStore.getState().pick('sig'));
      const press = jest.fn();
      const { unmount } = render(
        <SignatureCard testID="c" seal>
          <SignatureButton label="Complete set" onPress={press} testID="b1" />
          <SignatureButton label="Skip" variant="secondary" onPress={press} testID="b2" />
        </SignatureCard>,
      );
      fireEvent(screen.getByTestId('c-body'), 'layout', { nativeEvent: { layout: { width: 330, height: 200 } } });
      fireEvent.press(screen.getByRole('button', { name: 'Complete set' }));
      fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
      expect(press).toHaveBeenCalledTimes(2);
      unmount();
      act(() => useSkinStore.getState().pick(null));
    }
    sigPack.signature!.shape = 'cut';
  });

  it('a disabled button does not fire', () => {
    act(() => useSkinStore.getState().pick('sig'));
    const press = jest.fn();
    render(<SignatureButton label="Go" onPress={press} disabled />);
    fireEvent.press(screen.getByRole('button', { name: 'Go' }));
    expect(press).not.toHaveBeenCalled();
  });

  it('segmented pill: picks, marks the selected tab, 48 dp target', () => {
    act(() => useSkinStore.getState().pick('sig'));
    const pick = jest.fn();
    render(<SignatureSegmented options={[{ key: 'front', label: 'Front' }, { key: 'back', label: 'Back' }]} value="front" onChange={pick} />);
    expect(screen.getByRole('tab', { name: 'Front', selected: true })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Back', selected: false })).toBeTruthy();
    const back = screen.getByRole('tab', { name: 'Back' });
    expect(36 + back.props.hitSlop.top + back.props.hitSlop.bottom).toBeGreaterThanOrEqual(48);
    fireEvent.press(back);
    expect(pick).toHaveBeenCalledWith('back');
  });

  it('labels and titles: headings, tabular numbers, serif for serif packs, diacritics kept', () => {
    render(<><SectionLabel>Recuperare</SectionLabel><DisplayTitle>Spate și umeri</DisplayTitle></>);
    expect(screen.getAllByRole('header')).toHaveLength(2);
    expect(screen.getByText('Spate și umeri')).toBeTruthy();
    // A one-line day title is redrawn slanted (decorative) once measured; the real Text stays
    // for screen readers. Names stay upright.
    render(<><DisplayTitle testID="hero-t">Pull</DisplayTitle><DisplayTitle testID="name-t" size="name">Hammer Curl</DisplayTitle></>);
    expect(screen.queryByTestId('hero-t-slant', { includeHiddenElements: true })).toBeNull();
    fireEvent(screen.getByTestId('hero-t'), 'textLayout', { nativeEvent: { lines: [{ x: 0, y: 0, width: 120, height: 70, ascender: 60, descender: 10, capHeight: 50, xHeight: 30, text: 'PULL' }] } });
    expect(screen.getByTestId('hero-t-slant', { includeHiddenElements: true })).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('hero-t').props.style).opacity).toBe(0);
    expect(screen.getByRole('header', { name: 'Pull' })).toBeTruthy();
    expect(screen.queryByTestId('name-t-slant', { includeHiddenElements: true })).toBeNull();
    const condensed = displayTitleStyle('hero', 'condensed', '#fff');
    expect(condensed).toMatchObject({ fontFamily: 'Anton', fontSize: 63, fontVariant: ['tabular-nums'], textTransform: 'uppercase' });
    // Names and numbers stand upright; the weights use Anton on every pack.
    expect(displayTitleStyle('name', 'condensed', '#fff')).toMatchObject({ fontFamily: 'Anton' });
        expect(condensed.lineHeight!).toBeGreaterThan(63);
    const serif = displayTitleStyle('hero', 'serif', '#fff');
    expect(serif.fontFamily).not.toBe('Anton');
        expect(displayTitleStyle('value', 'serif', '#fff').fontFamily).toBe('Anton');
  });
});
