// One short note per exercise ("scaun 4, spatar 2"): the button in the exercise details and
// the sheet that writes it.

import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { MachineNoteState } from '../../routes/screens/antrenor/workout/useMachineNote';
import { MACHINE_NOTE_MAX } from '../../../engine/dp/machineNotes.js';
import { t } from '../../../i18n/index.js';

export function MachineNoteButton({ state }: { state: MachineNoteState }): JSX.Element {
  return (
    <button
      type="button"
      onClick={state.edit}
      data-testid="machine-note-edit"
      className="mt-3 w-full min-h-[48px] px-3 rounded-xl border border-line bg-paper2 text-sm font-semibold text-ink"
    >
      {t(state.note ? 'workout.machineNote.edit' : 'workout.machineNote.add')}
    </button>
  );
}

export function MachineNoteSheet({ state, exerciseName }: { state: MachineNoteState; exerciseName: string }): JSX.Element | null {
  return state.open ? <Editor state={state} exerciseName={exerciseName} /> : null;
}

function Editor({ state: { note, close, save }, exerciseName }: { state: MachineNoteState; exerciseName: string }): JSX.Element {
  const [text, setText] = useState(note ?? '');
  const boxRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const stops = (): HTMLElement[] => [...(boxRef.current?.querySelectorAll<HTMLElement>('input, button') ?? [])];
    stops()[0]?.focus();
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      const all = stops();
      const first = all[0];
      const last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, [close]);

  return (
    <div
      className="animate-fade-in fixed inset-0 bg-overlaySoft flex items-end justify-center z-50"
      data-testid="machine-note-backdrop"
      onClick={close}
    >
      <form
        ref={boxRef}
        className="animate-slide-up bg-paper rounded-t-2xl pt-4 px-6 pb-6 w-full max-w-md"
        data-testid="machine-note-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="machine-note-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          save(text);
        }}
      >
        <h2 id="machine-note-title" className="text-base font-bold text-ink mb-1">
          {t('workout.machineNote.title', { name: exerciseName })}
        </h2>
        <p className="text-sm text-ink2 mb-3">{t('workout.machineNote.hint')}</p>
        <input
          type="text"
          value={text}
          maxLength={MACHINE_NOTE_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('workout.machineNote.placeholder')}
          aria-label={t('workout.machineNote.title', { name: exerciseName })}
          data-testid="machine-note-input"
          className="w-full min-h-[48px] px-3 mb-3 rounded-xl border border-line bg-paper2 text-base text-ink"
        />
        <button
          type="submit"
          data-testid="machine-note-save"
          className="w-full min-h-[48px] bg-ink text-paper dark:bg-brick rounded-xl text-base font-semibold mb-2 transition-transform active:scale-[.97]"
        >
          {t('workout.machineNote.save')}
        </button>
        {note && (
          <button
            type="button"
            onClick={() => save('')}
            data-testid="machine-note-remove"
            className="w-full min-h-[48px] bg-paper2 text-ink border border-line rounded-xl text-base font-semibold mb-2"
          >
            {t('workout.machineNote.remove')}
          </button>
        )}
        <button type="button" onClick={close} data-testid="machine-note-close" className="w-full min-h-[48px] text-ink2 text-sm">
          {t('workout.machineNote.back')}
        </button>
      </form>
    </div>
  );
}
