// In-memory RTDB for "several phones" tests: every request is judged by the REAL
// database.rules.json (read/write cascade, .validate on what is written). The rule
// expressions these nodes use mean the same in JS, except replace(): RTDB swaps every
// match, JS only the first.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type Tree = Record<string, unknown>;
type Auth = { uid: string; token: { email: string; email_verified: boolean } } | null;

const RULES = (JSON.parse(readFileSync(resolve(process.cwd(), 'database.rules.json'), 'utf8')) as { rules: Tree }).rules;

class Snap {
  constructor(private readonly v: unknown) {}
  child(k: string): Snap { return new Snap(this.v && typeof this.v === 'object' ? (this.v as Tree)[k] ?? null : null); }
  val(): unknown { return this.v ?? null; }
  exists(): boolean { return this.v !== null && this.v !== undefined; }
  isString(): boolean { return typeof this.v === 'string'; }
  hasChildren(keys: string[]): boolean { return keys.every((k) => this.child(k).exists()); }
}

/** What RTDB stores: no nulls, no empty nodes. */
function clean(v: unknown): unknown {
  if (Array.isArray(v)) return v.length > 0 ? v.map(clean) : null;
  if (v === null || typeof v !== 'object') return v ?? null;
  const kept = Object.entries(v).map(([k, x]) => [k, clean(x)] as const).filter(([, x]) => x !== null);
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

const at = (tree: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Tree)[k] : undefined), tree);

export class FakeRtdb {
  tree: Tree = {};
  auth: Auth = null;
  online = true;
  /** Requests as "METHOD path", refused ones prefixed with "!". */
  calls: string[] = [];

  get(path: string): unknown { return at(this.tree, path.split('/')); }

  /** The admin's write: no rules. */
  put(path: string, value: unknown): void { this.tree = this.with(path.split('/'), value); }

  private with(path: readonly string[], value: unknown): Tree {
    const out = structuredClone(this.tree);
    let o = out;
    for (const k of path.slice(0, -1)) {
      if (o[k] === null || typeof o[k] !== 'object') o[k] = {};
      o = o[k] as Tree;
    }
    o[path[path.length - 1]!] = clean(value);
    return (clean(out) ?? {}) as Tree;
  }

  private judge(expr: unknown, path: readonly string[], after: Tree, vars: Tree): boolean {
    if (typeof expr === 'boolean') return expr;
    if (typeof expr !== 'string') return false;
    const js = expr.replaceAll(".replace('.', ',')", ".replaceAll('.', ',')");
    const names = ['auth', 'root', 'data', 'newData', ...Object.keys(vars)];
    try {
      const fn = new Function(...names, `return (${js});`) as (...a: unknown[]) => unknown;
      return fn(this.auth, new Snap(this.tree), new Snap(at(this.tree, path)), new Snap(at(after, path)), ...Object.values(vars)) === true;
    } catch { return false; } // auth null, a missing field: RTDB refuses too
  }

  /** The rule nodes from the root down to `path`, with the $vars bound on the way. */
  private chain(path: readonly string[]): Array<{ node: Tree; path: string[]; vars: Tree }> {
    const out: Array<{ node: Tree; path: string[]; vars: Tree }> = [];
    let node: Tree | undefined = RULES;
    let vars: Tree = {};
    path.forEach((k, i) => {
      if (!node) return;
      const wild: string | undefined = Object.keys(node).find((x) => x.startsWith('$'));
      const next: Tree | undefined = (Object.hasOwn(node, k) ? node[k] : wild ? node[wild] : undefined) as Tree | undefined;
      if (!Object.hasOwn(node, k) && wild) vars = { ...vars, [wild]: k };
      node = next;
      if (node) out.push({ node, path: path.slice(0, i + 1), vars });
    });
    return out;
  }

  private valid(path: readonly string[], after: Tree): boolean {
    const v = at(after, path);
    if (v === undefined || v === null) return true;
    const own = this.chain(path);
    const last = own[own.length - 1];
    if (last && last.path.length === path.length && last.node['.validate'] !== undefined
      && !this.judge(last.node['.validate'], path, after, last.vars)) return false;
    return typeof v !== 'object' || Object.keys(v).every((k) => this.valid([...path, k], after));
  }

  private write(path: string[], value: unknown): boolean {
    const after = this.with(path, value);
    const chain = this.chain(path);
    if (!chain.some((c) => this.judge(c.node['.write'], c.path, after, c.vars))) return false;
    for (let i = 1; i < path.length; i++) {
      const c = chain.find((x) => x.path.length === i);
      if (value !== null && c?.node['.validate'] !== undefined && !this.judge(c.node['.validate'], c.path, after, c.vars)) return false;
    }
    if (!this.valid(path, after)) return false;
    this.tree = after;
    return true;
  }

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (!this.online) throw new TypeError('offline');
    const method = init?.method ?? 'GET';
    const path = url.replace('https://rtdb.test/', '').replace(/\.json.*$/, '').split('/');
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : null;
    let ok = false;
    if (method === 'GET') ok = this.chain(path).some((c) => this.judge(c.node['.read'], c.path, this.tree, c.vars));
    else if (method === 'PATCH') ok = Object.entries(body as Tree).every(([k, v]) => this.write([...path, ...k.split('/')], v));
    else ok = this.write(path, method === 'DELETE' ? null : body);
    this.calls.push(`${ok ? '' : '!'}${method} ${path.join('/')}`);
    return new Response(JSON.stringify(ok ? at(this.tree, path) ?? null : { error: 'Permission denied' }), { status: ok ? 200 : 401 });
  };
}
