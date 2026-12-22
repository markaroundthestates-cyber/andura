// The short name of a logged session for the Signature look: "Pull" instead of
// "Workout - Pull (back and biceps)". Only the generic prefix and the muscle list that
// sessionDisplayTitle adds are dropped; a title the user or the plan saved stays whole.
import { sessionDisplayTitle } from '../../src/react/lib/sessionTitle';

export function sessionShortTitle(session: Parameters<typeof sessionDisplayTitle>[0]): string {
  const saved = typeof session.title === 'string' ? session.title.trim() : '';
  const display = sessionDisplayTitle(session);
  return display !== saved && display.includes(' - ')
    ? display.slice(display.indexOf(' - ') + 3).replace(/\s*\([^()]+\)$/, '')
    : display;
}
