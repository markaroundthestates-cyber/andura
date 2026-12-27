// ══ NUMBER FIELD — select-all-on-tap + decimal-safe numeric input ════════
// Extracted from Workout/SetLogInput.tsx (commit d42e7a6c) so the same fix can
// be reused outside the set-logging flow (Progres inputs share the bug).
//
// SELECT-ALL-ON-TAP FIX (2026-06-07, Daniel live "aveam 90, vreau 95, se face
// 9590.0"): a type="number" field + onFocus .select() never selects-all because
// .select()/setSelectionRange are a NO-OP on type="number" in most browsers, so
// the first keystroke INSERTS into the old value instead of replacing it. Fix:
// type="text" + inputMode (numeric keypad stays on mobile) so .select() works →
// the first keystroke after tap replaces the whole value.
//
// type="text" is uncontrolled-feeling from a parent that owns a NUMBER (a
// controlled value={String(n)} strips an in-progress trailing "." on re-render
// so you can't type "9.5"). So NumberField keeps a LOCAL text buffer: the buffer
// survives mid-typing (".", "9."), parses to a number for the parent, and
// RESYNCS from the parent only when the parent value changes EXTERNALLY (±
// steppers, target prefill) — guarded so the user's own typing is never
// clobbered (resync only when the parsed buffer differs from the incoming value
// AND that value is not just the parent echoing our own onChange back).

import type { JSX, FocusEvent, ChangeEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

const digits = (text: string): string => text.replace(/\D/g, '');

/** What a typed or pasted text says, with "." for the decimal: "12,5" and "12,5 kg" are 12.5,
 *  "1.234,5" is 1234.5. A whole-number field keeps the "." too ("12,5" must not become 125) and
 *  its caller cuts the number; there "2.400" and "2 400" are 2400. */
export function sanitizeNum(raw: string, allowDecimal: boolean): string {
  const text = allowDecimal ? raw : raw.replace(/(\d)\s(?=\d{3}(?!\d))/g, '$1');
  // Of a pasted text only the first number: "12,5 kg x 8" and "12,5kgx8" are 12.5, "8-10" is 8.
  const typed = (text.split(/[\sx×*/–-]+/i).find((part) => /\d/.test(part)) ?? text).replace(/[^\d.,]/g, '');
  if (!allowDecimal && /^\d{1,3}(?:[.,]\d{3})+$/.test(typed)) return digits(typed);
  // One decimal point, the first; after groups of thousands it is the last.
  const grouped = /^\d{1,3}(?:(?:\.\d{3})+,|(?:,\d{3})+\.)\d*$/.test(typed);
  const at = grouped ? Math.max(typed.lastIndexOf('.'), typed.lastIndexOf(',')) : typed.search(/[.,]/);
  return at === -1 ? typed : `${digits(typed.slice(0, at))}.${digits(typed.slice(at + 1))}`;
}

// Number → the buffer string shown when the value arrives from the parent.
// 0/NaN → empty (so a leading "0" is never glued in front, smoke #4 "022" fix).
export function numToBuffer(n: number): string {
  return Number.isFinite(n) && n > 0 ? String(n) : '';
}

interface NumberFieldProps {
  value: number;
  onChange: (n: number) => void;
  allowDecimal: boolean; // kg → true (decimal plates 186.5), reps → false
  inputMode: 'decimal' | 'numeric';
  id?: string;
  testId: string;
  className: string;
  placeholder?: string;
  autoComplete?: string;
  enterKeyHint?: 'next' | 'done';
  /** In place of selecting all on tap. */
  onFocus?: (e: FocusEvent<HTMLInputElement>) => void;
  'aria-label'?: string;
  /** 0 is a value of its own: shown as 0, and an emptied field reads NaN, not 0. */
  zeroOk?: boolean;
  required?: boolean | undefined;
  'aria-required'?: 'true' | undefined;
  'aria-invalid'?: 'true' | undefined;
  'aria-describedby'?: string | undefined;
}

export function NumberField({
  value,
  onChange,
  allowDecimal,
  inputMode,
  id,
  testId,
  className,
  zeroOk = false,
  ...rest
}: NumberFieldProps): JSX.Element {
  const empty = zeroOk ? NaN : 0;
  const show = (n: number): string => (zeroOk && n === 0 ? '0' : numToBuffer(n));
  const [buffer, setBuffer] = useState(() => show(value));
  // Track the last numeric value WE emitted so an external change (stepper /
  // prefill) can be told apart from the parent simply echoing our own onChange
  // back as a prop — only the former should overwrite an in-progress buffer.
  const lastEmitted = useRef(value);

  useEffect(() => {
    // Resync only when the parent value diverged from what the buffer currently
    // parses to (external ± / prefill). If they match, the parent is just
    // echoing our keystroke — leave the buffer (keeps a trailing "9." alive).
    const parsed = buffer === '' ? empty : Number(buffer);
    if (!Object.is(value, parsed) && !Object.is(value, lastEmitted.current)) {
      setBuffer(show(value));
    }
    lastEmitted.current = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, buffer]);

  function handleChange(e: ChangeEvent<HTMLInputElement>): void {
    const next = sanitizeNum(e.target.value, allowDecimal);
    setBuffer(next);
    const typed = next === '' || next === '.' ? empty : Number(next);
    const n = allowDecimal ? typed : Math.trunc(typed);
    lastEmitted.current = n;
    onChange(Number.isFinite(n) ? n : empty);
  }

  // SELECT-ALL on tap: with type="text" .select() works → first keystroke
  // replaces the whole value (no more "9590").
  function handleFocus(e: FocusEvent<HTMLInputElement>): void {
    e.currentTarget.select();
  }

  // "12,5" in a whole-number field counts as 12: on leaving, the field shows it.
  function handleBlur(): void {
    if (!allowDecimal && buffer.includes('.')) setBuffer(show(value));
  }

  return (
    <input
      id={id}
      type="text"
      inputMode={inputMode}
      value={buffer}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      data-testid={testId}
      className={className}
      {...rest}
    />
  );
}
