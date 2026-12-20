// Checks the theme packs and copies them into assets/skins (gitignored) with a packs.js
// that metro.config.js bundles in place of lib/skins/packs.ts. A wrong pack stops here.
//   node scripts/skins.cjs <themes folder> [id ...]
const fs = require('fs');
const path = require('path');

const HEX = /^#[0-9a-f]{6}$/i;
const COLORS = ['background', 'surface', 'surface2', 'text', 'textMuted', 'line', 'accent', 'accentText', 'success', 'warning', 'danger'];
const SLOTS = ['home', 'rest', 'win', 'pr', 'avatar', 'emblem'];
const EASINGS = ['out', 'inOut', 'impact'];
const FROM = ['dx', 'dy', 'rotate', 'scale', 'opacity'];
/** Effects around the character: left out in Lite. */
const DECOR = /^(aura|energy|particles|fx_.+)$/;
const MAX_PR_MS = 2200;
const MAX_PIECE_ROTATION = 3;
/** Optional record clip of a pack, and the most it may weigh. */
const CLIP = 'pr.mp4';
const MAX_CLIP_BYTES = 2.5 * 1024 * 1024;
/** A living clip runs up to 10 s (ready). */
const MAX_LIVE_BYTES = 4 * 1024 * 1024;

const luminance = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every problem in a pack, as text. `exists(file)` tells whether an image is there. */
function problems(theme, motion, exists) {
  const bad = [];
  if (!/^[a-z][a-z0-9-]*$/.test(theme.id ?? '')) bad.push('id');
  if (theme.scene?.width !== 1080 || theme.scene?.height !== 2400) bad.push('scene must be 1080x2400');
  const p = theme.palette ?? {};
  const wrong = COLORS.filter((k) => !HEX.test(p[k] ?? ''));
  for (const k of wrong) bad.push(`palette.${k}`);
  if (!wrong.length) {
    for (const s of ['background', 'surface', 'surface2']) {
      if (contrast(p.text, p[s]) < 4.5) bad.push(`text is hard to read on ${s}`);
    }
    if (contrast(p.accentText, p.accent) < 4.5) bad.push('accentText is hard to read on accent');
    const states = ['success', 'warning', 'danger'].map((k) => p[k].toLowerCase());
    if (new Set(states).size !== 3) bad.push('success, warning and danger must differ');
  }
  for (const slot of SLOTS) {
    const list = theme.layers?.[slot];
    if (!Array.isArray(list) || !list.length) { bad.push(`layers.${slot}`); continue; }
    for (const name of list) {
      const im = theme.images?.[name];
      if (!im) { bad.push(`${slot}: no image ${name}`); continue; }
      if (![im.x, im.y].every(Number.isFinite) || !(im.width > 0) || !(im.height > 0)) bad.push(`${name}: box`);
      if (!/^[a-z0-9_]+\.webp$/.test(im.file ?? '') || !exists(im.file)) bad.push(`${name}: file ${im.file}`);
    }
  }
  if (!motion.name) bad.push('motion.name');
  if (!motion.pr?.title) bad.push('motion.pr.title');
  for (const t of motion.pr?.tracks ?? []) {
    if (!theme.layers?.pr?.includes(t.layer)) bad.push(`track ${t.layer}: not a pr layer`);
    if (!(t.delayMs >= 0) || !(t.durationMs > 0) || t.delayMs + t.durationMs > MAX_PR_MS) bad.push(`track ${t.layer}: time`);
    if (t.easing && !EASINGS.includes(t.easing)) bad.push(`track ${t.layer}: easing`);
    for (const [k, v] of Object.entries(t.from ?? {})) {
      if (!FROM.includes(k) || !Number.isFinite(v)) bad.push(`track ${t.layer}: from.${k}`);
    }
    if (!DECOR.test(t.layer) && Math.abs(t.from?.rotate ?? 0) > MAX_PIECE_ROTATION) bad.push(`track ${t.layer}: rotates too far`);
  }
  return bad;
}

/** Living clips: where each one lies in a theme folder. */
const LIVE = {
  home: 'live/home_loop.mp4',
  preview: 'live/journey/preview.mp4',
  active: 'live/journey/active.mp4',
  last: 'live/journey/last.mp4',
  rest: 'live/journey/rest.mp4',
  ready: 'live/journey/ready.mp4',
  win: 'live/journey/win.mp4',
  progress: 'live/journey/progress.mp4',
};

function packSource(theme, motion, clip = false, live = []) {
  const used = [...new Set(SLOTS.flatMap((s) => theme.layers[s]))];
  const images = used.map((name) => {
    const im = theme.images[name];
    const box = { x: im.x, y: im.y, width: im.width, height: im.height, ...(im.pivot ? { pivot: im.pivot } : {}) };
    return `      ${JSON.stringify(name)}: { src: require('./${theme.id}/${im.file}'), ...${JSON.stringify(box)} },`;
  });
  const layers = Object.fromEntries(SLOTS.map((s) => [s, theme.layers[s]]));
  return [
    `  ${JSON.stringify(theme.id)}: {`,
    `    id: ${JSON.stringify(theme.id)},`,
    `    name: ${JSON.stringify(motion.name)},`,
    `    palette: ${JSON.stringify(theme.palette)},`,
    '    images: {', ...images, '    },',
    `    layers: ${JSON.stringify(layers)},`,
    `    decor: ${JSON.stringify(used.filter((n) => DECOR.test(n)))},`,
    `    pr: { ...${JSON.stringify({ title: motion.pr.title, tracks: motion.pr.tracks })}${clip ? `, video: require('./${theme.id}/${CLIP}')` : ''} },`,
    ...(live.length ? [`    live: { ${live.map((k) => `${k}: require('./${theme.id}/live_${k}.mp4')`).join(', ')} },`] : []),
    '  },',
  ].join('\n');
}

function main([from, ...only]) {
  if (!from) throw new Error('usage: node scripts/skins.cjs <themes folder> [id ...]');
  const out = path.join(__dirname, '..', 'assets', 'skins');
  // A folder without motion.json has no record scene yet: skipped, and said so.
  const ids = fs.readdirSync(from).filter((d) => fs.existsSync(path.join(from, d, 'theme.json')) && (!only.length || only.includes(d)));
  const ready = ids.filter((d) => fs.existsSync(path.join(from, d, 'motion.json')));
  const packs = ready.map((d) => {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(from, d, f), 'utf8'));
    const theme = read('theme.json');
    const motion = read('motion.json');
    const bad = problems(theme, motion, (f) => fs.existsSync(path.join(from, d, f)));
    if (theme.id !== d) bad.push(`folder ${d} holds ${theme.id}`);
    const clipFile = path.join(from, d, CLIP);
    const clip = fs.existsSync(clipFile);
    if (clip && fs.statSync(clipFile).size > MAX_CLIP_BYTES) bad.push(`${CLIP} is too big`);
    const live = Object.keys(LIVE).filter((k) => fs.existsSync(path.join(from, d, LIVE[k])));
    for (const k of live) if (fs.statSync(path.join(from, d, LIVE[k])).size > MAX_LIVE_BYTES) bad.push(`${LIVE[k]} is too big`);
    if (bad.length) throw new Error(`${d}:\n  ${bad.join('\n  ')}`);
    return { dir: d, theme, motion, clip, live };
  });
  if (!packs.length) throw new Error('no pack with a motion.json found');
  fs.rmSync(out, { recursive: true, force: true });
  for (const { dir, theme, clip, live } of packs) {
    fs.mkdirSync(path.join(out, dir), { recursive: true });
    for (const name of new Set(SLOTS.flatMap((s) => theme.layers[s]))) {
      const f = theme.images[name].file;
      fs.copyFileSync(path.join(from, dir, f), path.join(out, dir, f));
    }
    if (clip) fs.copyFileSync(path.join(from, dir, CLIP), path.join(out, dir, CLIP));
    for (const k of live) fs.copyFileSync(path.join(from, dir, LIVE[k]), path.join(out, dir, `live_${k}.mp4`));
  }
  const body = packs.map((p) => packSource(p.theme, p.motion, p.clip, p.live)).join('\n');
  fs.writeFileSync(path.join(out, 'packs.js'), `// Generated by scripts/skins.cjs\nexport const PACKS = {\n${body}\n};\n`);
  console.log(`packs: ${packs.map((p) => p.dir).join(', ')}`);
  const skipped = ids.filter((d) => !ready.includes(d));
  if (skipped.length) console.log(`no motion.json yet: ${skipped.join(', ')}`);
}

module.exports = { problems, packSource };
if (require.main === module) main(process.argv.slice(2));
