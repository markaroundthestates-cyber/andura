// ══ SEND TO FRIENDS — the one shared button list (PostSummary + Istoric detail) ══
// Web parity with src/react/components/SendToFriendsButtons.tsx: one button per
// friend, a tap sends once and reads "Trimis", a friend already sent to starts
// disabled, nothing renders without friends / with partner sync off / for a
// session that came from a friend. Both call sites import this single component.

import { render, screen, fireEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

const mockPartner = {
  enabled: true,
  friends: [
    { uid: 'f1', name: 'Sade' },
    { uid: 'f2', name: '' },
  ] as { uid: string; name: string }[],
  sentTo: new Set<string>(),
};

jest.mock('../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../src/react/lib/partner'),
  partnerEnabled: () => mockPartner.enabled,
  cachedFriends: () => mockPartner.friends,
  wasSentToFriend: (_ts: number, uid: string) => mockPartner.sentTo.has(uid),
  sendSessionToFriend: jest.fn(() => Promise.resolve(true)),
}));

import { SendToFriendsButtons } from '../SendToFriendsButtons';
import { sendSessionToFriend } from '../../../src/react/lib/partner';
import { t } from '../../../src/i18n/index.js';

const SESSION = { title: 'Workout', meta: '', ts: 1_766_000_000_000, sets: 4, durationMin: 32, volumeKg: 2400, exercises: [] };

beforeEach(() => {
  (sendSessionToFriend as jest.Mock).mockClear();
  mockPartner.enabled = true;
  mockPartner.friends = [
    { uid: 'f1', name: 'Sade' },
    { uid: 'f2', name: '' },
  ];
  mockPartner.sentTo = new Set();
});

it('renders one button per friend, the unnamed one with the fallback name', () => {
  render(<SendToFriendsButtons session={SESSION as never} />);
  expect(screen.getByTestId('send-to-friend-f1')).toBeTruthy();
  expect(screen.getByTestId('send-to-friend-f2')).toBeTruthy();
  expect(screen.getByText(t('partner.send.cta', { name: 'Sade' }))).toBeTruthy();
  expect(screen.getByText(t('partner.send.cta', { name: t('partner.fallbackName') }))).toBeTruthy();
});

it('sends on tap only, once, then reads sent and disables the button', () => {
  render(<SendToFriendsButtons session={SESSION as never} />);
  expect(sendSessionToFriend).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('send-to-friend-f1'));
  expect(sendSessionToFriend).toHaveBeenCalledTimes(1);
  expect(sendSessionToFriend).toHaveBeenCalledWith(SESSION, 'f1');
  expect(screen.getByText(t('partner.send.sent', { name: 'Sade' }))).toBeTruthy();
  fireEvent.press(screen.getByTestId('send-to-friend-f1'));
  expect(sendSessionToFriend).toHaveBeenCalledTimes(1);
});

it('a friend the session already went to starts as sent', () => {
  mockPartner.sentTo = new Set(['f1']);
  render(<SendToFriendsButtons session={SESSION as never} />);
  expect(screen.getByText(t('partner.send.sent', { name: 'Sade' }))).toBeTruthy();
  expect(screen.getByTestId('send-to-friend-f1').props.accessibilityState).toMatchObject({ disabled: true });
});

it('renders nothing without friends, with partner sync off, or for a session from a friend', () => {
  mockPartner.friends = [];
  const a = render(<SendToFriendsButtons session={SESSION as never} />);
  expect(screen.queryByTestId('send-to-friends')).toBeNull();
  a.unmount();

  mockPartner.friends = [{ uid: 'f1', name: 'Sade' }];
  mockPartner.enabled = false;
  const b = render(<SendToFriendsButtons session={SESSION as never} />);
  expect(screen.queryByTestId('send-to-friends')).toBeNull();
  b.unmount();

  mockPartner.enabled = true;
  render(<SendToFriendsButtons session={{ ...SESSION, fromPartner: 'f9' } as never} />);
  expect(screen.queryByTestId('send-to-friends')).toBeNull();
});

it('a friend who was in the live session is not offered it, the others are', () => {
  const a = render(<SendToFriendsButtons session={{ ...SESSION, liveWith: ['f1'] } as never} />);
  expect(screen.queryByTestId('send-to-friend-f1')).toBeNull();
  expect(screen.getByTestId('send-to-friend-f2')).toBeTruthy();
  a.unmount();
  render(<SendToFriendsButtons session={{ ...SESSION, liveWith: ['f1', 'f2'] } as never} />);
  expect(screen.queryByTestId('send-to-friends')).toBeNull();
});

it('takes the call-site spacing through style', () => {
  render(<SendToFriendsButtons session={SESSION as never} style={{ marginTop: 32 }} />);
  expect(StyleSheet.flatten(screen.getByTestId('send-to-friends').props.style)).toMatchObject({ gap: 8, marginTop: 32 });
});
