// Request filters of a mock route. Nothing here knows any particular service: a filter is "a query parameter name" plus what to do with its value.
//   param row : only these values / required (otherwise an example or a 400) and "put the value in these fields of the answer"
//   range row : a start parameter and an end parameter; the listed date fields in the answer fall inside that range
// A mock cannot look anything up, so this makes believable data that fits the request; it is not a database.

const MAXROWS = 30, MAXLIST = 50;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const list = (a) => (Array.isArray(a) ? a : []).map((x) => str(x, 120)).filter(Boolean).slice(0, MAXLIST);

export function cleanFilters(f) {
  if (!Array.isArray(f)) return [];
  const out = [];
  for (const r of f.slice(0, MAXROWS)) {
    if (!r || typeof r !== 'object') continue;
    const id = str(r.id, 40) || String(out.length + 1);
    if (r.kind === 'range') { const start = str(r.start, 120), end = str(r.end, 120); if (start || end) out.push({ id, kind: 'range', start, end, fields: list(r.fields) }); }
    else { const param = str(r.param, 120); if (param) out.push({ id, kind: 'param', param, only: list(r.only), required: r.required === true, otherwise: str(r.otherwise, 60), echo: list(r.echo) }); }
  }
  return out;
}

const one = (query, k) => { let v = query?.[k]; if (Array.isArray(v)) v = v[0]; return v === undefined || v === null ? '' : String(v); };
const safe = (v) => String(v).replace(/[{}\r\n]/g, '').slice(0, 80);   // shown back in a message: never let it be read as a template

/* ---- dates and timestamps: 2026-12-15, 2026-12-15T09:30:00Z, 2026-12-15T00:00:00.000-06:00, microseconds too ---- */
const TS = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const offMinutes = (o) => { const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(o || ''); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0; };
/** A "+" in a query string arrives as a space ("…00:00:00+05:30" -> "…00:00:00 05:30"): put it back. */
const fixPlus = (v) => String(v ?? '').trim().replace(/(\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?) (\d{2}:?\d{2})$/, '$1+$2');
/** edge: for a date without a time, 'start' = 00:00:00.000 and 'end' = 23:59:59.999 of that day. Returns null when it is not a real date. */
export function parseTs(raw, edge = 'start') {
  const m = TS.exec(fixPlus(raw)); if (!m) return null;
  const Y = +m[1], Mo = +m[2], D = +m[3]; const probe = new Date(Date.UTC(Y, Mo - 1, D)); if (probe.getUTCMonth() !== Mo - 1 || probe.getUTCDate() !== D) return null;
  const hasTime = m[4] !== undefined; const hh = hasTime ? +m[4] : edge === 'end' ? 23 : 0, mi = hasTime ? +m[5] : edge === 'end' ? 59 : 0, ss = hasTime ? +(m[6] || 0) : edge === 'end' ? 59 : 0;
  if (hh > 23 || mi > 59 || ss > 59) return null;
  const ms = hasTime ? Math.floor(Number('0.' + (m[7] || '0')) * 1000) : edge === 'end' ? 999 : 0;
  const offMin = m[8] && m[8].toUpperCase() !== 'Z' ? offMinutes(m[8]) : 0;
  return { ms: Date.UTC(Y, Mo - 1, D, hh, mi, ss, ms) - offMin * 60000, offMin, off: m[8] || '' };
}
const FMT = /^(\d{4}-\d{2}-\d{2})(?:([T ])(\d{2}:\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?(Z|[+-]\d{2}:?\d{2})?$/i;
const p2 = (n) => String(n).padStart(2, '0');
/** A new moment written like the old value: same separator, seconds, number of decimals (milliseconds, microseconds) and time zone. */
export function formatLike(orig, ms, fallbackOffMin, rnd, forceOff = '') {
  const m = FMT.exec(String(orig ?? '').trim());
  const sep = m?.[2] || 'T', hasTime = m ? m[2] !== undefined : true, hasSec = m ? m[4] !== undefined : true, dec = m ? (m[5] ? m[5].length : 0) : 3;
  const off = forceOff || (m ? (m[6] ?? '') : (fallbackOffMin ? `${fallbackOffMin < 0 ? '-' : '+'}${p2(Math.floor(Math.abs(fallbackOffMin) / 60))}:${p2(Math.abs(fallbackOffMin) % 60)}` : 'Z'));
  const d = new Date(ms + (off ? (off.toUpperCase() === 'Z' ? 0 : offMinutes(off)) : fallbackOffMin || 0) * 60000);
  const date = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
  if (!hasTime) return date;
  const ms3 = String(d.getUTCMilliseconds()).padStart(3, '0'); let frac = '';
  if (hasSec && dec) { frac = dec <= 3 ? ms3.slice(0, dec) : ms3 + Array.from({ length: dec - 3 }, () => Math.floor(rnd() * 10)).join(''); frac = (m?.[5] !== undefined && /,/.test(String(orig)) ? ',' : '.') + frac; }
  return `${date}${sep}${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}${hasSec ? ':' + p2(d.getUTCSeconds()) : ''}${frac}${off}`;
}

/** The range a "range" row asks for in this request, or {error} when a value is not a date, or null when the request has no range parameters. */
function rangeOf(row, query) {
  const a = one(query, row.start), b = one(query, row.end); if (!a && !b) return null;
  const s = a ? parseTs(a, 'start') : null, e = b ? parseTs(b, 'end') : null;
  if (a && !s) return { error: `${row.start} must be a date or a timestamp, for example 2026-12-15 or 2026-12-15T00:00:00.000-06:00 (got "${safe(a)}")` };
  if (b && !e) return { error: `${row.end} must be a date or a timestamp, for example 2026-12-15 or 2026-12-15T23:59:59.999-06:00 (got "${safe(b)}")` };
  const from = s || { ms: e.ms - 86400000 + 1, offMin: e.offMin }, to = e || { ms: s.ms + 86400000 - 1, offMin: s.offMin };
  if (to.ms < from.ms) return { error: `${row.end} is before ${row.start}` };
  return { from: from.ms, to: to.ms, offMin: (s || e).offMin, off: (s || e).off };   // off: the time zone the caller wrote, so the dates read like the request
}

/** Check a request against the rows. Returns null when it is fine, or { message, otherwise } (otherwise = name of the example to answer with, '' = a 400). */
export function checkFilters(rows, query) {
  for (const r of rows || []) {
    if (r.kind === 'range') { const g = rangeOf(r, query); if (g?.error) return { message: g.error, otherwise: '' }; continue; }
    const v = one(query, r.param).trim();
    if (!v) { if (r.required) return { message: `${safe(r.param)} is required`, otherwise: r.otherwise }; continue; }
    if (r.only?.length && !r.only.includes(v)) return { message: `"${safe(v)}" is not an allowed value for ${safe(r.param)}. Allowed: ${r.only.join(', ')}`, otherwise: r.otherwise };
  }
  return null;
}

/* ---- small seeded random source, so the same request gives the same dates ---- */
function seeded(text) {
  let h = 1779033703 ^ text.length; for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const local = (f) => String(f).replace(/^.*[:.]/, '');
const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlLeaf = (name) => new RegExp(`(<(?:[\\w.-]+:)?${esc(name)}(?:\\s[^<>]*)?>)([^<>]*)(</(?:[\\w.-]+:)?${esc(name)}>)`, 'g');
const jsonVal = (name) => new RegExp(`("${esc(name)}"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|-?\\d[\\d.eE+-]*|true|false|null)`, 'g');
/** Replace the value of every field with this name; fn(oldText) gives the new text. */
function setField(body, mode, name, fn) {
  if (mode === 'xml') return body.replace(xmlLeaf(name), (_, a, v, c) => a + xmlEsc(fn(v.trim())) + c);
  if (mode === 'json') return body.replace(jsonVal(name), (_, k, v) => { const old = v.startsWith('"') ? v.slice(1, -1) : v; const nv = fn(old); return k + (v.startsWith('"') || !/^-?\d+(\.\d+)?$/.test(nv) ? JSON.stringify(nv) : nv); });
  return body;
}

/** Make the answer fit the request: echo values into fields and put dates inside the requested range. */
export function applyFilters(body, rows, query, mode, seed) {
  if (!rows?.length || !mode) return body; let out = body;
  for (const r of rows) {
    if (r.kind === 'range') {
      const g = rangeOf(r, query); if (!g || g.error) continue;
      for (const f of r.fields || []) {
        const rnd = seeded(`${seed}:${f}:${g.from}:${g.to}`);
        out = setField(out, mode, local(f), (old) => formatLike(old, g.from + Math.floor(rnd() * (g.to - g.from + 1)), g.offMin, rnd, g.off));
      }
    } else if (r.echo?.length) {
      const v = one(query, r.param); if (!v) continue;
      for (const f of r.echo) out = setField(out, mode, local(f), () => v);
    }
  }
  return out;
}
