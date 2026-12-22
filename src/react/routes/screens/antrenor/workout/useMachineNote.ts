// The note for the exercise on screen ("scaun 4, spatar 2"), and the sheet that writes it.
// Shared by the web and the native workout screens.

import { useCallback, useState } from 'react';
import { machineNoteFor, setMachineNote } from '../../../../../engine/dp/machineNotes.js';

export interface MachineNoteState {
  note: string | null;
  open: boolean;
  edit: () => void;
  close: () => void;
  /** An empty text removes the note. */
  save: (text: string) => void;
}

export function useMachineNote(engineName: string): MachineNoteState {
  const [open, setOpen] = useState(false);
  const edit = useCallback((): void => setOpen(true), []);
  const close = useCallback((): void => setOpen(false), []);
  const save = useCallback((text: string): void => {
    setMachineNote(engineName, text);
    setOpen(false);
  }, [engineName]);
  return { note: engineName ? machineNoteFor(engineName) : null, open, edit, close, save };
}
