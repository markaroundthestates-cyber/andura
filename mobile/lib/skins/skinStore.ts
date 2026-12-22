// Which skin is on. Synced with the account (src/firebase.js SYNC_KEYS); a build without the
// chosen pack shows the classic look and leaves the choice as it is (packFor).
// Read synchronously at start, so the first frame already has the right colours.
import { create } from 'zustand';
import { DB } from '../../../src/db.js';
import { ACCOUNT_CHOICES_EVENT } from '../../../src/util/dataRegistry.js';
import { isEnabled } from '../../../src/util/featureFlags.js';
import { PACKS } from './packs';
import type { SkinPack } from './types';

export const SKIN_KEY = 'andura-skin';
export type SkinMode = 'full' | 'lite';

interface SkinState {
  id: string | null;
  mode: SkinMode;
  pick: (id: string | null) => void;
  setMode: (mode: SkinMode) => void;
}

function load(): { id: string | null; mode: SkinMode } {
  const v = DB.get<{ id?: unknown; mode?: unknown }>(SKIN_KEY);
  return { id: typeof v?.id === 'string' ? v.id : null, mode: v?.mode === 'lite' ? 'lite' : 'full' };
}

export const useSkinStore = create<SkinState>((set, get) => {
  const save = (next: Partial<Pick<SkinState, 'id' | 'mode'>>): void => {
    set(next);
    DB.set(SKIN_KEY, { id: get().id, mode: get().mode });
  };
  return { ...load(), pick: (id) => save({ id }), setMode: (mode) => save({ mode }) };
});

// Picked on another phone, or the account signed out.
globalThis.addEventListener?.(ACCOUNT_CHOICES_EVENT, () => useSkinStore.setState(load()));

const on = (): boolean => isEnabled('theme_engine_v1');

/** An unknown id (pack removed, older build) is simply no skin. */
export function packFor(id: string | null): SkinPack | null {
  if (id === null || !Object.prototype.hasOwnProperty.call(PACKS, id) || !on()) return null;
  return PACKS[id] ?? null;
}

export function useSkin(): SkinPack | null {
  return packFor(useSkinStore((s) => s.id));
}

export function availableSkins(): SkinPack[] {
  return on() ? Object.values(PACKS) : [];
}
