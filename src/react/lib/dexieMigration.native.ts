// ══ DEXIE MIGRATION — NATIVE SIBLING (RN port, op-sqlite archive) ═══════════
// Metro (iOS/Android) resolves THIS file over `dexieMigration.ts` for the native
// platform; Vite/Vitest + Metro-web keep the real `dexieMigration.ts` (Dexie /
// IndexedDB) UNCHANGED. Callers import this extensionless (`../lib/dexieMigration`
// in workoutStore.logic.ts, `../../../lib/dexieMigration` dynamic import in
// SettingsExport) so each bundler picks its own variant.
//
// `dexieMigration.ts` is the web Tier-2 COLD archive — a per-UID IndexedDB holding
// the sessions the workout store drops past its 500 cap. Pulling `dexie` into the RN
// graph is what this port avoids, so on native the archive is a table in the user's
// own op-sqlite file (`sessions_archive`, created by db.native.js): the overflow is
// kept instead of dropped, the export includes it, and the per-user wipe paths
// (logout / reset / account switch / delete) remove it with the file. Every call is
// fail-silent like the web layer — the finish path never waits on or throws from it.
//
// `dexie` is NOT imported here (not even transitively). The pure §35-H1
// aggregation now lives in the dependency-free `./sessionAggregate` module (LO-03)
// imported + re-exported by BOTH this native sibling and `dexieMigration.ts`, so
// the two no longer keep hand-synced copies that could silently drift. Importing
// the shared module does NOT pull Dexie (it has zero runtime deps), so the native
// graph stays Dexie-free.

import type { LastSessionSummary } from '../stores/workoutStore';
import { tier1Add, tier1All, tier1Delete } from '../../storage/db';
export { aggregateSessionsByWeek } from './sessionAggregate';
export type { WeeklySessionAggregate } from './sessionAggregate';

type ArchivedSession = LastSessionSummary & { archivedAt: number };
// The session rides whole under `session`: the row key never touches its fields.
type ArchiveRow = { id: string; session: LastSessionSummary; archivedAt: number };

const TABLE = 'sessions_archive';

function fromRow(r: ArchiveRow): ArchivedSession {
  return { ...r.session, archivedAt: r.archivedAt };
}

/** Keep a session the in-store cap drops (one row per session, keyed by its ts). */
export async function archiveSession(session: LastSessionSummary): Promise<void> {
  try {
    const archivedAt = Date.now();
    const id = typeof session?.ts === 'number' ? String(session.ts) : `a${archivedAt}`;
    const row: ArchiveRow = { id, session, archivedAt };
    await tier1Add(TABLE, row);
  } catch {
    /* fail silent — additive layer, never block the workout path */
  }
}

/** The current user's archived sessions, newest first (web: orderBy('ts').reverse()). */
export async function getArchivedSessions(): Promise<ArchivedSession[]> {
  try {
    const rows = (await tier1All(TABLE)) as ArchiveRow[];
    return rows
      .filter((r) => r && typeof r.session === 'object' && r.session !== null)
      .map(fromRow)
      .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
  } catch {
    return [];
  }
}

/** How many sessions the cap moved here (the lifetime count adds this). */
export async function getArchivedSessionCount(): Promise<number> {
  try {
    return (await tier1All(TABLE)).length;
  } catch {
    return 0;
  }
}

/** Clear the current user's archive. */
export async function clearArchive(): Promise<void> {
  try {
    const rows = (await tier1All(TABLE)) as Array<Partial<ArchiveRow>>;
    await tier1Delete(TABLE, rows.map((r) => r.id).filter((id): id is string => typeof id === 'string'));
  } catch {
    /* fail silent */
  }
}

/** The archive lives in the user's file, which the wipe paths delete: nothing extra. */
export async function deleteArchiveDb(_owner?: string): Promise<void> {
  /* native: removed with the per-user SQLite file (db.native.js wipeNamespace) */
}

// §35-H1 aggregation re-exported from ./sessionAggregate above (LO-03 SSOT).
