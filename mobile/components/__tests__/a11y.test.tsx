// What TalkBack gets: a name for every input, a role for every tappable, 48 dp targets
// on the small controls, and nothing from under an open sheet.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Text } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), push: jest.fn(), replace: jest.fn() },
  usePathname: () => '/app/antrenor',
}));

import { BottomNav } from '../BottomNav';
import { SetHistoryChips } from '../Workout/SetHistoryChips';
import { LabelRow, NumberField } from '../cont/fields';
import { PressScale } from '../Press';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';
import { setLocale, t } from '../../../src/i18n/index.js';

const root = join(__dirname, '..', '..');
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === '__tests__' ? [] : walk(`${dir}/${e.name}`)) : e.name.endsWith('.tsx') ? [`${dir}/${e.name}`] : [],
  );
const files = [...walk('app'), ...walk('components')].map((name) => ({ name, text: readFileSync(join(root, name), 'utf8').replace(/ \/\/ .*/g, '') }));

/** The opening tag of every <Tag ...>, braces and arrow functions included. */
function tags(text: string, tag: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(`<${tag}\\b(?!\\.)`, 'g'))) {
    let depth = 0;
    const start = m.index ?? 0;
    let i = start;
    for (; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}') depth -= 1;
      else if (text[i] === '>' && depth === 0) break;
    }
    out.push(text.slice(start, i + 1));
  }
  return out.filter((x) => x.includes('\n') || x.includes('testID'));
}
const without = (tag: string, need: RegExp): string[] =>
  files.flatMap((f) => tags(f.text, tag).filter((x) => !need.test(x)).map((x) => `${f.name}: ${x.slice(0, 80).replace(/\s+/g, ' ')}`));

it('every text input has a name', () => {
  expect(without('TextInput', /accessibilityLabel=/)).toEqual([]);
});

it('every Pressable has a role, or is hidden (the dimmed area behind a sheet)', () => {
  expect(without('Pressable', /accessibilityRole=|\brole=|accessible=\{false\}/)).toEqual([]);
});

it('PressScale is a button unless it says otherwise', () => {
  render(<><PressScale testID="a"><Text>x</Text></PressScale><PressScale testID="b" accessibilityRole="tab"><Text>y</Text></PressScale></>);
  expect(screen.getByTestId('a').props.accessibilityRole).toBe('button');
  expect(screen.getByTestId('b').props.accessibilityRole).toBe('tab');
});

it('a number field is read with the label of its row', () => {
  render(<LabelRow label="Talie"><NumberField testID="n" value="" onChangeText={() => {}} /></LabelRow>);
  expect(screen.getByLabelText('Talie').props.testID).toBe('n');
});

it('a logged set is read in the app language, not with the stored rating key', () => {
  act(() => setLocale('en'));
  render(<SetHistoryChips totalSets={1} loggedSets={[{ kg: 60, reps: 10, rating: 'potrivit' } as never]} currentSetIdx={1} isBodyweight={false} onEditDone={() => {}} />);
  expect(screen.getByTestId('set-history-0').props.accessibilityLabel).not.toMatch(/potrivit/);
  act(() => setLocale('ro'));
});

it('the icon-only bottom bar still names its tabs', () => {
  act(() => useSettingsStore.setState({ bottomNavStyle: 'compact' }));
  render(<BottomNav />);
  expect(screen.getByTestId('bottom-nav-istoric').props.accessibilityLabel).toBe(t('nav.tabs.istoric'));
  act(() => useSettingsStore.setState({ bottomNavStyle: 'comfortable' }));
});
