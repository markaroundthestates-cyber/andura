import type { SkinPack } from './types';

// Empty in the public repo. The packs live in mobile/assets/skins (gitignored); when they
// are there, metro.config.js bundles assets/skins/packs.js in place of this file.
// Build them with `node scripts/skins.cjs <themes folder>`.
export const PACKS: Record<string, SkinPack> = {};
