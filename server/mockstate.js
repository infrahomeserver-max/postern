// What a mock remembers between calls: the records of a route that "remembers", and where a route is in its sequence of answers.
// Kept in memory only: it starts over when Postern restarts, when the owner presses "Start over", or when the route's own setup changes.
import crypto from 'node:crypto';

export const MAX_RECORDS = 5000, MAX_BYTES = 20_000_000, MAX_STATES = 300;
const states = new Map();   // mockId + '|' + routeId -> { key, records, bytes, next, idField, calls, used }
const keyOf = (m, r) => m + '|' + r;
const digest = (v) => crypto.createHash('sha1').update(JSON.stringify(v)).digest('base64');

/** The state of a route; made anew when the part of the route it was built from has changed. */
function stateOf(mockId, routeId, what, sig, make) {
  const k = keyOf(mockId, routeId) + '|' + what; const key = digest(sig); let s = states.get(k);
  if (!s || s.key !== key) { s = { key, ...make() }; if (states.size >= MAX_STATES) states.delete(states.keys().next().value); } else states.delete(k);   // the least recently used goes first
  states.set(k, s); return s;
}
export function forget(mockId, routeId) { const p = routeId ? keyOf(mockId, routeId) + '|' : mockId + '|'; for (const k of [...states.keys()]) if (k.startsWith(p)) states.delete(k); }
export function summary(mockId) {
  const out = {}; for (const [k, s] of states) { const [m, r, what] = k.split('|'); if (m !== mockId) continue; out[r] ??= {}; if (what === 'store') Object.assign(out[r], { records: s.records.length, made: s.made, idField: s.idField }); else out[r].calls = s.calls; }
  return out;
}

/* ---- answers in sequence ---- */
/** Which step answers this call. steps: [{ use, times }]; then: 'repeat' starts again after the last step, otherwise the last step stays. */
export function nextStep(mockId, route) {
  const q = route.sequence; if (!q?.enabled || !q.steps?.length) return null;
  const s = stateOf(mockId, route.id, 'seq', q, () => ({ calls: 0 })); const total = q.steps.reduce((n, x) => n + x.times, 0);
  let n = s.calls++; if (q.then === 'repeat') n %= total; let i = 0; for (; i < q.steps.length - 1; i++) { if (n < q.steps[i].times) break; n -= q.steps[i].times; }
  return { ...q.steps[i], step: i + 1 };
}

/* ---- records ---- */
export const LIST_MARK = '\uE001list\uE001';
const EACH = /\{\{#each records\}\}[\s\S]*?\{\{\/each\}\}/g;
/** The body with one mark where its records go, so the wrapper around the list can be filled in on its own. */
export const withoutRecords = (body) => { let n = 0; return String(body ?? '').replace(EACH, () => (n++ ? '' : JSON.stringify(LIST_MARK))); };
const isRec = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Where the list sits in a document: the marked array, else the first array of records. Returns a path of keys, or null. */
export function listPath(doc) {
  let found = null; const seen = (v, p, d, test) => { if (found || d > 6 || !v || typeof v !== 'object') return; if (Array.isArray(v)) { if (test(v)) found = p; return; } for (const k of Object.keys(v)) seen(v[k], [...p, k], d + 1, test); };
  seen(doc, [], 0, (a) => a.includes(LIST_MARK)); if (!found) seen(doc, [], 0, (a) => a.length > 0 && a.every(isRec)); if (!found) seen(doc, [], 0, (a) => !a.length); return found;
}
const at = (doc, p) => p.reduce((o, k) => o?.[k], doc);
/** Puts the records into the wrapper document. */
export function intoList(doc, records) { const p = listPath(doc); if (!p) return records; if (!p.length) return records; const box = at(doc, p.slice(0, -1)); box[p.at(-1)] = records; return doc; }

export const ID_FIELD = /^(?!__proto__$)[\w $.@-]{1,60}$/;
/** The field that names a record: the one chosen, else id, else the first field that ends in id. */
export function findIdField(records, wanted) {
  if (wanted) return wanted; const r = records.find(isRec); if (!r) return 'id'; const ks = Object.keys(r).filter((k) => ID_FIELD.test(k) && ['string', 'number'].includes(typeof r[k]));
  return ks.find((k) => k === 'id') || ks.find((k) => /^_?id$/i.test(k)) || ks.find((k) => /^uuid$/i.test(k)) || ks.find((k) => /(_id|Id|ID|-id)$/.test(k)) || 'id';
}
/** Opens the memory of a route. seed(): the records it starts with. */
export function openStore(mockId, route, seed) {
  return stateOf(mockId, route.id, 'store', [route.body, route.store, route.paging?.enabled ? route.paging.total : 0], () => {
    const first = route.store.start === 'empty' ? [] : seed().filter(isRec).slice(0, MAX_RECORDS); const sample = first.length ? first : seed().filter(isRec).slice(0, 5); const idField = findIdField(sample, route.store.idField);
    const s = { records: [], bytes: 0, idField, made: 0, form: idForm(sample.map((r) => r[idField])), last: 0 }; const used = new Set();
    for (const r of first) { let rec = r; if (rec[idField] === undefined || rec[idField] === null || used.has(String(rec[idField]))) rec = { ...r, [idField]: newId(s) }; used.add(String(rec[idField])); add(s, rec); }
    return s;
  });
}
/** What ids look like here, so a new one looks the same: 1, 2, 3 … or C-0012 or a UUID. */
function idForm(ids) {
  const l = ids.filter((v) => v !== undefined && v !== null); if (!l.length) return { kind: 'int' };
  if (l.every((v) => Number.isSafeInteger(v))) return { kind: 'int' };
  if (l.every((v) => /^\d{1,15}$/.test(String(v)))) return { kind: 'digits', width: String(l[0]).startsWith('0') ? String(l[0]).length : 0 };
  const m = /^(.*?\D)(\d{1,15})$/.exec(String(l[0])); if (m && l.every((v) => String(v).startsWith(m[1]) && /^\d{1,15}$/.test(String(v).slice(m[1].length)))) return { kind: 'prefix', prefix: m[1], width: m[2].length };
  if (l.every((v) => /^[0-9a-f]{32}$/i.test(String(v)))) return { kind: 'hex' };
  return { kind: 'uuid' };
}
const numberOf = (s, v) => { const f = s.form; const t = f.kind === 'prefix' ? (String(v).startsWith(f.prefix) ? String(v).slice(f.prefix.length) : '') : String(v); return /^\d{1,15}$/.test(t) ? Number(t) : 0; };
function newId(s) {
  const f = s.form; if (f.kind === 'uuid') return crypto.randomUUID(); if (f.kind === 'hex') return crypto.randomBytes(16).toString('hex');
  const n = ++s.last; return f.kind === 'int' ? n : f.kind === 'digits' ? String(n).padStart(f.width, '0') : f.prefix + String(n).padStart(f.width, '0');   // a number is never used twice, also after a delete
}
const sizeOf = (r) => JSON.stringify(r).length;
function add(s, rec) { s.records.push(rec); s.bytes += sizeOf(rec); s.last = Math.max(s.last, numberOf(s, rec[s.idField])); }

const say = (status, error) => ({ status, json: { error } });
const copyOf = (o) => JSON.parse(JSON.stringify(o));
/** One call to a route that remembers. id: undefined for the list itself. Returns { status, json?, list?, location? }. */
export function act(s, { method, id, body, query = {} }) {
  const f = s.idField; const i = id === undefined ? -1 : s.records.findIndex((r) => String(r[f]) === id); const none = () => say(404, `No record with ${f} ${id}`);
  if (id === undefined) {
    if (method === 'GET' || method === 'HEAD') { // ?city=Pune keeps the records that have this value; other words in the address are ignored
      const by = Object.entries(query).filter(([k, v]) => typeof v === 'string' && s.records.some((r) => Object.hasOwn(r, k))); return { status: 200, list: by.length ? s.records.filter((r) => by.every(([k, v]) => String(r[k] ?? '') === v)) : s.records };
    }
    if (method === 'POST') {
      if (!isRec(body)) return say(400, 'Send one record as a JSON object');
      const given = body[f]; if (given !== undefined && given !== null && given !== '') { if (typeof given === 'object') return say(400, `${f} must be text or a number`); if (s.records.some((r) => String(r[f]) === String(given))) return say(409, `A record with ${f} ${given} already exists`); }
      if (s.records.length >= MAX_RECORDS) return say(507, `This mock already remembers ${MAX_RECORDS} records. Start over to empty it.`); if (s.bytes + sizeOf(body) > MAX_BYTES) return say(507, 'The memory of this mock is full. Start over to empty it.');
      const rec = given === undefined || given === null || given === '' ? { [f]: newId(s), ...without(body, f) } : copyOf(body); add(s, rec); s.made++; return { status: 201, json: rec, location: encodeURIComponent(String(rec[f])) };
    }
    return { ...say(405, `${method} needs the id of a record at the end of the address`), allow: 'GET, HEAD, POST' };
  }
  if (method === 'GET' || method === 'HEAD') return i < 0 ? none() : { status: 200, json: s.records[i] };
  if (method === 'PUT' || method === 'PATCH') {
    if (i < 0) return none(); if (!isRec(body)) return say(400, 'Send the record as a JSON object');
    const old = s.records[i]; const rest = without(body, f); const rec = method === 'PUT' ? { [f]: old[f], ...rest } : { ...old, ...rest };   // the id of a record never changes
    const grow = sizeOf(rec) - sizeOf(old); if (s.bytes + grow > MAX_BYTES) return say(507, 'The memory of this mock is full. Start over to empty it.'); s.bytes += grow; s.records[i] = rec; return { status: 200, json: rec };
  }
  if (method === 'DELETE') { if (i < 0) return none(); s.bytes -= sizeOf(s.records[i]); s.records.splice(i, 1); return { status: 204 }; }
  return { ...say(405, `${method} is not possible on a record`), allow: 'GET, HEAD, PUT, PATCH, DELETE' };
}
const without = (o, k) => { const { [k]: _, ...rest } = copyOf(o); return rest; };
