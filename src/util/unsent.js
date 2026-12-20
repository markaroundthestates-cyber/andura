// Which parts of the account hold a local write the cloud has not confirmed. The pending
// counters live in memory: an app closed offline reopened owing nothing, and a logout then
// wiped the only copy without a warning (review 12-20). Wiped with the user's data.
//
// Each entry names the page that made it. Two tabs share this list but not their stores: a tab
// sends and settles its own entries plus those it found when it opened (their data was loaded
// with it); another live tab's entry only counts as "something is unsent".
export const UNSENT_KEY = 'andura-unsent';

const PAGE = Math.random().toString(36).slice(2, 10);
/** @type {Set<string> | null} */
let _found = null;

/** @param {string | null} path @returns {string[]} entries "node#page" */
function _entries(path) {
  if (!path) return [];
  try {
    const all = JSON.parse(localStorage.getItem(UNSENT_KEY) || 'null');
    return all?.path === path && Array.isArray(all.entries) ? all.entries : [];
  } catch { return []; }
}

/** Take over what earlier pages left unsent. Once per page, when the sync starts. @param {string | null} path */
export function adoptUnsent(path) {
  if (!_found && path) _found = new Set(_entries(path));
}

/** @param {string} entry */
const _ours = (entry) => entry.endsWith(`#${PAGE}`) || !!_found?.has(entry);
/** @param {string} entry */
const _node = (entry) => entry.slice(0, entry.lastIndexOf('#'));

/** Unsent parts, any page's. @param {string | null} path @returns {string[]} */
export function unsentNodes(path) { return _entries(path).map(_node); }

/** Unsent parts this page holds the data of. @param {string | null} path @returns {string[]} */
export function ownUnsentNodes(path) {
  adoptUnsent(path); // signed in only after the sync started
  return _entries(path).filter(_ours).map(_node);
}

/** @param {string} path @param {string[]} entries */
function _write(path, entries) {
  try {
    if (entries.length > 0) localStorage.setItem(UNSENT_KEY, JSON.stringify({ path, entries }));
    else localStorage.removeItem(UNSENT_KEY);
  } catch { /* full storage: the in-memory counters still hold for this run */ }
}

/** @param {string | null} path @param {string} node */
export function markUnsent(path, node) {
  const all = _entries(path);
  const entry = `${node}#${PAGE}`;
  if (path && !all.includes(entry)) _write(path, [...all, entry]);
}

/** @param {string} path @param {string} node @param {boolean} [everyPage] the push read the storage all pages share */
export function clearUnsent(path, node, everyPage = false) {
  const all = _entries(path);
  const left = all.filter((e) => _node(e) !== node || !(everyPage || _ours(e)));
  if (left.length !== all.length) _write(path, left);
}
