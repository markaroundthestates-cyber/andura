// Which parts of the account hold a local write the cloud has not confirmed. The pending
// counters live in memory: an app closed offline reopened owing nothing, and a logout then
// wiped the only copy without a warning (review 12-20). Wiped with the user's data.
//
// Every entry is a receipt "node#page.number", never used twice: a push settles the receipts it
// carried and no others. Two tabs share this list but not their stores, so a tab sends for its
// own receipts only; another tab's just counts as "something is unsent". Whoever takes another
// page's receipt over reissues it as its own: that page then no longer finds it, and its next
// write gets a new one.
export const UNSENT_KEY = 'andura-unsent';

const PAGE = Math.random().toString(36).slice(2, 10);
let _count = 0;
/** This page's receipt per node that no push has carried yet. @type {Map<string, string>} */
const _open = new Map();
let _adopted = false;

/** @param {string | null} path @returns {string[]} */
function _entries(path) {
  if (!path) return [];
  try {
    const all = JSON.parse(localStorage.getItem(UNSENT_KEY) || 'null');
    return all?.path === path && Array.isArray(all.entries) ? all.entries : [];
  } catch { return []; }
}

/** @param {string} path @param {string[]} entries */
function _write(path, entries) {
  try {
    if (entries.length > 0) localStorage.setItem(UNSENT_KEY, JSON.stringify({ path, entries }));
    else localStorage.removeItem(UNSENT_KEY);
  } catch { /* full storage: the in-memory counters still hold for this run */ }
}

/** @param {string} entry */
const _mine = (entry) => entry.includes(`#${PAGE}.`);
/** @param {string} entry */
const _node = (entry) => entry.slice(0, entry.lastIndexOf('#'));
/** @param {string} node */
const _issue = (node) => `${node}#${PAGE}.${++_count}`;

/** Take over what earlier pages left unsent. Once per page, when its data loads. @param {string | null} path */
export function adoptUnsent(path) {
  if (_adopted || !path) return;
  _adopted = true;
  const all = _entries(path);
  if (all.some((e) => !_mine(e))) _write(path, all.map((e) => (_mine(e) ? e : _issue(_node(e)))));
}

/** Unsent parts, any page's. @param {string | null} path @returns {string[]} */
export function unsentNodes(path) { return _entries(path).map(_node); }

/** Unsent parts this page holds the data of. @param {string | null} path @returns {string[]} */
export function ownUnsentNodes(path) {
  adoptUnsent(path); // signed in only after the sync started
  return _entries(path).filter(_mine).map(_node);
}

/** @param {string | null} path @param {string} node */
export function markUnsent(path, node) {
  if (!path) return;
  const all = _entries(path);
  const open = _open.get(node);
  if (open && all.includes(open)) return;
  const next = _issue(node);
  _open.set(node, next);
  // The new receipt covers this page's older ones: whatever is sent next holds those writes too.
  _write(path, [...all.filter((e) => _node(e) !== node || !_mine(e)), next]);
}

/** The receipts a push of `node` carries, read together with its data; a later write gets a new one.
 *  @param {string} path @param {string} node
 *  @param {boolean} [everyPage] the push reads the storage all pages share @returns {string[]} */
export function takeUnsent(path, node, everyPage = false) {
  _open.delete(node);
  const all = _entries(path);
  const foreign = (/** @type {string} */ e) => _node(e) === node && !_mine(e);
  if (!everyPage || !all.some(foreign)) return all.filter((e) => _node(e) === node && _mine(e));
  const taken = all.map((e) => (foreign(e) ? _issue(node) : e));
  _write(path, taken);
  return taken.filter((e) => _node(e) === node);
}

/** @param {string} path @param {string[]} carried */
export function settleUnsent(path, carried) {
  if (carried.length > 0) _write(path, _entries(path).filter((e) => !carried.includes(e)));
}
