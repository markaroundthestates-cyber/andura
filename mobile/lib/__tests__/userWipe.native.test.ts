// The per-user SQLite file also holds the sessions past the 500 cap and the behavior
// log: "start over" and "delete account" must empty those tables too.
import * as db from '../../../src/storage/db.native.js';
import { putEvent, allEvents } from '../../../src/storage/behaviorStore.native.js';
import { archiveSession, getArchivedSessions } from '../../../src/react/lib/dexieMigration.native';

async function seed(): Promise<void> {
  await archiveSession({ title: 'Push', meta: '', ts: 1000 });
  await putEvent({ id: 'e1', t: 1000 });
  expect(await getArchivedSessions()).toHaveLength(1);
  expect(await allEvents()).toHaveLength(1);
}

it('a reset leaves no archived session and no behavior row', async () => {
  await seed();
  await db.wipeNamespace(db.getNamespace());
  expect(await getArchivedSessions()).toEqual([]);
  expect(await allEvents()).toEqual([]);
});
