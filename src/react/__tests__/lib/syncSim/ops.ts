// Random user actions for the sync simulator + the oracle of what must survive.
import { Sim, type Device } from './sim';

const LIFTS = ['Lat Pulldown', 'Pec Deck / Cable Fly', 'Leg Press', 'Flat DB Press'];
export interface Oracle {
  sessions: Map<number, { deleted: boolean; sets: number[]; kg: number; editedAt: number }>;
  aerobic: Map<number, boolean>;
  settings: Record<string, { v: unknown; at: number }>;
  days: Record<string, { v: unknown; at: number }>;
}
export const newOracle = (): Oracle => ({ sessions: new Map(), aerobic: new Map(), settings: {}, days: {} });

const iso = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const put = (m: Record<string, { v: unknown; at: number }>, k: string, v: unknown, at: number) => {
  if (!m[k] || at >= m[k]!.at) m[k] = { v, at };
};

export type Op = 'log' | 'edit' | 'delete' | 'theme' | 'weekStart' | 'phase' | 'target' | 'kcal' | 'protein'
  | 'weight' | 'aeroAdd' | 'aeroDel' | 'aeroDuration' | 'readiness' | 'exclude' | 'toggleDay' | 'profile' | 'avatar';
export const ALL_OPS: Op[] = ['log', 'edit', 'delete', 'theme', 'weekStart', 'phase', 'target', 'kcal', 'protein',
  'weight', 'aeroAdd', 'aeroDel', 'aeroDuration', 'readiness', 'exclude', 'toggleDay', 'profile', 'avatar'];

export async function doOp(sim: Sim, d: Device, op: Op, o: Oracle): Promise<void> {
  const r = () => sim.rand();
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  await sim.on(d, (m) => {
    const now = Date.now();
    const today = iso(now);
    switch (op) {
      case 'log': {
        const kg = 20 + Math.floor(r() * 40);
        const sets = [now - 3000, now - 2000, now - 1000];
        m.w.getState().startSession?.();
        m.w.getState().finishSession({
          title: 'Sim', meta: '', sets: 3, volumeKg: kg * 24, durationMin: 40, ts: now, rating: 'normala',
          exercises: [{ exerciseId: 'x1', exerciseName: 'X', engineName: pick(LIFTS), totalVolume: kg * 24, peakOneRM: kg,
            sets: sets.map((timestamp) => ({ kg, reps: 8, rating: 'potrivit', timestamp })) }],
        });
        m.pr.refreshPRRecordsFromLogs();
        o.sessions.set(now, { deleted: false, sets, kg, editedAt: 0 });
        break;
      }
      case 'edit': {
        const own = m.w.getState().sessionsHistory as Array<{ ts: number }>;
        if (own.length === 0) return;
        const s = pick(own);
        const kg = 70 + Math.floor(r() * 400) / 4;
        m.w.getState().editHistorySet(s.ts, 'x1', 0, { kg, reps: 6 });
        const e = o.sessions.get(s.ts);
        if (e && now >= e.editedAt) { e.kg = kg; e.editedAt = now; }
        break;
      }
      case 'delete': {
        const own = m.w.getState().sessionsHistory as Array<{ ts: number }>;
        if (own.length === 0) return;
        const s = pick(own);
        m.w.getState().deleteSession(s.ts);
        const e = o.sessions.get(s.ts);
        if (e) e.deleted = true;
        break;
      }
      case 'theme': { const v = m.set.getState().theme === 'dark' ? 'light' : 'dark'; m.set.getState().setTheme(v); put(o.settings, 'theme', v, now); break; }
      case 'avatar': { const v = pick(['a1', 'a2', null]); m.set.getState().setAvatar(v); put(o.settings, 'avatar', v, now); break; }
      case 'weekStart': { const v = m.set.getState().weekStart === 'L' ? 'D' : 'L'; m.set.getState().setWeekStart(v); put(o.settings, 'weekStart', v, now); break; }
      case 'phase': { const v = pick(['CUT', 'BULK', 'MAINTENANCE', null]); m.db.set('phase-override', v); put(o.settings, 'phase', v, now); break; }
      case 'target': { const weightKg = r() < 0.25 ? null : 70 + Math.floor(r() * 30); m.p.getState().setTargetObiectiv({ weightKg }); put(o.settings, 'target', weightKg, now); break; }
      case 'kcal': { const v = 1500 + Math.floor(r() * 2000); m.n.getState().setDailyKcal(today, v); put(o.days, `kcal ${today}`, v, now); break; }
      case 'protein': { const v = 80 + Math.floor(r() * 120); m.n.getState().setDailyProtein(today, v); put(o.days, `protein ${today}`, v, now); break; }
      case 'weight': { const v = 80 + Math.floor(r() * 100) / 10; m.p.getState().addWeightEntry({ kg: v, date: today }); put(o.days, `weight ${today}`, v, now); break; }
      case 'aeroAdd': { m.a.getState().logClass({ date: today, type: 'zumba', minutes: 30 + Math.floor(r() * 30), weightKg: 70 }); const l = m.a.getState().sessions.at(-1); if (l?.ts === now) { o.aerobic.set(now, false); put(o.settings, 'aeroDuration', l.minutes, now); } break; }
      case 'aeroDel': { const s = m.a.getState().sessions; if (s.length === 0) return; const x = pick(s as Array<{ ts: number }>); m.a.getState().removeSession(x.ts); o.aerobic.set(x.ts, true); break; }
      case 'aeroDuration': { const v = 20 + Math.floor(r() * 60); m.a.getState().setLastDuration(v); put(o.settings, 'aeroDuration', v, now); break; }
      case 'readiness': { const v = pick(['rested', 'normal', 'tired']); m.a.getState().setSubjectiveReadiness(today, v); put(o.days, `readiness ${today}`, v, now); break; }
      case 'exclude': {
        const cur = (m.db.get('wv2-equipment-missing-exercises') as string[] | null) ?? [];
        const x = pick(LIFTS);
        const v = cur.includes(x) ? cur.filter((y) => y !== x) : [...cur, x];
        m.db.set('wv2-equipment-missing-exercises', v); put(o.settings, 'excluded', [...v].sort(), now); break;
      }
      case 'toggleDay': { m.s.getState().setEditMode(true); m.s.getState().toggleDay(Math.floor(r() * 7)); m.s.getState().setEditMode(false); put(o.settings, 'days', [...m.s.getState().days], now); break; }
      case 'profile': { const v = 20 + Math.floor(r() * 50); if (m.o.getState().data.age === v) break; /* no edit */ m.o.getState().setField('age', v); put(o.settings, 'age', v, now); break; }
    }
  });
}

/** Finish the onboarding, as every real account has. */
export async function onboard(sim: Sim, d: Device): Promise<void> {
  await sim.on(d, (m) => {
    const o = m.o.getState();
    for (const [k, v] of Object.entries({ age: 35, sex: 'm', goal: 'auto', frequency: '4', experience: 'intermediar', weight: 85, height: 180 })) o.setField(k, v);
    o.finalize();
  });
}

/** What the user sees on a device, in a comparable shape. */
export async function view(sim: Sim, d: Device): Promise<Record<string, unknown>> {
  return sim.on(d, (m) => {
    const w = m.w.getState(); const a = m.a.getState(); const p = m.p.getState(); const n = m.n.getState();
    const logs = (m.db.get('logs') ?? []) as Array<{ ts: number; kg: number; ex: string }>;
    const out: Record<string, unknown> = {
      sessions: w.sessionsHistory.map((s: { ts: number; exercises: Array<{ sets: Array<{ kg: number }> }> }) => `${s.ts}:${s.exercises[0]!.sets[0]!.kg}`).sort(),
      logs: logs.map((l) => `${l.ts}:${l.kg}`).sort(),
      pr: ((m.db.get('pr-records') ?? []) as Array<{ ex: string; kg: number; ts: number }>).map((x) => `${x.ex}:${x.kg}:${x.ts}`).sort(),
      lastSession: w.lastSession?.ts ?? null,
      aerobic: a.sessions.map((s: { ts: number }) => s.ts).sort(),
      theme: m.set.getState().theme, avatar: m.set.getState().avatarId, weekStart: m.set.getState().weekStart,
      phase: m.db.get('phase-override'), target: p.targetObiectiv.weightKg,
      aeroDuration: a.lastDuration, excluded: [...((m.db.get('wv2-equipment-missing-exercises') ?? []) as string[])].sort(),
      days: [...m.s.getState().days], age: m.o.getState().data.age,
    };
    for (const e of n.dailyLog) { if (e.kcal != null) out[`kcal ${e.dateISO}`] = e.kcal; if (e.protein != null) out[`protein ${e.dateISO}`] = e.protein; }
    for (const e of p.weightLog) out[`weight ${e.date}`] = e.kg;
    for (const [k, v] of Object.entries(a.subjectiveByDate)) out[`readiness ${k}`] = v;
    return out;
  });
}

/** Names of the broken invariants, with a short detail each. */
export async function check(sim: Sim, o: Oracle): Promise<string[]> {
  const bad: string[] = [];
  const views = [];
  for (const d of sim.devices) views.push(await view(sim, d));
  const keys = new Set(views.flatMap((v) => Object.keys(v)));
  const live = [...o.sessions].filter(([, s]) => !s.deleted);
  const want: Record<string, unknown> = {
    sessions: live.map(([ts, s]) => `${ts}:${s.kg}`).sort(),
    logs: live.flatMap(([, s]) => s.sets.map((t, i) => `${t}:${i === 0 ? s.kg : '*'}`)).sort(),
    aerobic: [...o.aerobic].filter(([, del]) => !del).map(([ts]) => ts).sort(),
  };
  for (const [k, e] of Object.entries({ ...o.settings, ...o.days })) want[k] = e.v;
  for (const k of keys) {
    const vs = views.map((v) => JSON.stringify(v[k]));
    if (new Set(vs).size > 1) bad.push(`diverged ${k}: ${vs.join(' | ').slice(0, 300)}`);
    if (!(k in want)) continue;
    views.forEach((v, i) => {
      const got = v[k];
      const ok = k === 'logs'
        ? (got as string[]).length === (want.logs as string[]).length && (want.logs as string[]).every((w) => (got as string[]).some((g) => (w.endsWith('*') ? g.startsWith(w.slice(0, -1)) : g === w)))
        : JSON.stringify(got) === JSON.stringify(want[k]) || (got == null && want[k] == null);
      if (!ok) bad.push(`wrong ${k} on ${sim.devices[i]!.id}: got ${JSON.stringify(got)?.slice(0, 160)} want ${JSON.stringify(want[k]).slice(0, 160)}`);
    });
  }
  return bad;
}
