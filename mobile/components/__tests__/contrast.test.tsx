// Text drawn in places the token checks (themeColors.test) do not cover: on a danger fill,
// on the rest card (dark in Light too), and warnings written in a bright accent.
import { render, screen, act } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));

import { ConfirmScreen } from '../cont/ConfirmScreen';
import { RestOverlay } from '../Workout/RestOverlay';
import { contrast } from '../../lib/skins/skinColors';
import { getThemeColors } from '../../lib/theme';
import { useSettingsStore, type Accent } from '../../../src/react/stores/settingsStore';
import { t } from '../../../src/i18n/index.js';
import { kv } from '../../../src/storage/kv';

const colorOf = (node: { props: { style?: unknown } }): string =>
  (StyleSheet.flatten(node.props.style as never) as { color: string }).color;

afterEach(() => act(() => useSettingsStore.setState({ theme: 'dark', accent: 'volt' })));

// The plain classic look, kept behind classic_gym_look_v1 (the gym look: gymLook.test).
beforeEach(() => kv.setItem('_devFlags', JSON.stringify({ classic_gym_look_v1: false })));

describe.each(['dark', 'light'] as const)('%s', (theme) => {
  const c = getThemeColors(theme);
  beforeEach(() => act(() => useSettingsStore.setState({ theme })));

  it('the danger button label reads on its fill', () => {
    render(
      <ConfirmScreen testID="x" title="T" backTestID="b" onCancel={() => {}} icon={null} heading="H" body={[]}
        acceptLabel="Sterge" acceptTestID="ok" acceptVariant="danger" onAccept={() => {}} cancelLabel="Nu" cancelTestID="no" />,
    );
    expect(contrast(colorOf(screen.getByText('Sterge')), c.brickDark)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['volt', 'aqua', 'ember', 'violet'] as Accent[])('the rest card title and ring read (%s)', (accent) => {
    act(() => useSettingsStore.setState({ accent }));
    render(<RestOverlay countdownSec={60} initialRestSec={90} onSkip={() => {}} />);
    expect(contrast(colorOf(screen.getByText(t('restOverlay.kicker'))), c.surface.rest)).toBeGreaterThanOrEqual(4.5);
    const { payload } = screen.getByTestId('rest-ring-progress').props.stroke as { payload: number };
    const ring = `#${(payload & 0xffffff).toString(16).padStart(6, '0')}`;
    expect(contrast(ring, c.surface.rest)).toBeGreaterThanOrEqual(3);
  });
});

it('no text is written in a bright accent (they do not read on Light)', () => {
  const { readdirSync, readFileSync } = jest.requireActual('node:fs') as typeof import('node:fs');
  const { join } = jest.requireActual('node:path') as typeof import('node:path');
  const root = join(__dirname, '..', '..');
  const walk = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === '__tests__' ? [] : walk(`${dir}/${e.name}`)) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : [],
    );
  const bad = [...walk('app'), ...walk('components')].filter((f) =>
    /<Text[^>]*style=\{\{[^}]*\bcolor: [^,}]*accent\./.test(readFileSync(join(root, f), 'utf8')),
  );
  expect(bad).toEqual([]);
});
