// Which skin is on, kept on this phone (not in the account: the web app has no packs).
// Read synchronously at start, so the first frame already has the right colours.
import { create } from 'zustand';
import { kv } from '../../../src/storage/kv';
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
  try {
    const v = JSON.parse(kv.getItem(SKIN_KEY) ?? 'null') as { id?: unknown; mode?: unknown } | null;
    return { id: typeof v?.id === 'string' ? v.id : null, mode: v?.mode === 'lite' ? 'lite' : 'full' };
  } catch {
    return { id: null, mode: 'full' };
  }
}

export const useSkinStore = create<SkinState>((set, get) => {
  const save = (next: Partial<Pick<SkinState, 'id' | 'mode'>>): void => {
    set(next);
    kv.setItem(SKIN_KEY, JSON.stringify({ id: get().id, mode: get().mode }));
  };
  return { ...load(), pick: (id) => save({ id }), setMode: (mode) => save({ mode }) };
});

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
