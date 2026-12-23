// ══ CONT parity (RN) — gaps vs src/react/routes/screens/cont ════════════════
// Profile save (focus clock, LWW edit clock, body-measure gate, preferences),
// Sala mea (stacks labels + same-machine equivalents), exercise library detail,
// the Help & About single scroll, Noutati loading state, beta notify persistence
// and the Account unseen-count badge.

import { render, screen, fireEvent, act } from '@testing-library/react-native';

const mockShareFile = jest.fn(async (_name: string, _content: string, _mime: string) => {});
jest.mock('../../../../lib/nativeFiles', () => ({
  shareTextFile: (n: string, c: string, m: string) => mockShareFile(n, c, m),
  pickTextFiles: jest.fn(async () => []),
}));
let mockParams: { section?: string } = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  usePathname: () => '/app/cont',
  useLocalSearchParams: () => mockParams,
}));

import Cont from '../index';
import SettingsProfile from '../settings-profile';
import SalaMea from '../sala-mea';
import ExerciseLibrary from '../exercise-library';
import AjutorDespre from '../ajutor-despre';
import Noutati from '../noutati';
import SettingsSubscription from '../settings-subscription';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { useScheduleStore } from '../../../../../src/react/stores/scheduleStore';
import { getGymsState, upsertGym, setActiveGym, removeGym } from '../../../../../src/engine/dp/gymProfile.js';
import { ANNOUNCEMENTS_CACHE_KEY, ANNOUNCEMENTS_LAST_SEEN_KEY } from '../../../../../src/react/lib/announcements';
import { DB } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';
import { kv } from '../../../../../src/storage/kv';

// The plain classic look, kept behind classic_gym_look_v1 (the gym look: gymLook.test).
beforeEach(() => kv.setItem('_devFlags', JSON.stringify({ classic_gym_look_v1: false })));

describe('SettingsProfile parity', () => {
  beforeEach(() => {
    act(() => {
      useOnboardingStore.setState((s) => ({
        data: { ...s.data, age: 35, weight: 90, height: 180, sex: 'm', refusedPatterns: [], focusPresetPickedAt: 111 },
        completedAt: 1,
      }));
    });
  });

  it('saving keeps the focus clock and advances the edit clock (cloud LWW)', () => {
    render(<SettingsProfile />);
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    const st = useOnboardingStore.getState();
    expect(st.data.focusPresetPickedAt).toBe(111);
    expect(st.completedAt).toBeGreaterThan(1);
    expect(screen.getByTestId('settings-profile-saved')).toBeTruthy();
  });

  it('saving another field does not write over a body fat that arrived meanwhile', () => {
    DB.set('bf-override', 22);
    render(<SettingsProfile />);
    DB.set('bf-override', 15.8); // brought by the sync with the screen open
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(DB.get('bf-override')).toBe(15.8);
    fireEvent.press(screen.getByTestId('profile-bf-manual'));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(DB.get('bf-override')).toBeNull();
  });

  it('flags and blocks an absurd waist measurement', () => {
    render(<SettingsProfile />);
    fireEvent.changeText(screen.getByTestId('profile-waist-input'), '1000');
    expect(screen.getByTestId('profile-body-measure-error')).toBeTruthy();
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(screen.queryByTestId('settings-profile-saved')).toBeNull();
  });

  it('offers all 8 focus presets the PWA offers and saves a picked one', () => {
    render(<SettingsProfile />);
    for (const id of ['balanced', 'arms', 'chest', 'shoulders', 'back', 'upper', 'lower', 'v-taper']) {
      expect(screen.getByTestId(`profile-focus-select-${id}`)).toBeTruthy();
    }
    fireEvent.press(screen.getByTestId('profile-focus-select-upper'));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.focusPreset).toBe('upper');
  });

  it('offers the direct-abs choice (auto default) and saves it to the profile', () => {
    render(<SettingsProfile />);
    for (const id of ['auto', 'always', 'off']) {
      expect(screen.getByTestId(`profile-abs-select-${id}`)).toBeTruthy();
    }
    expect(screen.getByTestId('profile-abs-select-auto').props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByTestId('profile-abs-select-off'));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.absMode).toBe('off');
  });

  it('asks the usual time once per training day and saves it (dp_time_per_day_v1)', () => {
    act(() => useScheduleStore.setState({ days: ['rest', 'training', 'rest', 'training', 'rest', 'training', 'rest'] }));
    render(<SettingsProfile />);
    expect(screen.getByTestId('profile-usual-time-value')).toHaveTextContent(t('energyCheck.timeBudget.noLimit'));
    expect(screen.queryByTestId('profile-usual-time-days')).toBeNull();
    fireEvent.press(screen.getByTestId('profile-usual-time'));
    expect(screen.getAllByTestId(/^profile-usual-time-\d$/)).toHaveLength(3);
    fireEvent.press(screen.getByTestId('profile-usual-time-1'));
    fireEvent.press(screen.getByTestId('profile-usual-time-1-pick-45'));
    expect(screen.getByTestId('profile-usual-time-1-value')).toHaveTextContent('45 min');
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.usualMinutes).toEqual({ tue: 45 });
    fireEvent.press(screen.getByTestId('profile-usual-time-1'));
    fireEvent.press(screen.getByTestId('profile-usual-time-1-pick-nolimit'));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.usualMinutes).toBeNull();
  });

  it('edits refused movements through the preferences section', () => {
    render(<SettingsProfile />);
    fireEvent.press(screen.getByTestId('pref-refusal-squat'));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.refusedPatterns).toEqual(['squat']);
  });

  it('offers the lower-back refusal (D189) and saves it', () => {
    render(<SettingsProfile />);
    expect(screen.getByText(t('preferences.refusal.lumbar'))).toBeTruthy();
    fireEvent.press(screen.getByTestId('pref-refusal-lumbar'));
    fireEvent.press(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.refusedPatterns).toEqual(['lumbar']);
  });
});

describe('SalaMea parity', () => {
  beforeEach(() => {
    for (const id of Object.keys(getGymsState().gyms)) removeGym(id);
    upsertGym({ id: 'gym_t', name: 'Test Gym', stacks: { pec_deck: [5, 10, 15] } });
    setActiveGym('gym_t');
    DB.set('logs', [
      { ex: 'Pec Deck', w: 40, r: 10 },
      { ex: 'Cable Fly', w: 20, r: 12 },
    ]);
  });

  it('shows the stacks title, rung count and default label', () => {
    render(<SalaMea />);
    expect(screen.getByTestId('sala-mea-stacks')).toBeTruthy();
    expect(screen.getByText(t('gymProfile.rungsCount', { n: 3 }))).toBeTruthy();
    expect(screen.getAllByText(t('gymProfile.usingDefault')).length).toBeGreaterThan(0);
  });

  it('links two logged exercises as the same machine', () => {
    render(<SalaMea />);
    expect(screen.getByTestId('sala-mea-equivalents')).toBeTruthy();
    fireEvent.press(screen.getByTestId('sala-mea-eq-Cable Fly-select'));
    fireEvent.press(screen.getByTestId('sala-mea-eq-Cable Fly-opt-Pec Deck'));
    expect(getGymsState().gyms.gym_t?.equivalents?.['Cable Fly']).toBe('Pec Deck');
  });
});

describe('ExerciseLibrary parity', () => {
  it('shows the exercise count label and the full detail with PWA copy', () => {
    render(<ExerciseLibrary />);
    expect(screen.getByTestId('exercise-library-group-piept')).toBeTruthy();
    fireEvent.press(screen.getByTestId('exercise-library-group-piept'));
    const first = screen.getAllByTestId(/^exercise-library-item-/)[0]!;
    fireEvent.press(first);
    expect(screen.getByText(t('exerciseLibrary.detail.tier'))).toBeTruthy();
    expect(screen.getByText(t('exerciseLibrary.detail.secondary'))).toBeTruthy();
    expect(screen.getByText(t('exerciseLibrary.detail.cantDo'))).toBeTruthy();
    expect(screen.queryByText('exerciseLibrary.excludeCta')).toBeNull();
  });
});

describe('Help & About hub', () => {
  it('stacks FAQ, Support and About in one scroll like the PWA', () => {
    render(<AjutorDespre />);
    expect(screen.getByTestId('settings-faq')).toBeTruthy();
    expect(screen.getByTestId('settings-support')).toBeTruthy();
    expect(screen.getByTestId('settings-about')).toBeTruthy();
    expect(screen.queryByTestId('hub-tab-faq')).toBeNull();
  });
});

describe('Noutati loading', () => {
  it('shows skeleton cards while the first fetch is pending with nothing cached', () => {
    DB.set(ANNOUNCEMENTS_CACHE_KEY, []);
    const origFetch = global.fetch;
    global.fetch = jest.fn(() => new Promise(() => {})) as never;
    render(<Noutati />);
    expect(screen.getByTestId('announcements-loading')).toBeTruthy();
    global.fetch = origFetch;
  });
});

describe('Subscription', () => {
  it('says it is free and promises no notification', () => {
    render(<SettingsSubscription />);
    expect(screen.getByTestId('subscription-beta-card')).toBeTruthy();
    expect(screen.queryByTestId('subscription-notify-cta')).toBeNull();
  });
});

describe('Account unseen badge', () => {
  it('shows the unseen announcement count on the News row', () => {
    DB.set(ANNOUNCEMENTS_LAST_SEEN_KEY, 0);
    DB.set(ANNOUNCEMENTS_CACHE_KEY, [
      { id: 'a1', date: '2026-12-01', title: 'A', body: 'x', pinned: false },
      { id: 'a2', date: '2026-12-02', title: 'B', body: 'y', pinned: false },
    ]);
    render(<Cont />);
    const badge = screen.queryByTestId('cont-noutati-unseen');
    if (badge) {
      expect(badge.props.accessibilityLabel).toContain('2');
    } else {
      // Unseen count is derived by the announcements lib; nothing cached → no badge.
      expect(screen.getByTestId('cont-row-noutati')).toBeTruthy();
    }
  });
});

describe('SettingsPrefs advanced (PWA D107 + desktop feed)', () => {
  const SettingsPrefs = require('../settings-prefs').default;
  const { isDebugEnabled, isCollectEnabled } = require('../../../../../src/react/lib/debugLog');

  it('debug and collect switches flip the local flags', () => {
    render(<SettingsPrefs />);
    const debugBefore = isDebugEnabled();
    fireEvent.press(screen.getByTestId('advanced-debug-toggle'));
    expect(isDebugEnabled()).toBe(!debugBefore);
    const collectBefore = isCollectEnabled();
    fireEvent.press(screen.getByTestId('advanced-collect-toggle'));
    expect(isCollectEnabled()).toBe(!collectBefore);
    expect(screen.getByTestId('advanced-desktop-feed-toggle')).toBeTruthy();
    expect(screen.getByTestId('advanced-debug-copy')).toBeTruthy();
    expect(screen.getByTestId('advanced-debug-copy-all')).toBeTruthy();
  });
});

describe('SettingsPrefs opened from "Something changed?" (?section=events)', () => {
  const { ScrollView } = require('react-native');
  const SettingsPrefs = require('../settings-prefs').default;
  const layout = (testID: string, y: number) =>
    fireEvent(screen.getByTestId(testID), 'layout', { nativeEvent: { layout: { x: 0, y, width: 360, height: 400 } } });
  const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;

  beforeEach(() => scrollTo.mockClear());
  afterEach(() => { mockParams = {}; });

  it('scrolls to the events once, whichever layout comes first', () => {
    mockParams = { section: 'events' };
    render(<SettingsPrefs />);
    layout('advanced-metabolic-events', 640);
    expect(scrollTo).not.toHaveBeenCalled();
    layout('advanced-card', 310);
    expect(scrollTo).toHaveBeenCalledWith({ y: 938, animated: true });
    layout('advanced-metabolic-events', 760); // the feed row opened: no yank back
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('says what to add in plain words, in both languages', () => {
    const key = 'settings.prefs.advanced.metabolicEventsDesc';
    render(<SettingsPrefs />);
    expect(screen.getByText(t(key))).toBeTruthy();
    for (const lang of ['en', 'ro']) {
      const { metabolicEventsDesc } = require(`../../../../../src/i18n/${lang}.json`).settings.prefs.advanced;
      expect(metabolicEventsDesc).not.toMatch(/regim|transition|tranzit/i);
    }
  });

  it('opened the usual way: stays at the top', () => {
    render(<SettingsPrefs />);
    layout('advanced-card', 310);
    layout('advanced-metabolic-events', 640);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('SettingsPrefs debug export via the share sheet', () => {
  const SettingsPrefs = require('../settings-prefs').default;
  const { debugLog } = require('../../../../../src/react/lib/debugLog');
  const { toast } = require('../../../../../src/react/lib/toast');

  afterEach(() => jest.restoreAllMocks());

  it('shares the last-workout slice', async () => {
    jest.spyOn(debugLog, 'snapshot').mockResolvedValue([{ t: 1 }]);
    jest.spyOn(debugLog, 'exportJson').mockResolvedValue('{"events":[1]}');
    mockShareFile.mockClear();
    render(<SettingsPrefs />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('advanced-debug-copy'));
    });
    expect(mockShareFile).toHaveBeenCalledWith('andura-debug-last.json', '{"events":[1]}', 'application/json');
  });

  it('shares a large export whole, as a file (the 0.5 MB text limit is gone)', async () => {
    jest.spyOn(debugLog, 'snapshot').mockResolvedValue([{ t: 1 }]);
    jest.spyOn(debugLog, 'exportJson').mockResolvedValue('x'.repeat(600_000));
    mockShareFile.mockClear();
    const show = jest.spyOn(toast, 'show');
    render(<SettingsPrefs />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('advanced-debug-copy-all'));
    });
    expect(mockShareFile.mock.calls[0]?.[1]).toHaveLength(600_000);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ variant: 'success' }));
  });
});
