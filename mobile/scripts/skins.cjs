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
/** Optional Signature look of a pack (signature.json) and its readiness ring art. */
const SHAPES = ['cut', 'steel', 'edge', 'offset', 'filigree', 'arc'];
const TITLES = ['condensed', 'serif'];
const RING_FILES = ['ring.webp', 'ring.png'];
const MAX_RING_BYTES = 512 * 1024;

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

/** Problems of an optional signature.json. */
function signatureProblems(sig) {
  const bad = [];
  for (const k of ['accent', 'background', 'surface', 'onAccent']) if (!HEX.test(sig[k] ?? '')) bad.push(`signature.${k}`);
  if (!(sig.radius >= 0 && sig.radius <= 40)) bad.push('signature.radius');
  if (!SHAPES.includes(sig.shape)) bad.push('signature.shape');
  if (!TITLES.includes(sig.title)) bad.push('signature.title');
  if (sig.recovery !== undefined) {
    for (const k of ['fresh', 'easing', 'loaded']) if (!HEX.test(sig.recovery?.[k] ?? '')) bad.push(`signature.recovery.${k}`);
  }
  if (!bad.length && contrast(sig.onAccent, sig.accent) < 4.5) bad.push('signature.onAccent is hard to read on accent');
  return bad;
}

/** Problems of ring.json; `size` is the side of the square ring picture in px. */
function ringProblems(ring, size) {
  const bad = [];
  if (!(size > 0)) bad.push('ring: picture size');
  const [cx, cy] = Array.isArray(ring.center) ? ring.center : [];
  if (![cx, cy].every(Number.isFinite)) bad.push('ring.center');
  if (!(ring.radius > 0) || !(ring.bandWidth > 0)) bad.push('ring.radius / bandWidth');
  else if (size > 0 && (cx - ring.radius < 0 || cx + ring.radius > size || cy - ring.radius < 0 || cy + ring.radius > size)) bad.push('ring: band outside the picture');
  for (const k of ['neutralColor', 'progressColor']) if (!HEX.test(ring[k] ?? '')) bad.push(`ring.${k}`);
  return bad;
}

/** Width of a square PNG (IHDR) or WebP (VP8 / VP8L / VP8X) picture; 0 if unknown. */
function pictureSize(buf) {
  if (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG') return buf.readUInt32BE(16);
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8X') return 1 + buf.readUIntLE(24, 3);
    if (kind === 'VP8L') return 1 + (buf.readUInt32LE(21) & 0x3fff);
    if (kind === 'VP8 ') return buf.readUInt16LE(26) & 0x3fff;
  }
  return 0;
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

function packSource(theme, motion, clip = false, live = [], signature = null, ring = null) {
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
    ...(signature ? [`    signature: ${JSON.stringify(signature)},`] : []),
    ...(ring ? [`    ring: { src: require('./${theme.id}/${ring.file}'), ...${JSON.stringify({ size: ring.size, center: ring.center, radius: ring.radius, band: ring.bandWidth, neutral: ring.neutralColor, progress: ring.progressColor })} },`] : []),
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
    // Signature and ring are optional: a pack without them keeps its palette and a plain arc.
    const signature = fs.existsSync(path.join(from, d, 'signature.json')) ? read('signature.json') : null;
    if (signature) bad.push(...signatureProblems(signature));
    const ringFile = RING_FILES.find((f) => fs.existsSync(path.join(from, d, f)));
    let ring = null;
    if (ringFile && fs.existsSync(path.join(from, d, 'ring.json'))) {
      const pic = fs.readFileSync(path.join(from, d, ringFile));
      ring = { ...read('ring.json'), file: ringFile, size: pictureSize(pic) };
      if (pic.length > MAX_RING_BYTES) bad.push(`${ringFile} is too big`);
      bad.push(...ringProblems(ring, ring.size));
    }
    if (bad.length) throw new Error(`${d}:\n  ${bad.join('\n  ')}`);
    return { dir: d, theme, motion, clip, live, signature, ring };
  });
  if (!packs.length) throw new Error('no pack with a motion.json found');
  fs.rmSync(out, { recursive: true, force: true });
  for (const { dir, theme, clip, live, ring } of packs) {
    fs.mkdirSync(path.join(out, dir), { recursive: true });
    for (const name of new Set(SLOTS.flatMap((s) => theme.layers[s]))) {
      const f = theme.images[name].file;
      fs.copyFileSync(path.join(from, dir, f), path.join(out, dir, f));
    }
    if (clip) fs.copyFileSync(path.join(from, dir, CLIP), path.join(out, dir, CLIP));
    for (const k of live) fs.copyFileSync(path.join(from, dir, LIVE[k]), path.join(out, dir, `live_${k}.mp4`));
    if (ring) fs.copyFileSync(path.join(from, dir, ring.file), path.join(out, dir, ring.file));
  }
  const body = packs.map((p) => packSource(p.theme, p.motion, p.clip, p.live, p.signature, p.ring)).join('\n');
  fs.writeFileSync(path.join(out, 'packs.js'), `// Generated by scripts/skins.cjs\nexport const PACKS = {\n${body}\n};\n`);
  console.log(`packs: ${packs.map((p) => p.dir).join(', ')}`);
  const skipped = ids.filter((d) => !ready.includes(d));
  if (skipped.length) console.log(`no motion.json yet: ${skipped.join(', ')}`);
}

module.exports = { problems, packSource, signatureProblems, ringProblems, pictureSize };
if (require.main === module) main(process.argv.slice(2));
