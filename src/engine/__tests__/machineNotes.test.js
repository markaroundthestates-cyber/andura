// The user's machine settings: one note per gym and exercise, also without a gym profile.
import { beforeEach, expect, it } from 'vitest';
import { machineNoteFor, setMachineNote, MACHINE_NOTES_KEY } from '../dp/machineNotes.js';
import { removeGym, setActiveGym, upsertGym } from '../dp/gymProfile.js';
import { DB } from '../../db.js';

const PRESS = 'Machine Shoulder Press';
const FLY = 'Pec Deck / Cable Fly';
beforeEach(() => localStorage.clear());

it('belongs to the gym it was written at', () => {
  upsertGym({ id: 'gym_1790000000000', name: 'Prima', stacks: {} });
  upsertGym({ id: 'gym_1795000000000', name: 'A doua', stacks: {} });
  setMachineNote(PRESS, 'scaun 4, spatar 2');
  expect(machineNoteFor(PRESS)).toBe('scaun 4, spatar 2');
  setActiveGym('gym_1795000000000');
  expect(machineNoteFor(PRESS)).toBeNull();
  setMachineNote(PRESS, 'scaun 6');
  setActiveGym('gym_1790000000000');
  expect(machineNoteFor(PRESS)).toBe('scaun 4, spatar 2');
});

it('works without a gym profile; the first gym added later takes those notes, not the second', () => {
  setMachineNote(FLY, 'brate la 3');
  expect(machineNoteFor(FLY)).toBe('brate la 3');
  upsertGym({ id: 'gym_1790000000000', name: 'Prima', stacks: {} });
  upsertGym({ id: 'gym_1795000000000', name: 'A doua', stacks: {} });
  expect(machineNoteFor(FLY)).toBe('brate la 3');
  setActiveGym('gym_1795000000000');
  expect(machineNoteFor(FLY)).toBeNull();
});

it('an edit replaces it and an empty text removes it, also one from before the gym', () => {
  setMachineNote(FLY, 'brate la 3');
  upsertGym({ id: 'gym_1790000000000', name: 'Prima', stacks: {} });
  setMachineNote(FLY, 'brate la 5');
  expect(machineNoteFor(FLY)).toBe('brate la 5');
  setMachineNote(FLY, '   ');
  expect(machineNoteFor(FLY)).toBeNull();
  expect(DB.get(MACHINE_NOTES_KEY)).toEqual({});
  removeGym('gym_1790000000000');
  expect(machineNoteFor(FLY)).toBeNull();
});

it('stays one short line', () => {
  setMachineNote(PRESS, '  scaun 4,\n spatar 2  ');
  expect(machineNoteFor(PRESS)).toBe('scaun 4, spatar 2');
  setMachineNote(PRESS, 'x'.repeat(90));
  expect(machineNoteFor(PRESS)).toHaveLength(40);
});
