// Usage counters: calls and body bytes, per day, for traffic IN (callers hitting your mocks) and OUT (requests Postern sends for you).
// Only counts, sizes, host names, mock ids, caller names and status classes are kept: never bodies, headers or URLs with paths/queries.
// Stored through the normal per-user encrypted document store; flushed every few seconds and on shutdown.
import { docs } from './db.js';

const RETAIN_DAYS = 90;
const CAP = { byMock: 200, byCaller: 100, byHost: 200 };   // callers/hosts are attacker- or server-chosen: never let a table grow without bound
const np = (o) => Object.assign(Object.create(null), o || {}); // null-prototype maps: a caller named "__proto__" is just a key
const today = () => new Date().toISOString().slice(0, 10);
const n0 = (v) => { v = Math.floor(Number(v)); return Number.isFinite(v) && v > 0 ? Math.min(v, 2 ** 40) : 0; };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

const blank = () => ({
  in: { calls: 0, errors: 0, bytesIn: 0, bytesOut: 0, byMock: np(), byCaller: np() },
  out: { calls: 0, errors: 0, bytesSent: 0, bytesRecv: 0, byHost: np() },
  blocked: 0,
});
function fromDoc(d) {
  const b = blank();
  if (!d || typeof d !== 'object') return b;
  const copy = (dst, src, fields) => { for (const f of fields) dst[f] = n0(src?.[f]); };
  copy(b.in, d.in, ['calls', 'errors', 'bytesIn', 'bytesOut']); copy(b.out, d.out, ['calls', 'errors', 'bytesSent', 'bytesRecv']); b.blocked = n0(d.blocked);
  const tab = (dst, src, fields) => { for (const [k, v] of Object.entries(src || {}).slice(0, 400)) { const row = {}; for (const f of fields) row[f] = n0(v?.[f]); dst[k] = row; } };
  tab(b.in.byMock, d.in?.byMock, ['calls', 'errors', 'bytesIn', 'bytesOut']); tab(b.in.byCaller, d.in?.byCaller, ['calls', 'bytesIn', 'bytesOut']); tab(b.out.byHost, d.out?.byHost, ['calls', 'errors', 'bytesSent', 'bytesRecv']);
  return b;
}

const cache = new Map();     // `${uid}|${day}` -> { data, dirty }
const keeps = new Map();     // uid -> boolean
const pruned = new Map();    // uid -> last prune ms

function slot(uid, day) {
  const k = uid + '|' + day; let s = cache.get(k);
  if (!s) { s = { data: fromDoc(docs.get(uid, 'usage', day)), dirty: false }; cache.set(k, s); }
  return s;
}
export function keepsUsage(uid) {
  if (!keeps.has(uid)) { const m = docs.get(uid, 'usage', 'meta'); keeps.set(uid, m ? m.keep !== false : true); }
  return keeps.get(uid);
}
export function setKeep(uid, keep) { keep = !!keep; docs.put(uid, 'usage', 'meta', { keep }); keeps.set(uid, keep); }

function row(map, key, cap, fields) {
  if (!(key in map) && Object.keys(map).length >= cap) key = 'other';
  return map[key] || (map[key] = Object.fromEntries(fields.map(f => [f, 0])));
}
const label = (s, max = 60) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) || 'unknown';

export function recordIn(uid, { mockId, caller, bytesIn = 0, bytesOut = 0, status = 200 }) {
  if (!uid || !keepsUsage(uid)) return;
  const s = slot(uid, today()); const d = s.data.in; const err = Number(status) >= 400 ? 1 : 0;
  d.calls++; d.errors += err; d.bytesIn += n0(bytesIn); d.bytesOut += n0(bytesOut);
  const m = row(d.byMock, label(mockId, 64), CAP.byMock, ['calls', 'errors', 'bytesIn', 'bytesOut']); m.calls++; m.errors += err; m.bytesIn += n0(bytesIn); m.bytesOut += n0(bytesOut);
  const c = row(d.byCaller, label(caller || 'anonymous', 40), CAP.byCaller, ['calls', 'bytesIn', 'bytesOut']); c.calls++; c.bytesIn += n0(bytesIn); c.bytesOut += n0(bytesOut);
  s.dirty = true;
}
export function recordOut(uid, { host, bytesSent = 0, bytesRecv = 0, ok = true }) {
  if (!uid || !keepsUsage(uid)) return;
  const s = slot(uid, today()); const d = s.data.out; const err = ok ? 0 : 1;
  d.calls++; d.errors += err; d.bytesSent += n0(bytesSent); d.bytesRecv += n0(bytesRecv);
  const h = row(d.byHost, label(host, 100).toLowerCase(), CAP.byHost, ['calls', 'errors', 'bytesSent', 'bytesRecv']); h.calls++; h.errors += err; h.bytesSent += n0(bytesSent); h.bytesRecv += n0(bytesRecv);
  s.dirty = true;
}
export function recordBlocked(uid) { if (!uid || !keepsUsage(uid)) return; const s = slot(uid, today()); s.data.blocked++; s.dirty = true; }

export function flush() {
  for (const [k, s] of cache) {
    if (!s.dirty) continue;
    const [uid, day] = [Number(k.split('|')[0]), k.split('|')[1]];
    try { docs.put(uid, 'usage', day, s.data); s.dirty = false; } catch (e) { console.error('usage flush failed:', e.message); }
  }
  const dayNow = today();
  for (const k of [...cache.keys()]) if (k.split('|')[1] < dayNow && !cache.get(k).dirty) cache.delete(k); // old days are read from the db on demand
}
function prune(uid) {
  const last = pruned.get(uid) || 0; if (Date.now() - last < 3600_000) return; pruned.set(uid, Date.now());
  const cutoff = new Date(Date.now() - RETAIN_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const r of docs.list(uid, 'usage', 1000)) if (isDay(r.id) && r.id < cutoff) docs.del(uid, 'usage', r.id);
}
const timer = setInterval(() => { try { flush(); } catch { /* ignore */ } }, 20_000); timer.unref();

const add = (a, b) => { for (const k of Object.keys(b)) a[k] = (a[k] || 0) + b[k]; };
function top(map, sortKey, limit = 20) {
  return Object.entries(map).map(([key, v]) => ({ key, ...v })).sort((a, b) => b[sortKey] - a[sortKey] || (a.key < b.key ? -1 : 1)).slice(0, limit);
}
/** days = 1..90 (today included). */
export function summary(uid, days = 7) {
  days = Math.min(RETAIN_DAYS, Math.max(1, Math.floor(Number(days)) || 7)); prune(uid); flush();
  const series = []; const tot = { in: { calls: 0, errors: 0, bytesIn: 0, bytesOut: 0 }, out: { calls: 0, errors: 0, bytesSent: 0, bytesRecv: 0 }, blocked: 0 };
  const byMock = np(), byCaller = np(), byHost = np();
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10); const d = slot(uid, day).data;
    series.push({ day, callsIn: d.in.calls, bytesOut: d.in.bytesOut, callsOut: d.out.calls, bytesRecv: d.out.bytesRecv });
    add(tot.in, { calls: d.in.calls, errors: d.in.errors, bytesIn: d.in.bytesIn, bytesOut: d.in.bytesOut }); add(tot.out, { calls: d.out.calls, errors: d.out.errors, bytesSent: d.out.bytesSent, bytesRecv: d.out.bytesRecv }); tot.blocked += d.blocked;
    for (const [k, v] of Object.entries(d.in.byMock)) add(byMock[k] || (byMock[k] = {}), v);
    for (const [k, v] of Object.entries(d.in.byCaller)) add(byCaller[k] || (byCaller[k] = {}), v);
    for (const [k, v] of Object.entries(d.out.byHost)) add(byHost[k] || (byHost[k] = {}), v);
  }
  return { days, keep: keepsUsage(uid), totals: tot, series, byMock: top(byMock, 'calls'), byCaller: top(byCaller, 'calls'), byHost: top(byHost, 'calls') };
}
export function clear(uid) {
  const keep = keepsUsage(uid); docs.clear(uid, 'usage');
  for (const k of [...cache.keys()]) if (k.startsWith(uid + '|')) cache.delete(k);
  docs.put(uid, 'usage', 'meta', { keep });
}
export const _test = { blank, fromDoc, cache };
