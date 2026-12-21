#!/usr/bin/env node
// Bring a batch of exercise images into the app:
//   node mobile/scripts/ingest-exercise-media.cjs <inbox dir> [--check]
// Each exercise is <id>.webp (start) + <id>-2.webp (end), 512x512 WebP, id = an
// exercise id from src/engine/exercises.json. A static hold sends two identical
// files, or only the start when it is listed in STATIC_HOLDS: one picture is kept.
// Copies into public/exercise-media, adds new slugs to EXERCISE_MEDIA_SLUGS and
// rewrites mobile/lib/exerciseMediaAssets.ts from the folder. --check = report only.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '../..');
const MEDIA = path.join(ROOT, 'public/exercise-media');
const ASSETS = path.join(ROOT, 'mobile/lib/exerciseMediaAssets.ts');
const SLUGS_FILE = path.join(ROOT, 'src/react/lib/exerciseMedia.ts');
const inbox = process.argv[2];
const CHECK = process.argv.includes('--check');
if (!inbox || !fs.existsSync(inbox)) { console.error('usage: ingest-exercise-media.cjs <inbox dir> [--check]'); process.exit(2); }

let lib = require(path.join(ROOT, 'src/engine/exercises.json'));
lib = Array.isArray(lib) ? lib : (lib.exercises || Object.values(lib));
const ids = new Set(lib.map((e) => e.id));
// May come without a `-2` file; for any other exercise a missing end is a problem.
const STATIC_HOLDS = new Set(['dead-hang', 'plank', 'plate-pinch-hold', 'side-plank']);

function writeAssetMap() {
  const files = fs.readdirSync(MEDIA).filter((f) => f.endsWith('.webp'))
    .sort((a, b) => { const k = (f) => f.replace(/(-2)?\.webp$/, ''); return k(a) === k(b) ? a.length - b.length : (k(a) < k(b) ? -1 : 1); });
  const lines = files.map((f) => `  '/exercise-media/${f}': require('../../public/exercise-media/${f}'),`);
  const eol = /\r\n/.test(fs.readFileSync(ASSETS, 'utf8')) ? '\r\n' : '\n'; // keep the checkout's line endings
  fs.writeFileSync(ASSETS, (`// Auto-generated offline Metro asset map for exercise-media (.webp)\nimport type { ImageSourcePropType } from 'react-native';\n\nexport const EXERCISE_MEDIA_ASSETS: Readonly<Record<string, ImageSourcePropType>> = {\n${lines.join('\n')}\n};\n`).replace(/\n/g, eol));
}

(async () => {
  const problems = [];
  const ready = [];
  const names = fs.readdirSync(inbox).filter((f) => f.endsWith('.webp'));
  for (const id of [...new Set(names.map((f) => f.replace(/(-2)?\.webp$/, '')))].sort()) {
    const a = path.join(inbox, `${id}.webp`), b = path.join(inbox, `${id}-2.webp`);
    if (!ids.has(id)) { problems.push(`${id}: not an exercise id`); continue; }
    const startOnly = STATIC_HOLDS.has(id) && fs.existsSync(a) && !fs.existsSync(b);
    if (!startOnly && (!fs.existsSync(a) || !fs.existsSync(b))) { problems.push(`${id}: needs both ${id}.webp and ${id}-2.webp`); continue; }
    let bad = false;
    for (const f of startOnly ? [a] : [a, b]) {
      const m = await sharp(f).metadata();
      if (m.format !== 'webp' || m.width !== 512 || m.height !== 512) { problems.push(`${path.basename(f)}: ${m.format} ${m.width}x${m.height}, want webp 512x512`); bad = true; }
    }
    if (!bad) ready.push({ id, a, b, still: startOnly || fs.readFileSync(a).equals(fs.readFileSync(b)) });
  }
  console.log(`${ready.length} ready (${ready.filter((r) => r.still).length} static), ${problems.length} problems`);
  problems.forEach((p) => console.log('  ' + p));
  if (CHECK || ready.length === 0) process.exit(problems.length ? 1 : 0);

  let slugSrc = fs.readFileSync(SLUGS_FILE, 'utf8');
  const added = [];
  for (const r of ready) {
    fs.copyFileSync(r.a, path.join(MEDIA, `${r.id}.webp`));
    const end = path.join(MEDIA, `${r.id}-2.webp`);
    if (r.still) { if (fs.existsSync(end)) fs.unlinkSync(end); } else fs.copyFileSync(r.b, end);
    if (!slugSrc.includes(`'${r.id}'`)) added.push(r.id);
  }
  // Static holds keep one picture: list them so the app asks for no `-2` file.
  const HEAD = 'const SINGLE_FRAME_SLUGS: ReadonlySet<string> = new Set([';
  const body = slugSrc.slice(slugSrc.indexOf(HEAD) + HEAD.length, slugSrc.indexOf(']);', slugSrc.indexOf(HEAD)));
  const single = new Set([...body.matchAll(/'([^']+)'/g)].map((m) => m[1]));
  for (const r of ready) { if (r.still) single.add(r.id); else single.delete(r.id); }
  slugSrc = slugSrc.replace(HEAD + body + ']);', HEAD + [...single].sort().map((s) => `\n  '${s}',`).join('') + '\n]);');
  if (added.length) {
    slugSrc = slugSrc.replace('const EXERCISE_MEDIA_SLUGS: ReadonlySet<string> = new Set([', (m) => `${m}\n${added.map((s) => `  '${s}',`).join('\n')}`);
  }
  fs.writeFileSync(SLUGS_FILE, slugSrc);
  writeAssetMap();
  console.log(`copied ${ready.length}; new slugs ${added.length}; asset map rewritten`);
  process.exit(problems.length ? 1 : 0);
})();
