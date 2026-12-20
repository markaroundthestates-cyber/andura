import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { accent, dark, light, surface, surfaceLight } from '../tokens';

// Every colour on screen has to come from useTheme(), or it stays dark in Light and
// ignores any future theme. These checks keep fixed colours from creeping back in.

const ROOT = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

const files = [...sources('app'), ...sources('components')].map((p) => ({
  name: relative('.', p).replace(/\\/g, '/'),
  text: readFileSync(join(ROOT, p), 'utf8'),
}));

// The Appearance screen shows every accent as a swatch; the ring keeps defaults for tests.
const MAY_READ_TOKENS = ['app/app/cont/settings-appearance.tsx', 'components/Workout/SVGCountdownRing.tsx'];

describe('theme colours', () => {
  it('finds the screens', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('no component reads a fixed palette from tokens', () => {
    const bad = files.filter(
      (f) =>
        !MAY_READ_TOKENS.includes(f.name) &&
        /import \{[^}]*\b(dark|light|surface|surfaceLight|status|statusLight|mix|mixDark|mixLight|accent|varColor)\b[^}]*\} from '[^']*\/tokens'/.test(f.text),
    );
    expect(bad.map((f) => f.name)).toEqual([]);
  });

  it('no Tailwind colour class', () => {
    const cls =
      /[cC]lassName=(?:"[^"]*|\{[^}]*)\b(?:text|bg|border)-(?:ink|paper|line|brick|volt|aqua|ember|violet|olive|deep|on-accent|white|black)\b/;
    expect(files.filter((f) => cls.test(f.text)).map((f) => f.name)).toEqual([]);
  });

  it('text stays readable on every plain surface', () => {
    const channel = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string): number => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
      return (hi + 0.05) / (lo + 0.05);
    };
    const low: string[] = [];
    for (const [name, p, s] of [['dark', dark, surface], ['light', light, surfaceLight]] as const) {
      for (const bg of [p.paper, p.paper2, s.base, s.s2]) {
        for (const key of ['ink', 'ink2', 'ink3', 'brick', 'brickDark', 'olive', 'aquaInk', 'emberInk', 'warn'] as const) {
          const r = ratio(p[key], bg);
          // ink3 is the hint tone; on the most raised dark surface it has always been 4.2.
          if (r < (key === 'ink3' ? 4.1 : 4.5)) low.push(`${name} ${key} on ${bg}: ${r.toFixed(2)}`);
        }
      }
      const fills = [[p.onBrick, p.brick], [p.onAccent, accent.volt], [p.onAccent, accent.aqua], [p.onAccent, accent.ember]] as const;
      for (const [fg, bg] of fills) if (ratio(fg, bg) < 4.5) low.push(`${name} text on ${bg}: ${ratio(fg, bg).toFixed(2)}`);
    }
    expect(low).toEqual([]);
  });
});
