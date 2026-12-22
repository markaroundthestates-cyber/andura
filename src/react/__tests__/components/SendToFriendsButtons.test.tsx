// "Trimite si lui <nume>" — not offered to a friend who was in the live session: he saved
// his own, accepting this one would leave him with the workout twice.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../lib/partner', async () => ({
  ...(await vi.importActual<typeof import('../../lib/partner')>('../../lib/partner')),
  partnerEnabled: () => true,
  cachedFriends: () => [{ uid: 'f1', name: 'Dan', since: 1 }, { uid: 'f2', name: 'Ana', since: 2 }],
}));

import { SendToFriendsButtons } from '../../components/SendToFriendsButtons';
import type { LastSessionSummary } from '../../stores/workoutStore';

const SESSION: LastSessionSummary = { title: 'Workout', meta: '', ts: 1_766_000_000_000, exercises: [] };

describe('SendToFriendsButtons', () => {
  it('an ordinary session is offered to every friend', () => {
    render(<SendToFriendsButtons session={SESSION} />);
    expect(screen.getByTestId('send-to-friend-f1')).toBeInTheDocument();
    expect(screen.getByTestId('send-to-friend-f2')).toBeInTheDocument();
  });

  it('a live session is offered only to friends who were not in it', () => {
    render(<SendToFriendsButtons session={{ ...SESSION, liveWith: ['f1'] }} />);
    expect(screen.queryByTestId('send-to-friend-f1')).not.toBeInTheDocument();
    expect(screen.getByTestId('send-to-friend-f2')).toBeInTheDocument();
  });

  it('everyone was in it: nothing is shown', () => {
    render(<SendToFriendsButtons session={{ ...SESSION, liveWith: ['f1', 'f2'] }} />);
    expect(screen.queryByTestId('send-to-friends')).not.toBeInTheDocument();
  });
});
