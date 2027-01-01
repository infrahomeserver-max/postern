// The last versions of each mock, so an unwanted change can be taken back. One version is kept per round of editing (a pause of two minutes ends a round),
// and always when routes disappear. Access keys, sharing and the public path are never part of it: going back keeps those as they are now.
import { docs } from './db.js';

const KIND = 'mockhist', KEEP = 20, PAUSE = 120_000, MAX_BYTES = 12 * 1024 * 1024;
const last = new Map();   // mock -> time of the last change, this run
const LEAVE = ['key', 'keys', 'publicPath', 'reach', 'shared', 'requireKey', '_updated', 'id'];
export const bare = (m) => Object.fromEntries(Object.entries(m || {}).filter(([k]) => !LEAVE.includes(k)));
const label = (r) => r.name || `${r.soapOperation ? 'SOAP ' + r.soapOperation : r.method + ' ' + r.path}`;
/** What differs between two versions of a mock, in words for a list. */
export function changes(a, b) {
  const A = new Map((a?.routes || []).map((r) => [r.id, r])), B = new Map((b?.routes || []).map((r) => [r.id, r])); const out = { added: [], removed: [], changed: [], other: false };
  for (const [id, r] of B) { if (!A.has(id)) out.added.push(label(r)); else if (JSON.stringify(A.get(id)) !== JSON.stringify(r)) out.changed.push(label(r)); }
  for (const [id, r] of A) if (!B.has(id)) out.removed.push(label(r));
  const rest = (m) => JSON.stringify({ ...bare(m), routes: undefined }); out.other = rest(a) !== rest(b) || (!out.added.length && !out.removed.length && [...A.keys()].join() !== [...B.keys()].join());
  return out;
}
const read = (uid, id) => docs.get(uid, KIND, id)?.list || [];
/** Called before a mock is saved: keeps `prev` when a new round of editing starts. */
export function note(uid, id, prev, next, now = Date.now()) {
  if (!prev) return; const key = uid + ':' + id; const before = last.get(key) || 0; const a = JSON.stringify(bare(prev)); if (a === JSON.stringify(bare(next))) return;
  last.set(key, now); const list = read(uid, id); const fewer = (next.routes || []).length < (prev.routes || []).length;
  if (!fewer && now - before < PAUSE && list.length) return;
  push(uid, id, list, prev, now);
}
function push(uid, id, list, prev, now) {
  if (list[0] && JSON.stringify(list[0].doc) === JSON.stringify(bare(prev))) return;
  const all = [{ at: Math.max(now, (list[0]?.at || 0) + 1), doc: bare(prev) }, ...list].slice(0, KEEP); let size = 0; const fit = all.filter((x, i) => { size += JSON.stringify(x.doc).length; return i === 0 || size < MAX_BYTES; });
  docs.put(uid, KIND, id, { list: fit });
}
/** Keeps the version of this moment, before an older one takes its place. */
export const keep = (uid, id, now = Date.now()) => { const cur = docs.get(uid, 'mock', id); if (cur) push(uid, id, read(uid, id), cur, now); return !!cur; };
/** The versions, newest first, each with what was changed after it. */
export const versions = (uid, id) => { const cur = docs.get(uid, 'mock', id); const l = read(uid, id); return l.map((x, i) => ({ at: x.at, name: x.doc.name || '', routes: (x.doc.routes || []).length, then: changes(x.doc, i ? l[i - 1].doc : bare(cur)) })); };
export const version = (uid, id, at) => read(uid, id).find((x) => x.at === at)?.doc || null;
export const forget = (uid, id) => { last.delete(uid + ':' + id); docs.del(uid, KIND, id); };
export const forgetAll = (uid) => docs.clear(uid, KIND);
