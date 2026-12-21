// eslint-disable-next-line @typescript-eslint/no-require-imports
const { problems } = require('../../scripts/skins.cjs') as {
  problems: (theme: unknown, motion: unknown, exists: (f: string) => boolean) => string[];
};

const img = (file: string) => ({ file, x: 0, y: 0, width: 10, height: 10 });
const theme = () => ({
  id: 'invented',
  scene: { width: 1080, height: 2400 },
  palette: {
    background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0', line: '#50607a',
    accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
  } as Record<string, string>,
  images: { a: img('a.webp'), fx_1: img('fx_1.webp') },
  layers: { home: ['a'], rest: ['a'], win: ['a'], pr: ['a', 'fx_1'], avatar: ['a'], emblem: ['a'] },
});
const motion = (track: object) => ({ name: 'Invented', pr: { title: 'X', tracks: [{ layer: 'a', delayMs: 0, durationMs: 200, from: {}, ...track }] } });
const yes = (): boolean => true;

describe('theme pack check', () => {
  it('accepts a good pack', () => expect(problems(theme(), motion({}), yes)).toEqual([]));

  it('names a missing file, an unknown layer and an unreadable text', () => {
    const t = theme();
    t.layers.home = ['ghost'];
    t.palette.text = '#222222';
    const bad = problems(t, motion({}), (f) => f !== 'fx_1.webp').join('\n');
    expect(bad).toMatch(/no image ghost/);
    expect(bad).toMatch(/file fx_1\.webp/);
    expect(bad).toMatch(/text is hard to read/);
  });

  it('refuses a move that turns a body piece too far, runs too long or has no layer', () => {
    expect(problems(theme(), motion({ from: { rotate: 8 } }), yes)).toEqual(['track a: rotates too far']);
    expect(problems(theme(), motion({ layer: 'fx_1', from: { rotate: 40 } }), yes)).toEqual([]);
    expect(problems(theme(), motion({ durationMs: 5000 }), yes)).toEqual(['track a: time']);
    expect(problems(theme(), motion({ layer: 'nope' }), yes)).toEqual(['track nope: not a pr layer']);
  });
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { signatureProblems, ringProblems, pictureSize, packSource } = require('../../scripts/skins.cjs') as {
  signatureProblems: (sig: unknown) => string[];
  ringProblems: (ring: unknown, size: number) => string[];
  pictureSize: (buf: Buffer) => number;
  packSource: (...a: unknown[]) => string;
};

describe('signature and ring in a pack', () => {
  const sig = () => ({ accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'cut', title: 'condensed' } as Record<string, unknown>);
  const ring = () => ({ center: [290, 290], radius: 194, bandWidth: 25, neutralColor: '#391924', progressColor: '#FF697D' } as Record<string, unknown>);

  it('accepts a good signature and ring', () => {
    expect(signatureProblems(sig())).toEqual([]);
    expect(signatureProblems({ ...sig(), recovery: { fresh: '#64efaf', easing: '#ffca62', loaded: '#ff8079' } })).toEqual([]);
    expect(ringProblems(ring(), 580)).toEqual([]);
  });

  it('refuses unknown shapes, bad colours and unreadable text on the accent', () => {
    expect(signatureProblems({ ...sig(), shape: 'star' })).toEqual(['signature.shape']);
    expect(signatureProblems({ ...sig(), accent: 'red' })).toEqual(['signature.accent']);
    expect(signatureProblems({ ...sig(), onAccent: '#ff6a60' })).toEqual(['signature.onAccent is hard to read on accent']);
    expect(signatureProblems({ ...sig(), recovery: { fresh: '#64efaf' } })).toEqual(['signature.recovery.easing', 'signature.recovery.loaded']);
  });

  it('refuses a band outside the picture or an unknown size', () => {
    expect(ringProblems(ring(), 300)).toEqual(['ring: band outside the picture']);
    expect(ringProblems(ring(), 0)).toContain('ring: picture size');
    expect(ringProblems({ ...ring(), progressColor: 'x' }, 580)).toEqual(['ring.progressColor']);
  });

  it('reads the size of a PNG and a lossless / extended WebP', () => {
    const png = Buffer.alloc(32);
    png.write('\x89PNG', 0, 'latin1');
    png.writeUInt32BE(580, 16);
    expect(pictureSize(png)).toBe(580);
    const webpX = Buffer.alloc(40);
    webpX.write('RIFF', 0);
    webpX.write('WEBPVP8X', 8);
    webpX.writeUIntLE(579, 24, 3);
    expect(pictureSize(webpX)).toBe(580);
    expect(pictureSize(Buffer.from('nothing at all, not a picture'))).toBe(0);
  });

  it('writes the signature and ring into the pack; an older pack gets neither', () => {
    const t = { ...theme(), id: 'invented' };
    const m = motion({});
    const withBoth = packSource(t, m, false, [], sig(), { ...ring(), file: 'ring.webp', size: 580 });
    expect(withBoth).toContain('"shape":"cut"');
    expect(withBoth).toContain("ring: { src: require('./invented/ring.webp')");
    expect(withBoth).toContain('"band":25');
    const plain = packSource(t, m);
    expect(plain).not.toContain('signature:');
    expect(plain).not.toContain('ring:');
  });
});
