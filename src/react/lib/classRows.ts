// History rows for logged classes (founder 2026-12-22), shared by web and native. A class
// sits in the list on its own day, next to the gym sessions.

import { classDayTs, type AerobicSession } from '../stores/aerobicStore';
import { t } from '../../i18n/index.js';

export interface ClassRow {
  title: string;
  meta: string;
  ts: number;
  aerobic: AerobicSession;
}

export function classRows(sessions: ReadonlyArray<AerobicSession>): ClassRow[] {
  return sessions.map((c) => ({
    title: t(`antrenor.aerobic.types.${c.type}`),
    meta: '',
    ts: classDayTs(c),
    aerobic: c,
  }));
}
