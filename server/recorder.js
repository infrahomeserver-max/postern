// Recording a real API: the answers it gives are collected here until the person saves them as mock routes.
// Two ways in: calls sent from the Requests screen to the chosen address (note, called by http.js), and calls another program
// makes to /mock/rec/<token>/… which are passed on to the real API (recproxy.js).
// Everything stays in memory: nothing is written to disk before the person has looked at it and saved it.
import crypto from 'node:crypto';
import { httpError } from './auth.js';
import { secretName, cleanUrl, MARK } from './secrets.js';
import { soapInfo } from './mock.js';

export const MAX_CALLS = 1000, MAX_ANSWER = 5_000_000, MAX_TOTAL = 20_000_000;
const IDLE_MS = Number(process.env.POSTERN_RECORD_IDLE_MS) || 3_600_000, FORGET_MS = 24 * 3_600_000;
const byUser = new Map(), byToken = new Map();

/* ---- what is never kept ---- */
const PAGE_TOKEN = /(page|next|prev|previous|cursor|continuation|sync|start)[-_]?token$/i;                 // says where the next page starts, not who you are
const secretField = (k) => secretName(k) && !/^key$/i.test(k) && !PAGE_TOKEN.test(k);
const secretQuery = (k) => (secretName(k) && !PAGE_TOKEN.test(k)) || /^(oauth_|x-amz-)/i.test(k);
const JWT = /\beyJ[\w-]{5,}\.eyJ[\w-]{5,}\.[\w-]*/g;
/** Takes passwords, tokens and keys out of an answer. `known` are the secrets the call itself carried. Returns [text, how many]. */
export function scrubBody(text, ct = '', known = []) {
  let n = 0; let t = String(text); const fake = (k) => { n++; return 'mock-' + k; };
  for (const s of known) if (t.includes(s)) { n++; t = t.replaceAll(s, 'hidden'); }
  if (/^\s*[{["]/.test(t)) t = t.replace(/"([^"\\]{1,80})"(\s*:\s*)"((?:[^"\\]|\\.)*)"/g, (all, k, sep, v) => (v && secretField(k) ? `"${k}"${sep}"${fake(k)}"` : all));
  else if (/^\s*</.test(t)) {
    t = t.replace(/<((?:[\w.-]+:)?([\w.-]+))(\s[^<>]*)?>([^<]+)<\//g, (all, full, k, at, v) => (v.trim() && secretField(k) ? `<${full}${at || ''}>${fake(k)}</` : all))
      .replace(/(\s)((?:[\w.-]+:)?([\w.-]+))="([^"<]+)"/g, (all, sp, full, k) => (secretField(k) ? `${sp}${full}="${fake(k)}"` : all));
  } else if (/x-www-form-urlencoded/i.test(ct)) t = t.replace(/(^|&)([^=&]+)=([^&]+)/g, (all, a, k) => (secretField(k) ? `${a}${k}=${fake(k)}` : all));
  t = t.replace(JWT, () => { n++; return 'mock-token'; });
  return [t, n];
}
// Only headers a client of the mock can need. Everything else (cookies, server names, trace ids) is left out.
const KEEP_HEADER = /^(content-type|content-disposition|content-language|location|link|retry-after|allow|accept-ranges|preference-applied|x-[\w-]*(total|count|page|limit|remaining|reset|offset|cursor)[\w-]*|(ratelimit|x-ratelimit)[\w-]*)$/i;
const keptHeaders = (list) => list.filter(([k, v]) => KEEP_HEADER.test(k) && !secretName(k) && v).slice(0, 30).map(([k, v]) => [k, /^(location|link)$/i.test(k) ? String(v).split(/(?=<)/).map(cleanUrl).join('').replaceAll(MARK, 'hidden') : String(v).slice(0, 1000)]);

/** The simple values of a request body, so that two calls to one address can be told apart. Secret fields are left out. */
export function bodyFields(raw, ct = '') {
  const out = {}; const put = (k, v) => { if (Object.keys(out).length < 60 && !Object.hasOwn(out, k) && k.length <= 80 && String(v).length <= 200) out[k] = String(v); };
  const t = String(raw || '').slice(0, 262144);
  if (/^\s*[{[]/.test(t)) {
    let v; try { v = JSON.parse(raw); } catch { return { src: '', fields: {} }; }
    (function walk(o, p, d) { for (const [k, x] of Object.entries(o)) { if (secretField(k) || k.includes('.')) continue; const q = p ? `${p}.${k}` : k; if (x && typeof x === 'object') { if (d < 4) walk(x, q, d + 1); } else if (x !== null && x !== '') put(q, x); } })(v, '', 0);
    return { src: 'body', fields: out };
  }
  if (/^\s*</.test(t)) { for (const m of t.matchAll(/<(?:[\w.-]+:)?([\w.-]+)(?:\s[^<>]*)?>([^<]+)<\//g)) if (m[2].trim() && !secretField(m[1])) put(m[1], m[2]); return { src: 'xml', fields: out }; }
  if (/x-www-form-urlencoded/i.test(ct)) { for (const [k, v] of new URLSearchParams(t)) if (!secretField(k) && !k.includes('.') && v) put(k, v); return { src: 'body', fields: out }; }
  return { src: '', fields: {} };
}

/* ---- a recording ---- */
export function cleanTarget(raw) {
  let u; const text = String(raw ?? '').trim(); if (!text) throw httpError(400, 'Type the address of the real API');
  if (text.includes('{{')) throw httpError(400, 'Type the real address here, without {{…}}');
  try { u = new URL(/^[a-z][\w+.-]*:\/\//i.test(text) ? text : 'https://' + text); } catch { throw httpError(400, 'That is not a valid address. Example: https://api.example.com/v1'); }
  if (!/^https?:$/.test(u.protocol)) throw httpError(400, 'The address must start with http:// or https://');
  if (u.username || u.password) throw httpError(400, 'Leave the user name and password out of the address. Send them with your calls: they are passed on and not recorded.');
  if (/^\/mock\/rec(\/|$)/i.test(u.pathname)) throw httpError(400, 'That is the address of a recording. Type the address of the real API.');
  return u.origin + u.pathname.replace(/\/+$/, '');
}
export function start(uid, { url, verifySsl }) {
  if (byUser.has(uid)) throw httpError(409, 'There is a recording already. Save or discard it first.');
  const target = cleanTarget(url);
  const s = { uid, token: crypto.randomBytes(18).toString('base64url'), target, verifySsl: verifySsl === false ? false : undefined, on: true, why: '', started: Date.now(), last: Date.now(), entries: [], seen: new Map(), bytes: 0, full: false, n: 0 };
  byUser.set(uid, s); byToken.set(s.token, s); return s;
}
export const of = (uid) => byUser.get(uid) || null;
export const withToken = (t) => byToken.get(t) || null;
export function setOn(uid, on) { const s = of(uid); if (!s) throw httpError(404, 'There is no recording'); s.on = on; s.why = ''; s.last = Date.now(); return s; }
export function discard(uid) { const s = of(uid); if (s) { byUser.delete(uid); byToken.delete(s.token); } }
setInterval(() => { const now = Date.now(); for (const s of byUser.values()) { if (s.on && now - s.last > IDLE_MS) { s.on = false; s.why = 'idle'; } if (now - s.last > FORGET_MS) discard(s.uid); } }, Math.min(60_000, IDLE_MS)).unref();

const summary = ({ body, fields, ...e }) => e;
export const view = (s, full) => (s ? { active: true, on: s.on, why: s.why, target: s.target, path: `/mock/rec/${s.token}`, started: s.started, full: s.full, calls: s.n, kept: s.entries.filter((e) => !e.skip).length, entries: full ? s.entries : s.entries.map(summary) } : { active: false });
export const brief = (uid) => { const s = of(uid); return s ? { on: s.on, host: new URL(s.target).host, calls: s.n } : null; };

/** The part of an address after the recorded base, or null when it is another address. */
export function below(target, u) {
  const b = new URL(target); const base = b.pathname.replace(/\/+$/, '');
  if (u.origin !== b.origin || !(u.pathname === base || u.pathname.startsWith(base + '/'))) return null;
  return u.pathname.slice(base.length) || '/';
}
const secretsOf = (headers, u) => {
  const out = new Set(); const add = (v) => { const t = String(v || '').trim(); if (t.length >= 8) out.add(t); };
  for (const [k, v] of headers) if (secretName(k)) { add(v); add(String(v).replace(/^\w+\s+/, '')); const b = /^basic\s+(\S+)/i.exec(v); if (b) { try { add(Buffer.from(b[1], 'base64').toString('utf8').replace(/^[^:]*:/, '')); } catch { /* not base64 */ } } if (/^cookie$/i.test(k)) for (const c of String(v).split(';')) add(c.replace(/^[^=]*=/, '')); }
  for (const [k, v] of u.searchParams) if (secretQuery(k)) add(v);
  return [...out].sort((a, b) => b.length - a.length);
};
/** Keeps one call and its answer. a: { via, method, url (URL), headers, body, status, answer: { headers, ct, text, size, isText, truncated }, ms, error } */
export function note(uid, a) {
  const s = of(uid); if (!s || !s.on) return; const path = below(s.target, a.url); if (path === null) return;
  s.last = Date.now(); s.n++;
  if (s.entries.length >= MAX_CALLS) { s.full = true; return; }
  const reqCt = a.headers.find(([k]) => /^content-type$/i.test(k))?.[1] || ''; const raw = typeof a.body === 'string' ? a.body : Buffer.isBuffer(a.body) ? a.body.toString('utf8') : '';
  const hget = (n) => a.headers.find(([k]) => k.toLowerCase() === n)?.[1]; const soap = a.method === 'POST' && raw ? soapInfo({ get: hget }, raw) : null;
  const e = { id: s.n, t: Date.now(), via: a.via, method: a.method, path, query: [...a.url.searchParams].filter(([k]) => !secretQuery(k)).slice(0, 60).map(([k, v]) => [k, v.slice(0, 1000)]), ...(soap?.isSoap && soap.operation ? { soap: { operation: soap.operation, action: soap.action } } : {}), status: a.status || 0, ms: a.ms, times: 1, size: 0, hidden: 0, headers: [], skip: '' };
  const r = a.answer;
  if (a.error) e.skip = a.error;
  else if (!r.isText) e.skip = 'Not text (a file or picture)';
  else if (r.truncated || r.size > MAX_ANSWER) e.skip = 'Larger than 5 MB';
  else if (s.bytes + r.size > MAX_TOTAL) { e.skip = 'The recording is full (20 MB)'; s.full = true; }
  if (!e.skip) {
    const [text, n] = scrubBody(r.text, r.ct, secretsOf(a.headers, a.url)); e.body = text; e.hidden = n; e.size = r.size; e.headers = keptHeaders(r.headers); e.fields = bodyFields(raw, reqCt);
    const h = crypto.createHash('sha256').update(JSON.stringify([e.method, e.path, e.query, e.soap, e.fields, e.status, text])).digest('base64'); const old = s.seen.get(h);
    if (old) { old.times++; old.t = e.t; return; }
    s.seen.set(h, e); s.bytes += r.size;
  }
  s.entries.push(e);
}
