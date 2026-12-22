// One short note per exercise and gym ("scaun 4, spatar 2"), written by the user and shown
// under the exercise at that gym. Display only: no plan reads it. Its own key, not a field of
// the gym profile: the profile feeds the plan (a note would recompose it) and not everybody
// has one. Synced last-write-wins, never part of what friends receive.

import { DB } from '../../db.js';
import { getGymsState } from './gymProfile.js';

export const MACHINE_NOTES_KEY = 'dp-machine-notes';
/** One line on the phone. */
export const MACHINE_NOTE_MAX = 40;

// Written before any gym was set up. The first gym he adds is the one he was going to.
const NO_GYM = 'none';

/** @returns {Record<string, {note: string}>} */
function readAll() {
  const v = DB.get(MACHINE_NOTES_KEY);
  return v && typeof v === 'object' && !Array.isArray(v) ? { .../** @type {any} */ (v) } : {};
}

/** Where today's notes live, the active gym first. @param {string} engineName @returns {string[]} */
function slotsFor(engineName) {
  const { activeId, gyms } = getGymsState();
  if (activeId === null) return [`${NO_GYM}|${engineName}`];
  const first = Object.keys(gyms).sort()[0]; // gym_<time added>
  return [`${activeId}|${engineName}`, ...(activeId === first ? [`${NO_GYM}|${engineName}`] : [])];
}

/** The note for this exercise at the active gym, or null. @param {string} engineName @returns {string|null} */
export function machineNoteFor(engineName) {
  const all = readAll();
  for (const slot of slotsFor(engineName)) {
    const note = Object.prototype.hasOwnProperty.call(all, slot) ? all[slot]?.note : null;
    if (typeof note === 'string' && note) return note;
  }
  return null;
}

/** Write it, or remove it with an empty text. @param {string} engineName @param {string} text */
export function setMachineNote(engineName, text) {
  if (!engineName) return;
  const note = text.replace(/\s+/g, ' ').trim().slice(0, MACHINE_NOTE_MAX).trim();
  const all = readAll();
  const slots = slotsFor(engineName);
  for (const slot of slots) delete all[slot];
  if (note) all[slots[0]] = { note };
  DB.set(MACHINE_NOTES_KEY, all);
}
