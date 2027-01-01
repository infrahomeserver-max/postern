// Mock servers: public, unguessable-URL endpoints that answer from routes the owner defines.
//   <origin>/mock/<mockId>/<path>
import express, { Router } from 'express';
import crypto from 'node:crypto';
import { docs, db } from './db.js';
import { httpError } from './auth.js';
import { cleanPublicPath, cleanSystem, cleanLabel, cleanCaller } from './netutil.js';
import * as usage from './usage.js';
import { EventEmitter } from 'node:events';
/** Emits 'call' for every request that reached a mock: { uid, mockId, ip, scope, caller, verified, status, t }. Used for the live activity indicator. */
export const calls = new EventEmitter(); calls.setMaxListeners(20);

const LOG_MAX = 100, LOG_SIZES = [100, 250, 500, 1000], LOG_ALL = 30_000;   // calls kept for one mock (Settings → Mock sharing), and for all mocks together
const logLimits = new Map(); let logSeq = 0, logTotal = 0;
const RATE = 200; export const RATES = [200, 1000, 5000, 0];   // calls a second for one mock; 0 = no limit. Callers from the internet always have 200.
const callLimits = new Map();
function callLimit(uid) { const c = callLimits.get(uid); if (c && Date.now() - c.at < 2000) return c.v; const n = docs.get(uid, 'settings', 'mocks')?.rate; const v = RATES.includes(n) ? n : RATE; if (callLimits.size > 500) callLimits.clear(); callLimits.set(uid, { v, at: Date.now() }); return v; }
function logLimit(uid) { const c = logLimits.get(uid); if (c && Date.now() - c.at < 2000) return c.v; const n = docs.get(uid, 'settings', 'mocks')?.logMax; const v = LOG_SIZES.includes(n) ? n : LOG_MAX; if (logLimits.size > 500) logLimits.clear(); logLimits.set(uid, { at: Date.now(), v }); return v; }
const logs = new Map();      // mockId -> [entries]
const cache = new Map();     // mockId -> { at, hit }
const rate = new Map();      // mockId -> { sec, n }

function lookup(id) {
  const c = cache.get(id);
  if (c && Date.now() - c.at < 1500) return c.hit;
  const hit = /^[\w-]{8,64}$/.test(id) ? docs.getAny('mock', id) : null;
  cache.set(id, { at: Date.now(), hit });
  if (cache.size > 2000) cache.clear();
  return hit;
}


/* ---- public paths: an optional friendly address per mock, e.g. acme/mock/orders (instance-wide unique) ---- */
const pathIndex = new Map(); // publicPath -> { uid, id }
export function refreshIndex(uid) {
  cache.clear(); // an edited mock answers with its new routes at once
  for (const [k, v] of pathIndex) if (v.uid === uid) pathIndex.delete(k);
  for (const m of docs.list(uid, 'mock')) { if (m.publicPath) pathIndex.set(m.publicPath, { uid, id: m.id }); }
}
export function rebuildIndex() { pathIndex.clear(); for (const u of db.prepare('SELECT id FROM users').all()) refreshIndex(Number(u.id)); }
export const pathOwner = (p) => pathIndex.get(p) || null;
/** Longest-prefix match of the request path against public paths. Returns { uid, id, rest[] } or null. */
export function findByPath(segments) {
  const lower = segments.map(x => x.toLowerCase());
  for (let k = Math.min(lower.length, 6); k >= 1; k--) {
    const hit = pathIndex.get(lower.slice(0, k).join('/'));
    if (hit) return { ...hit, rest: segments.slice(k) };
  }
  return null;
}
/** Validate and normalise the sharing-related fields of a mock document. Throws httpError(400/409). */
export function checkMockDoc(data, uid, id, { onConflict = 'fail' } = {}) {
  const out = { ...data };
  try {
    out.publicPath = cleanPublicPath(data.publicPath);
    out.system = cleanSystem(data.system);
    if (data.keys !== undefined) {
      if (!Array.isArray(data.keys) || data.keys.length > 20) throw new Error('At most 20 keys per mock');
      const seen = new Set();
      out.keys = data.keys.map((k) => {
        const label = cleanLabel(k?.label); if (seen.has(label.toLowerCase())) throw new Error('Key labels must be unique');
        seen.add(label.toLowerCase());
        if (typeof k.key !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(k.key)) throw new Error('Keys must be 16-128 characters (letters, numbers, - _)');
        return { label, key: k.key };
      });
    }
  } catch (e) { throw httpError(400, e.message); }
  if (data.routes !== undefined) {
    if (!Array.isArray(data.routes)) throw httpError(400, 'routes must be a list');
    out.routes = data.routes.map((rt) => cleanRoute(rt));
  }
  if (data.wsdl !== undefined) { if (typeof data.wsdl !== 'string' || data.wsdl.length > 2 * 1024 * 1024) throw httpError(400, 'The WSDL of a mock is text of at most 2 MB'); if (!data.wsdl) delete out.wsdl; }
  if (data.folder !== undefined) out.folder = String(data.folder ?? '').trim().slice(0, 60);          // the folder the mock is listed under in the side panel
  if (data.folderIcon !== undefined) out.folderIcon = /^[a-z]{2,12}$/.test(String(data.folderIcon)) ? String(data.folderIcon) : '';
  out.reach = reachOf(data); out.shared = out.reach !== 'me';   // 'shared' is kept for older clients; 'reach' is the real setting
  if (out.publicPath) {
    const o = pathIndex.get(out.publicPath);
    if (o && !(o.uid === uid && o.id === id)) { if (onConflict === 'drop') out.publicPath = ''; else throw httpError(409, 'That public path is already used by another mock'); }
  }
  return out;
}

/* ---- scenarios, request conditions and paging (0.1.11) ----
   A route's own status/headers/body is its default answer ("Data"). Extra scenarios (No data, 429, 500, ...) can be chosen
   per call, by a condition on the request, or as the route's active scenario. Paging repeats {{#each records}}...{{/each}}. */
const WHEN_SRC = ['query', 'header', 'body', 'xml', 'param'], WHEN_OP = ['equals', 'not', 'contains', 'exists', 'missing'];
export const PAGE_MAX = 10000, OUT_MAX = 50_000_000;   // records per call, and characters per answer
const clampInt = (v, lo, hi, d) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/* ---- field rules (0.2.21): what the sample's fields should look like; checked in the web app, kept with the route ---- */
const RULE_TYPES = ['text', 'integer', 'decimal', 'boolean', 'date', 'datetime'];
function cleanSchema(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.fields) || !s.fields.length) return null;
  if (s.fields.length > 500) throw httpError(400, 'At most 500 field rules per route');
  const len = (v) => (v === null || v === undefined || v === '' ? null : clampInt(v, 0, 100000, 0));
  return {
    v: 1, kind: s.kind === 'xml' ? 'xml' : 'json', list: s.list && typeof s.list === 'object' ? { name: String(s.list.name || '').slice(0, 80), path: String(s.list.path || '').slice(0, 300) } : null,
    fields: s.fields.map((f) => ({
      id: String(f?.id ?? '').slice(0, 300), path: String(f?.path ?? '').slice(0, 300), key: String(f?.key ?? '').slice(0, 120), group: String(f?.group ?? '').slice(0, 40),
      type: RULE_TYPES.includes(f?.type) ? f.type : '', quoted: f?.quoted === true, required: f?.required === true, nullable: f?.nullable === true, min: len(f?.min), max: len(f?.max),
    })).filter((f) => f.path),
  };
}
const bodyOf = (b, name) => { const t = String(b ?? ''); if (t.length > 5_000_000) throw httpError(400, `The body of the example “${name}” is larger than 5 MB`); return t; };   // refused, never cut
function cleanRoute(rt) {
  if (!rt || typeof rt !== 'object' || Array.isArray(rt)) throw httpError(400, 'Every route must be an object');
  const out = { ...rt };
  if (rt.scenarios !== undefined) {
    if (!Array.isArray(rt.scenarios) || rt.scenarios.length > 20) throw httpError(400, 'At most 20 scenarios per route');
    const names = new Set();
    out.scenarios = rt.scenarios.map((sc) => {
      const name = String(sc?.name ?? '').trim().slice(0, 60); if (!name) throw httpError(400, 'Every example needs a name');
      if (names.has(name.toLowerCase())) throw httpError(400, 'Example names must be unique within a route'); names.add(name.toLowerCase());
      const when = Array.isArray(sc.when) ? sc.when.slice(0, 8).filter((c) => c && WHEN_SRC.includes(c.src) && WHEN_OP.includes(c.op) && String(c.name || '').trim())
        .map((c) => ({ src: c.src, name: String(c.name).trim().slice(0, 80), op: c.op, value: String(c.value ?? '').slice(0, 200) })) : [];
      return { id: String(sc.id || name).slice(0, 40), name, status: clampInt(sc.status, 100, 599, 200), headers: Array.isArray(sc.headers) ? sc.headers.slice(0, 30) : [],
        body: bodyOf(sc.body, name), delay: clampInt(sc.delay, 0, 10000, 0), empty: sc.empty === true, when, fault: cleanFault(sc.fault) };
    });
  }
  if (rt.schema !== undefined) { const sc = cleanSchema(rt.schema); if (sc) out.schema = sc; else delete out.schema; }
  if (rt.filters !== undefined) { const fl = cleanFilters(rt.filters); if (fl.length) out.filters = fl; else delete out.filters; }
  if (rt.echo !== undefined) { if (rt.echo === true) out.echo = true; else delete out.echo; }   // answers with the request itself for a while; the body stays saved
  if (rt.fault !== undefined) { const f = cleanFault(rt.fault); if (f) out.fault = f; else delete out.fault; }
  if (rt.store !== undefined) { if (rt.store) out.store = cleanStore(rt.store); else delete out.store; }
  if (rt.sequence !== undefined) { if (rt.sequence) out.sequence = cleanSequence(rt.sequence); else delete out.sequence; }
  if (rt.repeatable !== undefined) out.repeatable = rt.repeatable === true;
  if (rt.activeScenario !== undefined) out.activeScenario = String(rt.activeScenario || '').slice(0, 60);
  if (rt.paging !== undefined && rt.paging !== null) {
    const g = rt.paging; out.paging = { enabled: g.enabled === true, style: g.style === 'page' ? 'page' : 'offset', total: clampInt(g.total, 0, 100000, 100), size: clampInt(g.size, 1, PAGE_MAX, 100) };
  }
  return out;
}
const FAULTS = ['drop', 'cut', 'slow', 'hang', 'garbage'];
const cleanFault = (v) => (FAULTS.includes(v) ? v : '');
/** A route that remembers records: { enabled, idField, start: 'body' | 'empty' }. */
const cleanStore = (s) => { const idField = String(s?.idField ?? '').trim(); if (idField && !ID_FIELD.test(idField)) throw httpError(400, 'The id field must be a plain field name'); return { enabled: s?.enabled === true, idField, start: s?.start === 'empty' ? 'empty' : 'body' }; };
const cleanSequence = (q) => ({ enabled: q?.enabled === true, then: q?.then === 'repeat' ? 'repeat' : 'last', steps: (Array.isArray(q?.steps) ? q.steps : []).slice(0, 50).map((x) => ({ use: String(x?.use ?? '').slice(0, 40), times: clampInt(x?.times, 1, 1000, 1) })) });
const sameCI = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
function whenOk(sc, ctx, rawBody) {
  if (!sc.when?.length) return false;
  return sc.when.every((c) => {
    let v;
    if (c.src === 'query') v = ctx.query?.[c.name]; else if (c.src === 'header') v = ctx.headers?.[c.name.toLowerCase()];
    else if (c.src === 'body') v = path(ctx.body, c.name); else if (c.src === 'xml') v = xmlTag(rawBody, c.name); else v = ctx.params?.[c.name];
    if (Array.isArray(v)) v = v[0];
    const has = v !== undefined && v !== null && v !== '';
    if (c.op === 'exists') return has; if (c.op === 'missing') return !has;
    const sv = has ? String(typeof v === 'object' ? JSON.stringify(v) : v) : '';
    if (c.op === 'equals') return has && sameCI(sv, c.value); if (c.op === 'not') return !has || !sameCI(sv, c.value);
    return has && sv.toLowerCase().includes(c.value.toLowerCase());
  });
}
/** Pick which answer a route gives: per-call override, then request conditions, then the sequence, then the active scenario, else the default. */
function pickScenario(rt, req, ctx, rawBody, mockId) {
  const list = rt.scenarios || [];
  const asked = String(req.query?.mockExample || req.query?.mockScenario || req.get('x-mock-example') || req.get('x-mock-scenario') || '').trim();
  if (asked) { const f = list.find((x) => sameCI(x.name, asked) || x.id === asked); if (f) return f; if (sameCI(asked, 'default') || sameCI(asked, 'data')) return null; }
  const byWhen = list.find((x) => whenOk(x, ctx, rawBody)); if (byWhen) return byWhen;
  const step = nextStep(mockId, rt); if (step) return list.find((x) => x.id === step.use) || null;
  if (rt.activeScenario) { const f = list.find((x) => sameCI(x.name, rt.activeScenario) || x.id === rt.activeScenario); if (f) return f; }
  return null;
}
/** Work out which slice of the records this call asks for. */
function pageOf(rt, req) {
  const g = rt.paging; if (!g?.enabled) return null;
  const q = req.query || {}; const num = (...ks) => { for (const k of ks) { const n = Math.trunc(Number(Array.isArray(q[k]) ? q[k][0] : q[k])); if (q[k] !== undefined && Number.isFinite(n) && n >= 0) return n; } return null; };
  const size = Math.min(PAGE_MAX, Math.max(1, num('limit', 'pageSize', 'page_size', 'per_page', 'count', '$top') ?? g.size));
  const offset = g.style === 'page' ? Math.max(0, ((num('page', 'pageNumber') ?? 1) - 1)) * size : (num('offset', 'start', '$skip') ?? 0);
  const count = Math.max(0, Math.min(size, g.total - offset));
  return { offset, limit: size, total: g.total, count, number: Math.floor(offset / size) + 1, hasMore: offset + count < g.total, nextOffset: offset + count, pages: Math.ceil(g.total / size) };
}
const EACH = /\{\{#each records\}\}([\s\S]*?)\{\{\/each\}\}/g;
const clampStatus = (v) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 100 && n <= 599 ? n : null; };

/* ---- route matching: /users/:id, /files/*, exact paths; method ANY matches everything ---- */
const segs = (p) => String(p).split('?')[0].split('/').filter(Boolean);
function match(pattern, path) {
  const ps = segs(pattern), xs = segs(path), params = {};
  for (let i = 0; i < ps.length; i++) {
    if (ps[i] === '*') { params['*'] = xs.slice(i).join('/'); return params; }
    if (xs[i] === undefined) return null;
    if (ps[i].startsWith(':')) { try { params[ps[i].slice(1)] = decodeURIComponent(xs[i]); } catch { params[ps[i].slice(1)] = xs[i]; } }
    else if (ps[i] !== xs[i]) return null;
  }
  return xs.length === ps.length ? params : null;
}

/* ---- SOAP: find the operation (first element inside Body) and SOAPAction without a full XML parse.
   Bounded manual scan of the first 64 KB: no backtracking regexes, so hostile bodies can't cause slowdowns, and no entity expansion. ---- */
const E11 = 'http://schemas.xmlsoap.org/soap/envelope/', E12 = 'http://www.w3.org/2003/05/soap-envelope';
export function soapInfo(req, raw) {
  const head = raw.slice(0, 65536);
  const ct = req.get('content-type') || '';
  const hdrAct = req.get('soapaction'); const ctAct = /action\s*=\s*"?([^";]*)"?/i.exec(ct);
  const action = (hdrAct != null ? hdrAct : ctAct ? ctAct[1] : '').replace(/^"|"$/g, '').trim();
  const version = head.includes(E12) ? '1.2' : head.includes(E11) ? '1.1' : /soap\+xml/i.test(ct) ? '1.2' : '1.1';
  let operation = '';
  const bm = /<(?:[\w.-]+:)?Body[\s>/]/.exec(head);
  if (bm) {
    let i = head.indexOf('>', bm.index) + 1;
    for (let guard = 0; guard < 50 && i > 0 && i < head.length; guard++) {
      while (i < head.length && /\s/.test(head[i])) i++;
      if (head.startsWith('<!--', i)) { const e = head.indexOf('-->', i + 4); if (e < 0) break; i = e + 3; continue; }
      if (head.startsWith('<?', i)) { const e = head.indexOf('?>', i + 2); if (e < 0) break; i = e + 2; continue; }
      const m = /^<(?:[\w.-]+:)?([\w.-]+)/.exec(head.slice(i, i + 200)); if (m) operation = m[1]; break;
    }
  }
  const isSoap = !!bm || hdrAct != null || /soap/i.test(ct) || head.includes(E11) || head.includes(E12);
  return { action, operation, version, isSoap };
}
const xmlTag = (raw, name) => { if (!/^[\w.-]{1,64}$/.test(name)) return undefined; const m = new RegExp('<(?:[\\w.-]+:)?' + name.replace(/\./g, '\\.') + '(?:\\s[^>]*)?>([^<]*)<').exec(raw.slice(0, 262144)); return m ? m[1] : undefined; };
const soapFault = (v, msg) => v === '1.2'
  ? `<?xml version="1.0"?>\n<soap:Envelope xmlns:soap="${E12}"><soap:Body><soap:Fault><soap:Code><soap:Value>soap:Sender</soap:Value></soap:Code><soap:Reason><soap:Text xml:lang="en">${msg}</soap:Text></soap:Reason></soap:Fault></soap:Body></soap:Envelope>`
  : `<?xml version="1.0"?>\n<soap:Envelope xmlns:soap="${E11}"><soap:Body><soap:Fault><faultcode>soap:Client</faultcode><faultstring>${msg}</faultstring></soap:Fault></soap:Body></soap:Envelope>`;
const escXml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---- templating: {{params.id}} {{query.q}} {{headers.x-foo}} {{body.user.name}} {{$guid}} ... ---- */
import { nextStep, openStore, act, withoutRecords, listPath, intoList, LIST_MARK, forget, summary, ID_FIELD, MAX_RECORDS } from './mockstate.js';
import { seeded, dynamic, cryptoRand, callerDates, DATE_STOP } from './fakedata.js';
import { cleanFilters, checkFilters, applyFilters } from './mockfilters.js';
export { seeded };
/** Follows a.b.0.c. Only values the object really holds: never JavaScript's own (constructor, toString, …). */
function path(obj, p) { return p.split('.').reduce((o, k) => (o != null && Object.hasOwn(Object(o), k) ? o[k] : undefined), obj); }
/** Decodes a Bearer token that looks like a JWT so it can be shown and echoed. It is only DECODED: the signature is never checked, so nothing here proves the token is genuine. */
export function decodeJwt(auth) {
  const m = /^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]*)$/i.exec(String(auth || '').trim());
  if (!m) return { present: false };
  try {
    const dec = (x) => { const o = JSON.parse(Buffer.from(x, 'base64url').toString('utf8')); if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('not an object'); return o; };
    const header = dec(m[1]), claims = dec(m[2]), now = Math.floor(Date.now() / 1000);
    const out = { present: true, valid: true, verified: false, note: 'Decoded only. The signature is not checked.', signed: m[3].length > 0, header, claims };
    if (typeof claims.exp === 'number') { out.expired = claims.exp < now; out.expiresIn = claims.exp - now; }
    if (typeof claims.nbf === 'number') out.notYetValid = claims.nbf > now;
    return out;
  } catch { return { present: true, valid: false, verified: false, note: 'Looks like a bearer token but is not a readable JWT.' }; }
}
const NUL = '\uE000'; // a ~null=N token that came up empty: becomes null (JSON) or nothing (XML, text)
function render(tpl, ctx, mode) { // mode: 'json' | 'xml' | falsy — keeps bodies valid when values contain quotes / markup
  const out = String(tpl ?? '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, k) => {
    let v = k.startsWith('$') ? dynamic(callerDates(k, ctx.query), ctx.__rnd, ctx.__n, ctx.__base) : /(^|\.)__/.test(k) ? undefined : path(ctx, k);
    if (v === null && k.startsWith('$')) return NUL;
    if (v === undefined || v === null) return '';
    if (k === 'echo' && typeof v === 'object') { const j = JSON.stringify(v, null, 2); return mode === 'xml' ? escXml(j) : j; } // the whole request as JSON: use it alone as the body
    if (typeof v === 'object') v = JSON.stringify(v);
    v = String(v).replace(/\u0000/g, '');
    if (mode === 'json') return JSON.stringify(v).slice(1, -1);
    if (mode === 'xml') return k.startsWith('xml.') ? v : escXml(v); // xml.* values are copied from the request as-is (already escaped)
    return v;
  });
  if (!out.includes(NUL)) return out;
  return (mode === 'json' ? out.replace(/"\uE000"/g, 'null').replace(/([:[,]\s*)\uE000(?=\s*[,}\]])/g, '$1null') : out).replace(/\uE000/g, '');
}
/** Fills a body: {{#each records}}…{{/each}} is repeated for this page (its own random source per record, so a repeatable route gives the same record n every time), then the rest is rendered once. */
const tooBig = () => Object.assign(new Error(`This answer would be larger than ${OUT_MAX / 1e6} MB. Ask for fewer records (limit), or lower Total records or Default page size of the route.`), { tooBig: true });
function renderBody(tpl, ctx, mode, page, seedBase) {
  const chunks = [];
  const withRecords = String(tpl ?? '').replace(EACH, (all, inner, at, whole) => {
    let out = ''; const lineBefore = at === 0 || whole[at - 1] === '\n';
    if (page) for (let i = 0; i < page.count; i++) {
      const n = page.offset + i + 1; const first = i === 0, last = i === page.count - 1;
      const rec = inner.replace(/\{\{@(index|n|comma|first|last)(?::(\d+))?\}\}/g, (__, name, w) => (name === 'index' ? String(n - 1) : name === 'n' ? String(n).padStart(Number(w) || 0, '0') : name === 'comma' ? (last ? '' : ',') : name === 'first' ? String(first) : String(last)));
      let one = render(rec, { ...ctx, __n: n - 1, __rnd: seedBase ? seeded(`${seedBase}:${n}`) : cryptoRand }, mode);
      if (one.includes(DATE_STOP)) { out = out.replace(/,\s*$/, '\n').replace(/^\n$/, ''); break; }   // a no-repeat date rule ran out of dates: the list ends here
      if ((i === 0 ? lineBefore : out.endsWith('\n')) && one.startsWith('\n')) one = one.slice(1);   // the loop's own line breaks must not add an empty line between records
      out += one; if (out.length > OUT_MAX) throw tooBig();
    }
    if (whole[at + all.length] === '\n' && out.endsWith('\n')) out = out.slice(0, -1);
    chunks.push(out); return `\u0000${chunks.length - 1}\u0000`;
  });
  const done = render(withRecords, { ...ctx, __rnd: seedBase ? seeded(`${seedBase}:body`) : cryptoRand }, mode);
  return done.replace(/\u0000(\d+)\u0000/g, (_, i) => chunks[Number(i)] ?? '');
}

const SENSITIVE = new Set(['authorization', 'cookie', 'x-mock-key', 'proxy-authorization']);
const dropLog = (id) => { logTotal -= logs.get(id)?.length || 0; logs.delete(id); };
function record(id, e, max) {
  const l = logs.get(id) || []; l.unshift({ n: ++logSeq, ...e }); logTotal++; if (l.length > max) { logTotal -= l.length - max; l.length = max; } logs.delete(id); logs.set(id, l);   // the mock called last stands last
  while (logs.size > 1 && (logs.size > 2000 || logTotal > LOG_ALL)) dropLog(logs.keys().next().value);
}

/* ---------------- public endpoint ---------------- */
export const rawBody = express.raw({ type: () => true, limit: '1mb' });
export const mockRouter = Router();
mockRouter.use(rawBody);

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();
/** How far a mock may be reached: 'me' (this computer), 'network' (people on your network) or 'internet' (anyone, with a key).
    Mocks saved before 0.1.10 only have "shared": shared became 'network', and shared with a key required became 'internet' (which still needs the server to be set to Internet). */
export const reachOf = (m) => (m?.reach === 'me' || m?.reach === 'network' || m?.reach === 'internet' ? m.reach : m?.shared === true ? (m.requireKey === true ? 'internet' : 'network') : 'me');
const keyList = (mock) => {
  const l = [];
  if (Array.isArray(mock.keys)) for (const k of mock.keys) if (k && typeof k.key === 'string' && k.key) l.push({ label: String(k.label || 'key'), key: k.key });
  if (typeof mock.key === 'string' && mock.key) l.push({ label: 'default', key: mock.key });
  return l;
};
const keyFails = new Map(); // ip -> { n, until }: slows down key guessing from one address
const failedKey = (ip) => { const f = keyFails.get(ip); const n = (f && f.until > Date.now() ? f.n : 0) + 1; keyFails.set(ip, { n, until: Date.now() + 60_000 }); if (keyFails.size > 5000) keyFails.clear(); };
const lockedOut = (ip) => { const f = keyFails.get(ip); return !!f && f.n >= 20 && f.until > Date.now(); };
const maskPath = (p) => p.replace(/([?&]mockKey=)[^&]*/gi, '$1••••');
const gone = (res, quiet) => res.status(404).json({ error: quiet ? 'Not found' : 'Mock server not found or disabled' }); // quiet: identical to an unknown address, so shared/unshared can't be told apart

/* ---- a route that remembers (0.2.50) ---- */
const remembers = (rt) => rt.store?.enabled === true && !/^\s*</.test(rt.body || '') && !rt.soapOperation && !rt.soapAction;
const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Another route written for exactly this address (no :name in it) keeps answering: /customers/export beside /customers. */
const isExact = (routes, method, sub) => (routes || []).some((r) => r.enabled !== false && !r.store?.enabled && (r.method === 'ANY' || r.method === method) && !/[:*]/.test(r.path || '') && segs(r.path).join('/') === segs(sub).join('/'));
function remember(mock, route, req, ctx, id) {
  ctx = { ...ctx, __base: `${mock.id}:${route.id}` }; const rnd = route.repeatable === true ? `${mock.id}:${route.id}` : '';
  const seed = () => { // the records of the route's own body, made up once
    const total = route.paging?.enabled ? Math.min(MAX_RECORDS, route.paging.total) : 0; const page = { offset: 0, limit: total, total, count: total, number: 1, hasMore: false, nextOffset: total, pages: 1 };
    let doc; try { doc = JSON.parse(renderBody(route.body, { ...ctx, page }, 'json', page, rnd)); } catch { return []; } const p = listPath(doc); return p ? p.reduce((o, k) => o[k], doc).filter((x) => x !== LIST_MARK) : Array.isArray(doc) ? doc : [];
  };
  const s = openStore(mock.id, route, seed); let body = ctx.body; if (typeof body === 'string' && /^\s*[{[]/.test(body)) { try { body = JSON.parse(body); } catch { /* answered with 400 */ } }
  const r = act(s, { method: req.method, id, body, query: req.query }); if (!r.list) return { ...r, text: r.json === undefined ? '' : JSON.stringify(r.json, null, 2) };
  const g = route.paging?.enabled ? route.paging : { style: req.query.page !== undefined ? 'page' : 'offset', size: PAGE_MAX }; const page = pageOf({ paging: { ...g, enabled: true, total: r.list.length } }, req); const rows = r.list.slice(page.offset, page.offset + page.count);
  let doc = rows; try { const w = JSON.parse(renderBody(withoutRecords(route.body), { ...ctx, page }, 'json', null, rnd)); if (listPath(w)) doc = intoList(w, rows); } catch { /* the body is not a list in a wrapper: the plain list answers */ }
  return { status: Number(route.status) || 200, text: JSON.stringify(doc, null, 2) };
}
/* ---- simulated faults: what a bad network or a broken server does to the caller ---- */
const HANG_MS = Number(process.env.POSTERN_HANG_MS) || 120_000, SLOW_MS = Number(process.env.POSTERN_SLOW_MS) || 10_000; let hanging = 0;
function breakAnswer(kind, req, res, status, out) {
  const sock = req.socket; const buf = Buffer.from(req.method === 'HEAD' ? '' : out);
  if (kind === 'hang' && hanging < 200) { hanging++; const t = setTimeout(() => sock.destroy(), HANG_MS); t.unref(); res.on('close', () => { clearTimeout(t); hanging--; }); return; }
  if (kind === 'drop' || kind === 'hang') { sock.destroy(); return; }
  if (kind === 'garbage') { sock.end('\u0000\u0001 not http \r\n\r\n'); return; }
  res.status(status).set({ 'Cache-Control': 'no-store, no-transform', 'Content-Length': String(buf.length) });   // no-transform: sent as it is, not compressed
  if (kind === 'cut') { res.write(buf.subarray(0, Math.floor(buf.length / 2)), () => setTimeout(() => sock.destroy(), 30)); return; }
  const parts = Math.min(20, Math.max(1, buf.length)); let i = 0; const step = Math.ceil(buf.length / parts);
  const tick = () => { if (res.destroyed) return; if (i >= buf.length) { res.end(); return; } res.write(buf.subarray(i, i + step)); i += step; setTimeout(tick, SLOW_MS / parts); }; tick();
}

/** Serve one request for a mock. scope: 'app' (the main app port, as before), 'local', 'lan' or 'internet' (public listener). */
export async function serveMock(req, res, { id, rest, ip, scope = 'app', quiet = false, mac = null }) {
  const t0 = Date.now();
  // Responses are user-authored content served from our origin: neutralise anything active.
  res.set({ 'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const found = lookup(id);
  const mock = found?.doc;
  if (!mock || mock.enabled === false) return gone(res, quiet);
  // Remote callers only ever see mocks that were explicitly shared; anything else looks exactly like "not found".
  const reach = reachOf(mock);
  if ((scope === 'lan' || scope === 'internet') && reach === 'me') return gone(res, quiet);
  if (scope === 'internet' && (reach !== 'internet' || !mock.requireKey)) return gone(res, quiet);

  const sec = Math.floor(t0 / 1000); const r = rate.get(id) || { sec, n: 0 };
  if (r.sec !== sec) { r.sec = sec; r.n = 0; } r.n++; rate.set(id, r);
  const most = scope === 'internet' ? RATE : callLimit(found.uid); if (most && r.n > most) return res.status(429).json({ error: `Mock rate limit (${most} req/s) exceeded` });

  if (mock.cors !== false) {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS',
      'Access-Control-Allow-Headers': req.get('access-control-request-headers') || '*', 'Access-Control-Max-Age': '600' });
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  const inBytes = Buffer.isBuffer(req.body) ? req.body.length : 0;
  const deny = (status, error) => { usage.recordIn(found.uid, { mockId: id, caller: null, bytesIn: inBytes, bytesOut: 40, status }); return res.status(status).json({ error }); };
  let caller = null, verified = false;
  if (mock.requireKey) {
    if (lockedOut(ip + '|' + id)) return deny(429, 'Too many wrong keys from this address. Try again in a minute.');
    const keys = keyList(mock); const given = sha(req.get('x-mock-key') || req.query.mockKey || '');
    let hit = null; for (const k of keys) if (crypto.timingSafeEqual(given, sha(k.key)) && !hit) hit = k; // check every key: no early exit
    if (!hit) { failedKey(ip + '|' + id); return deny(401, keys.length ? 'Missing or invalid X-Mock-Key' : 'This mock requires a key but none is set'); }
    caller = hit.label; verified = true;
  } else caller = cleanCaller(req.get('x-mock-caller') || '');

  const sub = '/' + (rest ? [].concat(rest).join('/') : '');
  if (mock.wsdl && req.method === 'GET' && sub === '/' && Object.keys(req.query).some((k) => k.toLowerCase() === 'wsdl')) {   // a SOAP client asks the service itself for its description
    const me = `${req.protocol}://${req.get('host')}${req.originalUrl.split('?')[0]}`; const text = mock.wsdl.replace(/(<(?:[\w.-]+:)?address\b[^>]*?\blocation\s*=\s*)("[^"]*"|'[^']*')/gi, (x, a) => `${a}"${me.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`);
    usage.recordIn(found.uid, { mockId: id, caller, bytesIn: inBytes, bytesOut: Buffer.byteLength(text), status: 200 }); return res.status(200).set({ 'Content-Type': 'text/xml; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }).send(text);
  }
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  let body = rawBody;
  if (/json/i.test(req.get('content-type') || '')) { try { body = JSON.parse(rawBody); } catch { /* keep string */ } }
  else if (/x-www-form-urlencoded/i.test(req.get('content-type') || '')) body = Object.fromEntries(new URLSearchParams(rawBody));

  const soap = req.method === 'POST' ? soapInfo(req, rawBody) : { action: '', operation: '', version: '1.1', isSoap: false };
  let route = null, params = {};
  // a route that remembers takes every call to its address and to one record below it, whatever its own method is and wherever it stands in the list
  let recordId; for (const rt of mock.routes || []) { if (rt.enabled === false || !remembers(rt)) continue; const m = match(rt.path || '/', sub); if (m) { route = rt; params = m; break; } const cut = sub.replace(/\/+$/, '').lastIndexOf('/'); const up = cut >= 0 ? match(rt.path || '/', sub.slice(0, cut) || '/') : null; if (up && !isExact(mock.routes, req.method, sub)) { route = rt; params = up; recordId = plain(sub.replace(/\/+$/, '').slice(cut + 1)); break; } }
  if (!route) for (const rt of mock.routes || []) {
    if (rt.enabled === false) continue;
    if (rt.method && rt.method !== 'ANY' && rt.method !== req.method) continue;
    if (rt.soapOperation || rt.soapAction) { // SOAP route: match by operation element name and/or SOAPAction
      if (!soap.isSoap) continue;
      if (rt.soapOperation && rt.soapOperation !== soap.operation) continue;
      if (rt.soapAction && soap.action && rt.soapAction !== soap.action) continue;
    }
    if (remembers(rt)) continue;
    const m = match(rt.path || '/', sub); if (m) { route = rt; params = m; break; }
  }
  const ctx = { params, query: req.query, headers: Object.fromEntries(Object.entries(req.headers)), body, method: req.method, path: sub,
    soap: { operation: soap.operation, action: soap.action, version: soap.version },
    xml: new Proxy({}, { get: (_, k) => typeof k === 'string' ? xmlTag(rawBody, k) : undefined }) };
  { const all = segs(req.originalUrl), n = rest ? [].concat(rest).filter(Boolean).length : 0; ctx.mock = { url: `${req.protocol}://${req.get('host')}/${all.slice(0, all.length - n).join('/')}` }; }   // {{mock.url}}: the address this mock was called at
  ctx.jwt = decodeJwt(req.get('authorization'));
  ctx.echo = { method: req.method, path: sub, query: req.query, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, SENSITIVE.has(k) && k !== 'authorization' ? '••••' : v])), body, jwt: ctx.jwt };
  const unmatchedSoap = !route && soap.isSoap;
  let scenario = null, page = null, kept = null;
  if (route) {
    scenario = pickScenario(route, req, ctx, rawBody, mock.id); page = pageOf(route, req);
    if (remembers(route) && !scenario && !route.echo) kept = remember(mock, route, req, { ...ctx, params }, recordId);
    if (page) { ctx.page = page; if (!scenario && !kept && page.count === 0) scenario = (route.scenarios || []).find((x) => x.empty) || null; }
  }
  let forced = null;   // a request that breaks a request filter (value not allowed, missing, not a date)
  if (route?.filters?.length) { const bad = checkFilters(route.filters, req.query); if (bad) { const sc = (route.scenarios || []).find((x) => sameCI(x.name, bad.otherwise)); if (sc) scenario = sc; else forced = { status: 400, headers: [{ key: 'Content-Type', value: 'application/json' }], body: JSON.stringify({ error: bad.message }), delay: 0 }; } }
  if (route?.echo === true) { scenario = null; page = null; forced = { status: 200, headers: [{ key: 'Content-Type', value: 'application/json' }], body: '{{echo}}', delay: 0 }; }
  if (kept && !forced) forced = { status: kept.status, headers: [{ key: 'Content-Type', value: 'application/json' }, ...(route.headers || []).filter((h) => !/^content-type$/i.test(h.key)), ...(kept.location ? [{ key: 'Location', value: ctx.mock.url + encodeURI(sub.replace(/\/+$/, '')) + '/' + kept.location }] : []), ...(kept.allow ? [{ key: 'Allow', value: kept.allow }] : [])], delay: route.delay };
  const resp = forced ? forced : scenario ? { ...route, ...scenario } : route || (unmatchedSoap ? { status: 500, headers: [{ key: 'Content-Type', value: soap.version === '1.2' ? 'application/soap+xml; charset=utf-8' : 'text/xml; charset=utf-8' }], body: soapFault(soap.version, `No mock operation matches ${soap.operation ? escXml(soap.operation) : 'this request'}`) } : mock.fallback || { status: 404, body: '{"error":"No mock route matches {{method}} {{path}}"}' });
  if (page && Number(req.query?.limit) > PAGE_MAX) res.set('X-Mock-Note', `At most ${PAGE_MAX} records per call`);
  const status = clampStatus(req.query?.mockStatus ?? req.get('x-mock-status')) ?? Math.min(599, Math.max(100, Number(resp.status) || 200));
  const bodyText = resp.body ?? '';
  ctx.__base = `${mock.id}:${route?.id || ''}`;
  const seedBase = route?.repeatable === true ? `${mock.id}:${route.id}` : '';

  const callDelay = Number(req.query?.mockDelay ?? req.get('x-mock-delay'));
  const delay = Number.isFinite(callDelay) && callDelay >= 0 ? callDelay : Number(resp.delay) || 0;
  if (delay) await new Promise(r => setTimeout(r, Math.min(Math.max(delay, 0), 10000)));
  let hasCt = false;
  for (const h of resp.headers || []) {
    if (!h.key || h.enabled === false || /[\r\n]/.test(h.key + h.value)) continue;
    if (/^(content-length|transfer-encoding|connection|set-cookie|content-security-policy)$/i.test(h.key)) continue;
    if (h.key.toLowerCase() === 'content-type') hasCt = true;
    try { res.set(h.key, render(h.value, ctx, false)); } catch { /* invalid header value */ }
  }
  const mode = /^\s*</.test(bodyText) ? 'xml' : /^\s*[{[]/.test(bodyText) ? 'json' : false;
  if (!hasCt) res.type(mode === 'json' ? 'application/json; charset=utf-8' : mode === 'xml' ? 'text/xml; charset=utf-8' : 'text/plain; charset=utf-8');
  let out; try { out = kept && forced && forced.body === undefined ? kept.text : renderBody(bodyText, ctx, mode, page, seedBase); if (out.length > OUT_MAX) throw tooBig(); } catch (e) { if (!e.tooBig && !e.badDate) throw e; const code = e.badDate ? 400 : 500; record(id, { t: t0, method: req.method, path: maskPath(sub), status: code, ms: Date.now() - t0, route: route?.id || null, matched: !!route, headers: {}, body: '', ip, caller: caller || null, error: e.message }); return res.status(code).type('json').send(JSON.stringify({ error: e.message })); }
  const fault = route?.echo ? '' : cleanFault((scenario || (route || {})).fault);
  if (route?.filters?.length && !forced) out = applyFilters(out, route.filters, req.query, mode, `${mock.id}:${route.id}`);
  if (fault) breakAnswer(fault, req, res, status, out); else res.status(status).send(req.method === 'HEAD' ? undefined : out);
  const outBytes = req.method === 'HEAD' || ['drop', 'hang'].includes(fault) ? 0 : Buffer.byteLength(out);

  const hdr = {}; for (const [k, v] of Object.entries(req.headers)) hdr[k] = SENSITIVE.has(k) ? '••••' : String(v).slice(0, 300);
  const entry = { t: t0, method: req.method, path: maskPath(sub + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '')), status, ms: Date.now() - t0, route: route?.id || null, scenario: scenario?.name || null, fault: fault || undefined, matched: !!route, headers: hdr, jwt: ctx.jwt.present ? ctx.jwt : undefined, body: rawBody.slice(0, 2000), ip, mac: mac || null, scope, caller, verified, bytesIn: inBytes, bytesOut: outBytes };
  record(id, entry, logLimit(found.uid));
  usage.recordIn(found.uid, { mockId: id, caller: caller || ip, bytesIn: inBytes, bytesOut: outBytes, status });
  calls.emit('call', { t: Date.now(), method: req.method, path: maskPath(sub), uid: found.uid, mockId: id, ip, scope, caller: caller || null, verified: !!verified, status });
}

mockRouter.all(['/:id', '/:id/*rest'], (req, res) => serveMock(req, res, { id: req.params.id, rest: req.params.rest, ip: req.ip, scope: 'app' }));

/* ---------------- owner API (authenticated) ---------------- */
export const mockApi = Router();
// the log and the keys belong to the account that answers at this address, not to another account that saved an item with the same id
const owned = (req) => { const m = docs.get(req.user.id, 'mock', req.params.id); if (!m || docs.getAny('mock', req.params.id)?.uid !== req.user.id) throw httpError(404, 'Mock not found'); return m; };
/** The whole log, newest first; with ?after=<n> only what came after entry n, and how many there are, so a long log is not sent again and again. */
mockApi.get('/:id/logs', (req, res) => { owned(req); const l = logs.get(req.params.id) || []; if (req.query.after === undefined) return res.json(l); const after = Number(req.query.after) || 0; return res.json({ count: l.length, max: logLimit(req.user.id), items: l.filter((e) => e.n > after) }); });
/** What the mock remembers now: { routeId: { records, made, idField, calls } }. Deleting it starts over. */
mockApi.get('/:id/memory', (req, res) => { owned(req); res.json(summary(req.params.id)); });
mockApi.delete('/:id/memory', (req, res) => { owned(req); forget(req.params.id, typeof req.query.route === 'string' ? req.query.route.slice(0, 60) : ''); res.json({ ok: true }); });
mockApi.delete('/:id/logs', (req, res) => { owned(req); dropLog(req.params.id); res.json({ ok: true }); });
mockApi.post('/:id/keys', (req, res) => {
  const m = owned(req); let label; try { label = cleanLabel(req.body?.label); } catch (e) { throw httpError(400, e.message); }
  const keys = Array.isArray(m.keys) ? m.keys : [];
  if (keys.length >= 20) throw httpError(400, 'At most 20 keys per mock');
  if (keys.some(k => k.label.toLowerCase() === label.toLowerCase())) throw httpError(409, 'A key with that label already exists');
  const key = crypto.randomBytes(18).toString('base64url'); const { _updated, id, ...rest } = m;
  const v = docs.put(req.user.id, 'mock', id, { ...rest, keys: [...keys, { label, key }] }); cache.delete(id); res.json({ label, key, _was: _updated, _updated: v });
});
mockApi.delete('/:id/keys/:label', (req, res) => {
  const m = owned(req); const keys = (Array.isArray(m.keys) ? m.keys : []).filter(k => k.label !== req.params.label); const { _updated, id, ...rest } = m;
  const v = docs.put(req.user.id, 'mock', id, { ...rest, keys }); cache.delete(id); res.json({ ok: true, _was: _updated, _updated: v });
});
mockApi.post('/:id/rotate-key', (req, res) => {
  const m = owned(req); const { _updated, id, ...rest } = m; const key = crypto.randomBytes(18).toString('base64url');
  const v = docs.put(req.user.id, 'mock', id, { ...rest, key }); cache.delete(id); res.json({ key, _was: _updated, _updated: v });
});
