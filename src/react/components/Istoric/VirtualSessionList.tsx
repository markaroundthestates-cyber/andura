// ══ VIRTUAL SESSION LIST — Istoric perf windowing §35-M2 ════════════════
// Window-scroll virtualization pentru lista Sesiuni din Istoric. Lista poate
// creste nelimitat (1 sesiune / antrenament) → randarea tuturor randurilor
// degradeaza perf pe liste lungi. Randam doar randurile vizibile + overscan,
// cu spacer-e sus/jos care pastreaza inaltimea totala de scroll.
//
// Scroll model: Layout.tsx are pagina pe window scroll (main = flex-1, fara
// container overflow intern), deci urmarim window.scrollY relativ la offset-ul
// listei (getBoundingClientRect).
//
// Test-safe: sub VIRTUALIZE_THRESHOLD randam tot (jsdom NU are layout real →
// getBoundingClientRect = 0 → fara windowing ascuns). Comportament vizibil
// identic cu lista neschimbata: ordering, drill-down nav la originalIdx,
// testid-uri pe rand neschimbate.
//
// Pulse reskin (2026-05-29 GROUP E): cardurile devin carduri Pulse — titlu +
// trofeu PR (cand sesiunea are un PR set) + chip rating (Easy/Right/Hard derivat
// din exercises[*].sets[*].rating) + data eyebrow + rand meta cu min/seturi/kg.
// Rating + PR sunt DERIVATE din breakdown (deriveSessionRating + sets[].isPR) —
// NU fabricate; sesiunile legacy fara breakdown nu arata chip/trofeu (honest).
// Drill-down emite `onSelect(session.ts)` (ts stabil, NU array index — Daniel
// audit 2026-06-05) + windowing + testid-uri raman neschimbate.

import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Trophy, ChevronDown, ChevronRight } from 'lucide-react';
import { Pill } from '../pulse/Pill';
import { deriveSessionRating } from '../../lib/sessionRating';
import type { SessionRating } from '../../lib/sessionRating';
import { formatKg } from '../../lib/format';
import { sessionDisplayTitle } from '../../lib/sessionTitle';
import { ClassItem } from '../Antrenor/AerobicCoach';
import type { AerobicSession } from '../../stores/aerobicStore';
import { t } from '../../../i18n/index.js';

export interface SessionRow {
  title: string;
  meta: string;
  ts: number;
  // Numeric fields persisted post Phase 4 task_10 — alimenteaza randul meta
  // (min / seturi / kg). Optional: sesiuni legacy nu le au → randul cade pe
  // string-ul `meta` mostenit. Aici sunt tipate optional pentru backward compat.
  sets?: number;
  durationMin?: number;
  volumeKg?: number;
  // Per-exercise breakdown (Phase 5 task_03) — sursa pentru rating derivat +
  // detectie PR pe card. Absent pe sesiuni legacy → fara chip/trofeu.
  // engineName / exerciseName — the group in a generic title ("Workout - Legs").
  exercises?: Array<{ engineName?: string; exerciseName?: string; sets: Array<{ rating: SessionRating; isPR?: boolean }> }>;
  /** A logged class (classRows): the row edits and deletes it in place. */
  aerobic?: AerobicSession;
}

// Two classes logged later for the same day share the noon ts.
const rowId = (s: SessionRow): number => s.aerobic?.ts ?? s.ts;

interface VirtualSessionListProps {
  sorted: SessionRow[];
  formatDate: (ts: number) => string;
  // Receives the selected session's stable `ts` (NOT an array index) — the
  // detail route resolves by ts so a delete/reorder can't open the wrong
  // session (Daniel audit 2026-06-05).
  onSelect: (ts: number) => void;
  // Founder UX 2026-06-07 — when set, the list shows only the first N rows with
  // an "Show all (total)" toggle so a long history is a short preview, not a
  // wall of pages. Omit → render the whole list (legacy behaviour).
  previewCount?: number;
}

// Inaltime estimata rand (card p-4, titlu + meta + chips ~3-4 linii) + gap-2.5.
const ROW_HEIGHT = 116;
// Sub acest prag randam tot (liste scurte nu beneficiaza de windowing +
// pastreaza testele jsdom verzi fara layout real).
const VIRTUALIZE_THRESHOLD = 30;
// Randuri extra peste/sub viewport pentru scroll fluid (zero flash la edges).
const OVERSCAN = 6;

// Mapeaza ratingul derivat la eticheta i18n + token de culoare Pulse (volt/
// aqua/ember) pentru chip. Reuseaza cheile istoric.ratingsStrip.{easy,right,hard}.
function ratingChip(rating: SessionRating): { label: string; color: string } {
  if (rating === 'usor') return { label: t('istoric.ratingsStrip.easy'), color: 'var(--volt)' };
  if (rating === 'greu') return { label: t('istoric.ratingsStrip.hard'), color: 'var(--ember)' };
  return { label: t('istoric.ratingsStrip.right'), color: 'var(--aqua)' };
}

// PR detectat daca orice set din orice exercitiu e marcat isPR (sursa reala
// din breakdown — NU mockup-ul `ex.id==='bench'`).
function sessionHasPR(session: SessionRow): boolean {
  return (session.exercises ?? []).some((ex) => ex.sets.some((s) => s.isPR === true));
}

function SessionCard({
  session,
  idx,
  formatDate,
  onSelect,
  open,
  onToggle,
}: {
  session: SessionRow;
  idx: number;
  formatDate: (ts: number) => string;
  onSelect: (ts: number) => void;
  open: boolean;
  onToggle: () => void;
}): JSX.Element {
  const rating = deriveSessionRating(session as Parameters<typeof deriveSessionRating>[0]);
  const chip = session.aerobic
    ? { label: t('istoric.landing.classChip'), color: 'var(--violet)' }
    : rating ? ratingChip(rating) : null;
  const hasPR = sessionHasPR(session);
  // Rand meta numeric (min · seturi · kg) cand campurile sunt prezente; altfel
  // cade pe string-ul `meta` mostenit (sesiuni legacy fara numerice).
  const hasNumeric =
    session.durationMin !== undefined ||
    session.sets !== undefined ||
    session.volumeKg !== undefined;

  // Founder UX 2026-06-06 — sesiunile sunt COLAPSATE implicit (oglinda sectiunii
  // Recorduri): randul compact arata doar titlu + data + trofeu PR / chip rating +
  // chevron, ca lista lunga sa nu mai fie un "perete de pagini". Tap pe rand
  // expandeaza inline detaliul (min · seturi · kg sau meta legacy) + un link
  // "Vezi tot" care navigheaza la detaliul complet (pastreaza drill-down-ul,
  // emite ts-ul stabil prin onSelect — NU array index).
  return (
    <li key={`${session.ts}-${idx}`} className="pulse-card pulse-card-tight overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        data-testid={`istoric-session-${idx}`}
        data-session-ts={session.ts}
        aria-expanded={open}
        className="w-full text-left p-4 press-feedback"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-[15.5px] font-semibold text-ink truncate">
                {session.aerobic ? session.title : sessionDisplayTitle(session)}
              </span>
              {hasPR && (
                <Trophy
                  className="w-[15px] h-[15px] flex-shrink-0"
                  style={{ color: 'var(--ember)' }}
                  data-testid={`istoric-session-${idx}-pr`}
                  aria-label={t('istoric.landing.prBadgeAria')}
                />
              )}
            </div>
            <p className="font-mono text-[11px] text-ink3 mt-0.5">{formatDate(session.ts)}</p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {chip && <Pill color={chip.color}>{chip.label}</Pill>}
            <ChevronDown
              className={`w-5 h-5 text-ink2 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
              strokeWidth={1.6}
              aria-hidden="true"
            />
          </div>
        </div>
      </button>
      {open && session.aerobic && (
        <div data-testid={`istoric-session-${idx}-detail`} className="px-4 pb-4 -mt-1 animate-fade-in-up">
          <ClassItem session={session.aerobic} />
        </div>
      )}
      {open && !session.aerobic && (
        <div data-testid={`istoric-session-${idx}-detail`} className="px-4 pb-4 -mt-1 animate-fade-in-up">
          {hasNumeric ? (
            <div className="flex gap-4 text-xs text-ink2">
              {session.durationMin !== undefined && (
                <span>
                  <b className="font-mono text-ink">{session.durationMin}</b>{' '}
                  {t('istoric.landing.cardMinutes')}
                </span>
              )}
              {session.sets !== undefined && (
                <span>
                  <b className="font-mono text-ink">{session.sets}</b>{' '}
                  {t('istoric.landing.cardSets')}
                </span>
              )}
              {session.volumeKg !== undefined && (
                <span>
                  <b className="font-mono text-ink">{formatKg(session.volumeKg)}</b>{' '}
                  {t('istoric.landing.cardKg')}
                </span>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink2">{session.meta}</p>
          )}
          <button
            type="button"
            onClick={() => onSelect(session.ts)}
            data-testid={`istoric-session-${idx}-details`}
            className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brickdark press-feedback"
          >
            {t('istoric.landing.seeDetails')}
            <ChevronRight className="w-4 h-4" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      )}
    </li>
  );
}

export function VirtualSessionList({
  sorted,
  formatDate,
  onSelect,
  previewCount,
}: VirtualSessionListProps): JSX.Element {
  const listRef = useRef<HTMLUListElement>(null);

  // Founder UX 2026-06-07 — preview/expand: collapsed to the first `previewCount`
  // rows until the user opens the full list. `list` is what we actually render
  // (and window over); the toggle below flips `expanded`.
  const [expanded, setExpanded] = useState(false);
  const hasPreview = previewCount != null && sorted.length > previewCount;
  const list = hasPreview && !expanded ? sorted.slice(0, previewCount) : sorted;

  const [range, setRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: list.length,
  });

  // Founder UX 2026-06-06 — single-open accordion (oglinda sectiunii Recorduri):
  // care sesiune e expandata; null = toate colapsate. Cheia e `ts`-ul stabil (NU
  // array index) ca windowing-ul / reorder-ul sa nu mute starea pe alt rand.
  const [openSession, setOpenSession] = useState<number | null>(null);

  const virtualize = list.length > VIRTUALIZE_THRESHOLD;

  useEffect(() => {
    if (!virtualize) {
      setRange({ start: 0, end: list.length });
      return;
    }

    const el = listRef.current;
    if (!el) return;

    function recompute(): void {
      const node = listRef.current;
      if (!node) return;
      // Offset-ul listei in coordonate document (top relativ la viewport +
      // scroll curent) → de la ce scrollY incepe lista.
      const listTop = node.getBoundingClientRect().top + window.scrollY;
      const viewportTop = window.scrollY - listTop;
      const viewportH = window.innerHeight;

      const start = Math.max(0, Math.floor(viewportTop / ROW_HEIGHT) - OVERSCAN);
      const visibleCount = Math.ceil(viewportH / ROW_HEIGHT);
      const end = Math.min(list.length, start + visibleCount + OVERSCAN * 2);

      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    }

    recompute();
    window.addEventListener('scroll', recompute, { passive: true });
    window.addEventListener('resize', recompute);
    return () => {
      window.removeEventListener('scroll', recompute);
      window.removeEventListener('resize', recompute);
    };
  }, [virtualize, list.length]);

  const start = virtualize ? range.start : 0;
  const end = virtualize ? range.end : list.length;
  const padTop = start * ROW_HEIGHT;
  const padBottom = Math.max(0, (list.length - end) * ROW_HEIGHT);

  return (
    <>
      <ul
        ref={listRef}
        className="flex flex-col gap-2.5"
        role="list"
        aria-label={t('istoric.virtualList.ariaLabel')}
        data-testid="istoric-list"
      >
      {padTop > 0 && (
        <li aria-hidden="true" style={{ height: padTop }} data-testid="istoric-list-pad-top" />
      )}
      {list.slice(start, end).map((session, sliceIdx) => {
        const idx = start + sliceIdx;
        return (
          <SessionCard
            key={`${rowId(session)}-${idx}`}
            session={session}
            idx={idx}
            formatDate={formatDate}
            onSelect={onSelect}
            open={openSession === rowId(session)}
            onToggle={() =>
              setOpenSession((prev) => (prev === rowId(session) ? null : rowId(session)))
            }
          />
        );
      })}
      {padBottom > 0 && (
        <li
          aria-hidden="true"
          style={{ height: padBottom }}
          data-testid="istoric-list-pad-bottom"
        />
      )}
      </ul>
      {hasPreview && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          data-testid="istoric-sessions-toggle"
          aria-expanded={expanded}
          className="mt-3 w-full flex items-center justify-center gap-1.5 text-sm font-semibold text-brickdark press-feedback"
        >
          {expanded ? t('istoric.landing.showLess') : t('istoric.landing.showAllCount', { n: sorted.length })}
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </button>
      )}
    </>
  );
}
