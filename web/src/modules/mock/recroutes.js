// Turns recorded calls into mock routes: calls to one address become one route, and different answers become its examples,
// each with the condition that tells its call from the others. Pure functions: no network, no DOM.
import { makeFaker, anonymize } from './anonymize.js';

const MAX_EXAMPLES = 20, MAX_COND = 8, MAX_REPEAT = 5;
const rid = () => Math.random().toString(36).slice(2, 9);
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(s);
/** Does this part of a path look like the id of one record (17, ORD-1001, a UUID …) rather than a fixed name? */
export const isId = (s) => /^\d+$/.test(s) || /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s) || /^[0-9a-f]{16,}$/i.test(s) || isDate(s) || /^[^\s@/]+@[^\s@/]+\.\w+$/.test(s) || /^[A-Za-z]{1,6}([-_]\d{2,}|\d{3,})$/.test(s) || (/^[\w-]{20,}$/.test(s) && /\d/.test(s));
const singular = (w) => (/ies$/i.test(w) ? w.replace(/ies$/i, 'y') : /(ch|sh|ss|x)es$/i.test(w) ? w.replace(/es$/i, '') : /(ss|us|is)$/i.test(w) ? w : w.replace(/s$/i, ''));
/** "/orders/17/lines/3" → { path: "/orders/:orderId/lines/:lineId", params: { orderId: "17", lineId: "3" } } */
export function patternOf(path, group = true) {
  const params = {}; let before = ''; const out = [];
  for (const raw of String(path).split('/').filter(Boolean)) {
    const v = dec(raw); if (!group || !isId(v)) { out.push(v.includes('/') ? raw : v); before = v; continue; }
    const words = singular(before).split(/[^A-Za-z0-9]+/).filter(Boolean); let name = words.length && /^[A-Za-z]/.test(words[0]) ? words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w[0].toLowerCase() + w.slice(1))).join('') + 'Id' : 'id'; const base = name; let n = 2; while (Object.hasOwn(params, name)) name = base + n++;
    params[name] = v; out.push(':' + name); before = '';
  }
  return { path: '/' + out.join('/'), params };
}

/* ---- made-up values: one source for the whole recording, so an id in a list and the same id in an address stay the same ---- */
const NAV = /^(page|pagenumber|page_number|page_size|pagesize|per_page|perpage|limit|offset|size|count|start|top|skip|\$top|\$skip|first|last|max|rows)$/i;
const CODE = /(^|[._-])(status|state|type|sort|order|orderby|order_by|\$orderby|\$select|\$expand|\$filter|dir|direction|expand|fields|include|lang|locale|format|view|mode|version|api-version|currency)$/i;
const START = '\uE010', END = '\uE011';   // stands for {{mock.url}} until the braces of the answer are made safe
function swapper(keep) {
  const salt = 'rec' + Math.random(); const f = makeFaker(salt); const given = new Map(), taken = new Set(), more = [];
  // two different ids must never become the same one, or the mock would mix up their records
  const unique = (v, make) => {
    if (given.has(v)) return given.get(v); let out = String(make(f)); if (out === v) { given.set(v, v); return v; }   // single digits stay as they are
    for (let i = 0; taken.has(out) && i < 20; i++) { more[i] ||= makeFaker(salt + i); out = String(make(more[i])); }
    while (taken.has(out)) out += String(Math.floor(Math.random() * 10));
    taken.add(out); given.set(v, out); return out;
  };
  const keeps = new Set(keep.map((k) => k.toLowerCase()));
  const s = {
    num: (v) => { const t = String(v); if (typeof v === 'number' && !Number.isSafeInteger(Math.trunc(v))) return Number(f.num(t)); const o = /^-?\d+$/.test(t) ? unique(t, (k) => k.num(t)) : String(f.num(t)); return typeof v === 'number' ? Number(o) : o; },
    str: (v, hint) => { const t = String(v); if (t.startsWith(START)) return START + END + s.url(t.slice(2)); return /^-?\d{1,15}$/.test(t) ? s.num(t) : isId(t) && !isDate(t) ? unique(t, (k) => k.str(t, hint)) : f.str(t, hint); },
    /** a value of an address or a condition */
    cond: (name, v) => (v === '' || keeps.has(name.toLowerCase()) || keeps.has(v.toLowerCase()) || NAV.test(name) || CODE.test(name) || isDate(v) || /^(true|false|yes|no|null)$/i.test(v) || (/^\d$/.test(v)) ? v : s.str(v, name)),
    url: (rest) => { const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(rest) || [rest, rest]; return m[1].split('/').map((x) => (x && isId(dec(x)) ? encodeURIComponent(s.str(dec(x), '')) : x)).join('/') + (m[2] ? '?' + m[2].slice(1).split('&').map((p) => { const i = p.indexOf('='); return i < 0 ? p : p.slice(0, i + 1) + encodeURIComponent(s.cond(dec(p.slice(0, i)), dec(p.slice(i + 1).replace(/\+/g, ' ')))); }).join('&') : '') + (m[3] || ''); },
  };
  return s;
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The recorded API's own address inside an answer → a mark that later becomes the address of the mock. */
const linkMarker = (target) => { const a = reEsc(target), b = reEsc(target.replaceAll('/', '\\/')); const re = new RegExp(`(?:${a}|${b})(?=$|[\\s/?#"'<>&,;)\\\\])`, 'g'); return (t) => { let n = 0; const out = t.replace(re, () => { n++; return START + END; }); return [out, n]; }; };
const plain = (t) => t.replaceAll('{{', '{{$open}}').replaceAll(START + END, '{{mock.url}}');   // braces of the real answer must not be read as placeholders

/* ---- which answer belongs to which call ---- */
const NOISE = /^(_|_?ts|time|timestamp|nonce|cb|cachebuster|cache|rand|random|request_?id|correlation_?id)$/i;
const varies = (reqs, get) => new Set(reqs.map((r) => String(get(r)))).size > 1;
/** Finds the conditions that tell these calls apart. Returns [{ src, name }]. */
function discriminators(reqs) {
  const out = []; const names = (k) => [...new Set(reqs.flatMap((r) => Object.keys(r[k])))];
  for (const n of names('params')) if (varies(reqs, (r) => r.params[n])) out.push({ src: 'param', name: n, get: (r) => r.params[n] });
  for (const n of names('query')) if (!NOISE.test(n) && varies(reqs, (r) => r.query[n])) out.push({ src: 'query', name: n, get: (r) => r.query[n] });
  const key = (r) => JSON.stringify(out.map((c) => c.get(r) ?? null));
  const full = new Set(reqs.map((r) => key(r) + JSON.stringify(r.fields))).size; let left = names('fields').filter((n) => !NOISE.test(n.split('.').pop()) && varies(reqs, (r) => r.fields[n]) && !reqs.some((r) => /^\d{4}-\d{2}-\d{2}T|^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(r.fields[n] || '')));
  while (left.length && out.length < MAX_COND) {   // from the body only what is needed: the field that splits the calls best, then the next
    const now = new Set(reqs.map(key)).size; if (now >= full) break;
    const best = left.map((n) => [n, new Set(reqs.map((r) => key(r) + '\u0000' + (r.fields[n] ?? ''))).size]).sort((a, b) => b[1] - a[1])[0]; if (best[1] <= now) break;
    const n = best[0]; out.push({ src: reqs[0].src || 'body', name: n, get: (r) => r.fields[n] }); left = left.filter((x) => x !== n);
  }
  return out.slice(0, MAX_COND);
}

const cmpPath = (a, b) => { const x = a.split('/'), y = b.split('/'); for (let i = 0; i < Math.min(x.length, y.length); i++) { const p = x[i].startsWith(':'), q = y[i].startsWith(':'); if (p !== q) return p ? 1 : -1; } return 0; };

/** entries: what GET /api/record?full=1 gives. opts: { target, group, swap, keep: [], links }.
 *  Returns { items: [{ key, route, calls, answers, left, hidden, links, real: [], problem }], skipped: [entries] } */
export function routesFromRecording(entries, { target, group = true, swap = true, keep = [], links = true } = {}) {
  const groups = new Map();
  for (const e of [...entries].sort((a, b) => a.id - b.id)) {
    if (e.skip) continue;
    const { path, params } = patternOf(e.path, group); const key = [e.method, path, e.soap?.operation || '', e.soap?.action || ''].join(' ');
    const query = {}; for (const [k, v] of e.query) if (!Object.hasOwn(query, k)) query[k] = v;
    const r = { params, query, fields: e.fields?.fields || {}, src: e.fields?.src || '', e };
    if (!groups.has(key)) groups.set(key, { key, method: e.method, path, soap: e.soap, reqs: [] }); groups.get(key).reqs.push(r);
  }
  const sw = swap ? swapper(keep) : null; const mark = links && target ? linkMarker(target) : (t) => [t, 0]; const bodies = new Map();
  const bodyOf = (e) => { // every answer goes through the same faker, in the order it was recorded
    if (bodies.has(e)) return bodies.get(e);
    let [text, n] = mark(e.body || ''); let real = [], problem = '';
    if (sw && text.trim()) { try { const a = anonymize(text, { faker: sw, all: true, keep: [...keep, START + END] }); text = a.output; real = a.leaks.filter((x) => !x.includes(START)); } catch { problem = 'Its values could not be replaced, because it is neither JSON nor XML'; } }
    const o = { body: plain(text), links: n, real, problem }; bodies.set(e, o); return o;
  };
  for (const g of groups.values()) for (const r of g.reqs) bodyOf(r.e);
  const headersOf = (e) => (e.headers || []).map(([k, v]) => { const loc = /^(location|link)$/i.test(k); let t = loc ? mark(v)[0] : v; if (sw && loc) t = t.replace(/(\uE010\uE011)([^>\s]*)/g, (all, m, rest) => m + sw.url(rest)).replace(/^\/[^\s]*/, (x) => sw.url(x)); return { key: k, value: plain(t), enabled: true }; });
  const items = [];
  for (const g of groups.values()) {
    const conds = discriminators(g.reqs); const sig = (r) => JSON.stringify(conds.map((c) => c.get(r) ?? null));
    const bySig = new Map(); for (const r of g.reqs) { if (!bySig.has(sig(r))) bySig.set(sig(r), []); bySig.get(sig(r)).push(r); }
    const def = g.reqs.find((r) => r.e.status >= 200 && r.e.status < 300) || g.reqs[0]; const same = (a, b) => a.e.status === b.e.status && a.e.body === b.e.body;
    const scenarios = []; const used = new Set(['data', 'default']); let left = 0;
    const name = (n) => { const b = n.slice(0, 54) || 'Example'; let x = b, i = 2; while (used.has(x.toLowerCase())) x = `${b} ${i++}`; used.add(x.toLowerCase()); return x; };
    const add = (r, label, when) => { if (scenarios.length >= MAX_EXAMPLES) { left++; return; } const b = bodyOf(r.e); scenarios.push({ id: rid(), name: name(label + (r.e.status >= 400 ? `${label ? ' · ' : ''}${r.e.status}` : '')), status: r.e.status, headers: headersOf(r.e), body: b.body, delay: 0, when }); };
    for (const list of bySig.values()) {
      const first = list.includes(def) ? def : list[0]; const when = conds.map((c) => { const v = c.get(first); return v === undefined || v === '' ? { src: c.src, name: c.name, op: 'missing', value: '' } : { src: c.src, name: c.name, op: 'equals', value: (sw ? sw.cond(c.name, v) : v).slice(0, 200) }; });
      const label = when.map((w) => (w.op === 'missing' ? `no ${w.name}` : `${w.name} ${w.value}`)).join(', ');
      if (first !== def && !same(first, def)) add(first, label, when);
      // the same call answered differently later (a job that was pending, then done): kept to be chosen by hand
      const others = []; for (const r of list) if (r !== first && !same(r, first) && !others.some((o) => same(o, r))) others.push(r);
      others.slice(0, MAX_REPEAT).forEach((r) => add(r, label ? `${label}, later answer` : 'Later answer', [])); left += Math.max(0, others.length - MAX_REPEAT);
    }
    const d = bodyOf(def.e); const all = [...new Set(g.reqs.map((r) => bodies.get(r.e)))];
    const route = { id: rid(), enabled: true, method: g.method, path: g.path, name: '', ...(g.soap ? { soapOperation: g.soap.operation, soapAction: g.soap.action || '' } : {}), status: def.e.status, headers: headersOf(def.e), body: d.body, delay: 0, ...(scenarios.length ? { scenarios } : {}) };
    items.push({ key: g.key, route, calls: g.reqs.reduce((n, r) => n + (r.e.times || 1), 0), answers: scenarios.length + 1, left, hidden: g.reqs.reduce((n, r) => n + (r.e.hidden || 0), 0), links: all.reduce((n, b) => n + b.links, 0), real: [...new Set(all.flatMap((b) => b.real))], problem: all.find((b) => b.problem)?.problem || '' });
  }
  items.sort((a, b) => cmpPath(a.route.path, b.route.path));   // fixed names before :ids, so /orders/latest is not taken by /orders/:orderId
  return { items, skipped: entries.filter((e) => e.skip) };
}
/** A first name for the mock, from the address: https://api.example.com/v1 → "example.com (recorded)" */
export const nameFor = (target) => { try { return `${new URL(target).hostname.replace(/^(www|api)\./, '')} (recorded)`; } catch { return 'Recorded API'; } };
const sameRoute = (a, b) => a.method === b.method && a.path === b.path && (a.soapOperation || '') === (b.soapOperation || '') && (a.soapAction || '') === (b.soapAction || '');
/** Adds recorded routes to a mock. A route for the same address is replaced in place; the others go in where a broader route above cannot take their calls. */
export function addToMock(routes = [], fresh = []) {
  const out = [...routes]; let replaced = 0;
  for (const r of fresh) {
    const at = out.findIndex((x) => sameRoute(x, r)); if (at >= 0) { out[at] = { ...r, id: out[at].id, name: out[at].name || r.name }; replaced++; continue; }
    const before = out.findIndex((x) => x.path.includes('*') || (x.path.split('/').length === r.path.split('/').length && cmpPath(r.path, x.path) < 0)); if (before >= 0) out.splice(before, 0, r); else out.push(r);
  }
  return { routes: out, replaced };
}
