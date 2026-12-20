// Sessions past the workout store's 500 cap: the web keeps them in a per-UID IndexedDB;
// the APK used to drop them. They now go to the user's own SQLite file, newest first
// on read (export + lifetime count), and leave with that file on sign-out/reset.

import {
  archiveSession,
  getArchivedSessions,
  getArchivedSessionCount,
  clearArchive,
} from '../../../src/react/lib/dexieMigration';
import { archiveOverflowSessions } from '../../../src/react/stores/workoutStore.logic';
import type { LastSessionSummary } from '../../../src/react/stores/workoutStore';

const session = (ts: number, title: string): LastSessionSummary =>
  ({ ts, title, sets: 3, exercises: [] }) as unknown as LastSessionSummary;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(async () => {
  await clearArchive();
});

it('keeps archived sessions whole, newest first, with the archive time', async () => {
  await archiveSession(session(1000, 'Old'));
  await archiveSession(session(2000, 'Newer'));
  const got = await getArchivedSessions();
  expect(got.map((s) => s.title)).toEqual(['Newer', 'Old']);
  expect(got[0]).toMatchObject({ ts: 2000, sets: 3 });
  expect(typeof got[0]!.archivedAt).toBe('number');
  expect(await getArchivedSessionCount()).toBe(2);
});

it('the store cap moves the oldest overflow into the archive instead of dropping it', async () => {
  archiveOverflowSessions([session(1, 'A'), session(2, 'B'), session(3, 'C')], 1);
  await flush();
  expect((await getArchivedSessions()).map((s) => s.title)).toEqual(['B', 'A']);
});

it('the same session archived twice stays one row; clear empties it', async () => {
  await archiveSession(session(5, 'X'));
  await archiveSession(session(5, 'X'));
  expect(await getArchivedSessionCount()).toBe(1);
  await clearArchive();
  expect(await getArchivedSessions()).toEqual([]);
});
