// Turns a real JSON/XML response into a mock body TEMPLATE: same structure, typed fake values, and the repeating
// part (rows) wrapped in {{#each records}} … {{/each}} so a mock can return 250 records a page at a time.
// Pure functions, no network, no DOM: the real sample never leaves the page.
//
//   analyse(text)                    -> { kind, fields, lists, listIndex, tree }
//   build(analysis, choices, opts)   -> { body, fields, stats, warnings, list }
//   compareShapes(mockBody, realText)-> { missing, extra }
import { dynamic, seeded, turnValue } from '../../../../server/fakedata.js';
import { inferType } from './rules.js';
import { dateOptsOf, effectiveDate } from './datelearn.js';

export const TYPES = [
  ['keep', 'Keep as is'], ['name', 'Full name'], ['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email'], ['phone', 'Phone'],
  ['company', 'Company'], ['city', 'City'], ['date', 'Date'], ['amount', 'Amount'], ['int', 'Whole number'], ['pattern', 'ID pattern'], ['guid', 'Unique ID (GUID)'], ['code', 'Short code'], ['pick', 'One of the sample values'], ['text', 'Words'],
];
const WORDS = 'Account Balance Billing Budget Client Contract Coverage Credit Customer Delivery Department Expense Invoice Ledger Payment Payroll Period Policy Product Project Purchase Receipt Region Report Review Service Shipment Standard Supplier Support Transfer Vendor Warehouse Annual Approved Central Corporate Current Domestic General Global Internal Monthly National Primary Regional Revised Scheduled Special'.split(' ');
const TEXT_TOKEN = `{{$pick ${Array.from({ length: 8 }, (_, i) => `${WORDS[(i * 7) % WORDS.length]} ${WORDS[(i * 11 + 3) % WORDS.length]}`).join('|')}}}`;

/* ---------------- XML tree ---------------- */
export function parseXml(src) {
  const decl = /^\s*<\?xml[^>]*\?>\s*/.exec(src)?.[0] || '';
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s<>]+)\s*>|<([^\s/<>!?]+)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  const root = { name: '#root', attrs: '', kids: [], text: '' }; const stack = [root]; let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) { if (stack.length > 1) stack.pop(); }
    else if (m[3] !== undefined) { const n = { name: m[3], attrs: m[4] || '', kids: [], text: '', self: m[5] === '/' }; top.kids.push(n); if (!n.self) stack.push(n); }
    else if (m[6] !== undefined && !/^\s*$/.test(m[6])) top.text += m[6].trim();
  }
  if (root.kids[0]) twins(root.kids[0]); return { decl, root: root.kids[0] || null };
}
const local = (n) => String(n).replace(/^.*:/, '');
// Siblings with the same tag but a different type attribute (Workday: <wd:ID wd:type="WID"> and <wd:ID wd:type="Ledger_Account_ID">) are different fields.
const typeOf = (n) => (/(?:^|\s)(?:[\w.-]+:)?type\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(n.attrs || '') || []).slice(1).find((x) => x !== undefined) || '';
const sk = (n) => n.name + '#' + typeOf(n) + '#' + (n.twin || '');
const seg = (n) => local(n.name) + (typeOf(n) ? '[' + typeOf(n) + ']' : '') + (n.twin ? `(${n.twin})` : '');
/** The same tag twice side by side with nothing in common inside (<Fiscal_Period><ID/></Fiscal_Period><Fiscal_Period><End_Date/></Fiscal_Period>) are two different things, not a list: the later ones are numbered. */
function twins(root) {
  const seen = new Map(); // place -> what is inside each of its kinds, the same for every record
  (function walk(n, p) {
    const by = new Map(); for (const k of n.kids) if (k.kids.length) { if (!by.has(k.name)) by.set(k.name, []); by.get(k.name).push(k); }
    for (const [name, els] of by) {
      const place = p + '/' + name; if (!seen.has(place)) seen.set(place, []); const kinds = seen.get(place); const keys = (e) => e.kids.map((k) => k.name + '#' + typeOf(k)); const used = new Set();
      const apart = els.length > 1 && els.length <= 4 && !/^Report_Entry$/.test(local(name)) && !/Response_Data$/.test(local(n.name)) && els.every((e, i) => els.every((o, j) => j <= i || !keys(o).some((k) => keys(e).includes(k))));
      for (const e of els) { const ks = keys(e); let at = kinds.findIndex((s, i) => !(apart && used.has(i)) && ks.some((k) => s.has(k))); if (at < 0) { if (apart && used.size && kinds.every((_, i) => used.has(i))) { kinds.push(new Set()); at = kinds.length - 1; } else at = apart ? Math.max(0, kinds.findIndex((_, i) => !used.has(i))) : 0; if (!kinds[at]) kinds[at] = new Set(); } ks.forEach((k) => kinds[at].add(k)); used.add(at); if (at) e.twin = at + 1; }
    }
    n.kids.forEach((k) => walk(k, p + '/' + k.name + (k.twin || '')));
  })(root, '');
}
const fieldName = (n) => typeOf(n) || local(n.name);

/* ---------------- classify a column of sample values ---------------- */
const KEEP_KEYS = /^(status|state|currency|currencycode|type|kind|category|country|countrycode|active|enabled|level|flag|language|locale|unit|uom|ledger|transactiontype|documenttype|postingstatus|isactive)$/;
const NAME_KEYS = /(name|worker|employee|manager|owner|contact|customer|person|author|reviewer|approver|requester|user)/;
const COMPANY_KEYS = /(company|organi[sz]ation|supplier|vendor|employer|client|merchant|payee)/;
const MONEY_KEYS = /(amount|price|total|balance|cost|debit|credit|salary|value|rate|fee|tax|payment)/;
const TEXT_KEYS = /(descri|memo|note|comment|text|title|label|reason|narrative|remark|summary)/;
const isNum = (s) => /^-?\d+(\.\d+)?$/.test(s);
const decimals = (s) => (s.split('.')[1] || '').length;
const round = (n) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 100) / 100);

export function classify(key, values) {
  const vs = values.map((v) => String(v ?? '')).filter((v) => v !== '');
  if (!vs.length) return { type: 'keep' };
  const k = String(key).toLowerCase().replace(/[^a-z]/g, ''); const first = vs[0];
  if (vs.every((v) => /^(true|false|null)$/i.test(v))) return { type: 'keep' };
  if (KEEP_KEYS.test(k) && vs.every((v) => v.length <= 24)) return { type: 'keep' };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(first)) return { type: 'guid' };
  if (/^[0-9a-f]{16,}$/i.test(first) && /[a-f]/i.test(first)) return { type: 'guid', plain: true };
  if (/^[^\s@{}]+@[^\s@{}]+\.[^\s@{}]+$/.test(first)) return { type: 'email' };
  if (/^\d{4}-\d{2}-\d{2}/.test(first)) { const ds = vs.map((v) => v.slice(0, 10)).sort(); return { type: 'date', from: ds[0], to: ds[ds.length - 1], suffix: first.slice(10) }; }
  if (/(currency.*code|ccy.*code|numeric.?code)$/.test(k) && /^\d{3}$/.test(first)) return { type: 'keep' };
  if (vs.every((v) => /^(19|20)\d\d$/.test(v)) && /year/.test(k)) return { type: 'keep' };
  if (vs.every((v) => /^-?0(\.0+)?$/.test(v))) return { type: 'keep' };
  if (vs.every(isNum)) {
    const ns = vs.map(Number); const dec = Math.max(...vs.map(decimals)); const lo = Math.min(...ns), hi = Math.max(...ns);
    const idLike = /(^|[a-z])(id|no|num|number|code|ref|reference)$/.test(k) || (!dec && first.replace('-', '').length >= 6 && !MONEY_KEYS.test(k));
    if (idLike && !dec) { const d = Math.max(1, first.replace('-', '').length); return { type: 'int', lo: 10 ** (d - 1), hi: 10 ** d - 1 }; }
    if (dec || MONEY_KEYS.test(k)) { const a = lo === hi ? lo * 0.5 : lo, b = lo === hi ? hi * 1.5 + 1 : hi; return { type: 'amount', lo: round(Math.min(a, b)), hi: round(Math.max(a, b)), dec: dec || 2 }; }
    return { type: 'int', lo: lo === hi ? 0 : lo, hi: lo === hi ? Math.max(9, hi * 2) : hi };
  }
  const mp = /^(.*?)(\d+)$/.exec(first);
  if (/^[A-Za-z]{1,8}[-_/ ]?[\w-]*\d{2,}$/.test(first) && mp && /[A-Za-z]/.test(mp[1])) return { type: 'pattern', prefix: mp[1], width: mp[2].length };
  if (/^\+?[\d\s().-]{7,}$/.test(first) && (/phone|mobile|tel|fax/.test(k) || first.startsWith('+'))) return { type: 'phone' };
  if (/(^|[^a-z])first.?name|given/i.test(key)) return { type: 'firstName' };
  if (/last.?name|surname|family/i.test(key)) return { type: 'lastName' };
  if (/^(city|town)$/.test(k)) return { type: 'city' };
  if (/(id|code|ref|reference|key)$/.test(k) && vs.every((v) => /^[A-Za-z0-9]{1,10}$/.test(v)) && COMPANY_KEYS.test(k)) return { type: 'code', mask: first.replace(/[A-Z]/g, 'A').replace(/[a-z]/g, 'a').replace(/\d/g, '9') };
  if (COMPANY_KEYS.test(k) && /[A-Za-z]/.test(first)) return { type: 'company' };
  if (/^\d+ ?[/|-] ?[\p{L}][\p{L}.' -]+$/u.test(first) && (NAME_KEYS.test(k) || /by$/.test(k))) { const m = /^(\d+)( ?[/|-] ?)/.exec(first); return { type: 'name', front: m[2], width: m[1].length }; }
  if (/(updated|created|approved|posted|changed|modified|entered|submitted)by$/.test(k) && /^[\p{L}][\p{L}.'-]+( [\p{L}.'-]+){1,3}$/u.test(first)) return { type: 'name' };
  if (/^.+\s*\(\d+\)$/.test(first) && NAME_KEYS.test(k)) return { type: 'name', withId: true };
  if (NAME_KEYS.test(k) && /^[\p{L}][\p{L}.'-]+( [\p{L}.'-]+){1,3}$/u.test(first)) return { type: 'name' };
  if (NAME_KEYS.test(k) && /^[\p{L}][\p{L}.'-]{1,}$/u.test(first)) return { type: 'firstName' };
  // short codes and one-word states (USD, POSTED, AD_HOC_BANK_TRANSACTION, Closed, Actuals) are the shape of the answer, not data
  if (vs.every((v) => /^[A-Z][A-Z0-9_]{1,30}$/.test(v) && (v.match(/\d/g) || []).length <= 2)) return { type: 'keep' };
  if (vs.every((v) => /^[A-Za-z][A-Za-z_-]{1,23}$/.test(v))) return { type: 'keep' };
  if (TEXT_KEYS.test(k)) return { type: 'text' };
  const uniq = [...new Set(vs)];
  if (vs.length >= 4 && uniq.length <= 3 && uniq.every((v) => v.length <= 24)) return { type: 'pick', options: uniq };
  return { type: 'text' };
}

/** The template text for a typed value. `inList` lets ID patterns count up with the record number. */
export function tokenFor(c, inList) {
  switch (c.type) {
    case 'name': return c.front ? `{{$int ${10 ** (c.width - 1)} ${10 ** c.width - 1}}}${c.front}{{$name}}` : c.withId ? '{{$name}} ({{$int 10000 99999}})' : '{{$name}}';
    case 'firstName': return '{{$firstName}}';
    case 'lastName': return '{{$lastName}}';
    case 'email': return '{{$email}}';
    case 'phone': return '{{$phone}}';
    case 'company': return '{{$company}}';
    case 'city': return '{{$city}}';
    case 'date': return `{{$date ${c.from || '2025-01-01'} ${c.to || '2025-12-31'}${c.dateOpts ? ' ' + c.dateOpts : ''}}}${c.suffix || ''}`;
    case 'amount': return `{{$amount ${c.lo ?? 10} ${c.hi ?? 10000} ${c.dec ?? 2}}}`;
    case 'int': return `{{$int ${c.lo ?? 0} ${c.hi ?? 999}}}`;
    case 'pattern': return inList ? `${c.prefix}{{@n:${c.width}}}` : `${c.prefix}{{$int 1 ${Math.max(9, 10 ** Math.min(c.width, 9) - 1)} ${c.width}}}`;
    case 'guid': return c.plain ? '{{$guid plain}}' : '{{$guid}}';
    case 'code': return `{{$code ${c.mask || 'AAA'}}}`;
    case 'pick': return `{{$pick ${(c.options || []).join('|')}}}`;
    case 'text': return TEXT_TOKEN;
    default: return null;
  }
}
const NUMERIC = new Set(['amount', 'int']);
const withOpts = (type, c, vals) => (type === c.type ? c : { ...classify('', []), ...(type === 'pick' ? { type, options: [...new Set(vals)].slice(0, 12) } : type === 'code' ? { type, mask: /^[\w-]{1,20}$/.test(String(vals[0] || '')) ? String(vals[0]).replace(/[A-Z]/g, 'A').replace(/[a-z]/g, 'a').replace(/\d/g, '9') : 'AAA' } : type === 'amount' ? { type, lo: 10, hi: 10000, dec: 2 } : type === 'int' ? { type, lo: 0, hi: 999 } : type === 'date' ? { type, from: '2025-01-01', to: '2025-12-31' } : type === 'guid' ? { type, plain: !/-/.test(String(vals[0] || '')) } : type === 'pattern' ? { type, prefix: /^[0-9a-f]{12,}$/i.test(String(vals[0] || '')) ? 'ID-' : String(vals[0] || 'ID-').replace(/\d+$/, ''), width: Math.max(4, (/\d+$/.exec(String(vals[0] || '')) || [''])[0].length) } : { type }) });

/** XML attributes carry real ids and names too: structural ones (namespaces, type, version…) stay, the rest are replaced. */
const KEEP_ATTR = /^(xmlns(:.*)?|xsi:.*|xml:.*|type|version|encoding|lang|locale|currency|currencycode|unit|uom|status|kind|format|name|rel|href|src|class|mixed|parent_type|version)$/i;
export const unXml = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const ATTR = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
/** Attributes that say how the document is built (namespaces, wd:type, versions) are never shown as fields. */
const FRAME_ATTR = /^(xmlns(:.*)?|xsi:.*|xml:.*|type|version|encoding|mixed|parent_type)$/i;
export const isFrameAttr = (name) => FRAME_ATTR.test(name) || FRAME_ATTR.test(local(name));
const attrsOf = (n) => [...String(n.attrs || '').matchAll(ATTR)].filter((m) => !isFrameAttr(m[1])).map((m) => [m[1], m[3] ?? m[4] ?? '']);
/** What an attribute holds is named by the tag it is on: Descriptor on Company is a company. */
function classifyAttr(name, owner, values) {
  if (KEEP_ATTR.test(name) || KEEP_ATTR.test(local(name))) return { type: 'keep' };
  const c = classify(local(name), values); if (c.type !== 'text') return c;
  const o = classify(owner, values); return ['company', 'name', 'firstName', 'email', 'date', 'amount', 'city'].includes(o.type) ? o : c;
}
export function maskAttrs(attrs, inList, look) {
  return String(attrs || '').replace(ATTR, (all, name, q, d, sq) => {
    const v = d ?? sq ?? ''; if (isFrameAttr(name) || v === '') return all;
    const f = look?.(name); if (f) { const t = leafX(v, f, inList, () => null); return `${name}="${t.includes('"') && !d ? t.replace(/"/g, '&quot;') : t}"`; }
    if (KEEP_ATTR.test(name) || KEEP_ATTR.test(local(name)) || v.includes('{{')) return all;
    const c = classify(name, [v]); const tok = c.type === 'keep' ? null : tokenFor(c, inList);
    return tok ? `${name}="${tok}"` : all;
  });
}

/* ---------------- JSON ---------------- */
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
/** One example record that has every field any of the records has (rows often differ: a field can be in only some of them). */
function mergeVals(vs) {
  const nn = vs.filter((v) => v !== undefined && v !== null);
  if (!nn.length) return vs.some((v) => v === null) ? null : undefined;
  if (nn.every(isObj)) { const out = {}; for (const o of nn) for (const k of Object.keys(o)) if (!(k in out)) out[k] = mergeVals(nn.map((x) => x[k])); return out; }
  if (nn.every(Array.isArray)) { const items = nn.flat(); return items.length ? [mergeVals(items)] : []; }
  return nn.find((x) => x !== '') ?? nn[0];
}
function mergeXml(els) {
  if (els.length === 1) return els[0];
  const groups = new Map();
  for (const e of els) for (const k of e.kids) { const key = sk(k); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(k); }
  const first = els[0]; const kids = [...groups.values()].map(mergeXml);
  const have = new Set(attrsOf(first).map(([k]) => k)); let attrs = first.attrs; for (const e of els.slice(1)) for (const m of String(e.attrs || '').matchAll(ATTR)) if (!isFrameAttr(m[1]) && !have.has(m[1])) { have.add(m[1]); attrs = `${attrs.trimEnd()} ${m[0]}`; }
  return { name: first.name, twin: first.twin, attrs, kids, text: els.find((e) => e.text)?.text || '', self: first.self && !kids.length };
}
function jsonLists(root) {
  const out = [];
  (function walk(v, p) {
    if (Array.isArray(v)) { if (v.length && v.every(isObj)) out.push({ path: p || '$', count: v.length, name: p.split('.').pop() || 'items' }); v.forEach((x) => walk(x, p + '[]')); }
    else if (isObj(v)) for (const k of Object.keys(v)) walk(v[k], p ? `${p}.${k}` : k);
  })(root, '');
  return out.sort((a, b) => b.count - a.count);
}
const keyOfPath = (p) => p.split('.').pop().replace(/\[\]/g, '');

/** Collect leaf columns under a list (rows) or the whole document, keyed by a relative path. */
function jsonColumns(rows) {
  const cols = new Map();
  let row = 0;
  const walk = (v, p) => {
    if (Array.isArray(v)) { v.forEach((x) => walk(x, p + '[]')); return; }
    if (isObj(v)) { for (const k of Object.keys(v)) walk(v[k], p ? `${p}.${k}` : k); return; }
    if (!cols.has(p)) cols.set(p, { path: p, key: keyOfPath(p), values: [], orig: [], rows: [] });
    const c = cols.get(p); if (!(row in c.rows)) c.rows[row] = v; c.values.push(v === null ? 'null' : String(v)); c.orig.push(v);
  };
  rows.forEach((r, i) => { row = i; walk(r, ''); });
  return [...cols.values()];
}
function arrayAt(root, path) { // the array itself (path ends where the array sits)
  if (path === '$') return root;
  const segs = path.split('.'); let v = root;
  for (const seg of segs) { const name = seg.replace(/\[\]/g, ''); const depth = (seg.match(/\[\]/g) || []).length; v = name ? v?.[name] : v; for (let i = 0; i < depth; i++) { v = Array.isArray(v) ? v[0] : undefined; } if (v == null) return undefined; }
  return v;
}

/* ---------------- analyse ---------------- */
export function analyse(text) {
  const t = String(text || '').trim();
  if (!t) return { error: 'Paste a JSON or XML response first.' };
  if (t.startsWith('<')) {
    const { decl, root } = parseXml(t); if (!root) return { error: 'This does not look like valid XML.' };
    const lists = xmlLists(root);
    return { kind: 'xml', decl, tree: root, lists, listIndex: lists.findIndex((l) => l.good) };
  }
  let root; try { root = JSON.parse(t); } catch (e) { return { error: 'This does not look like valid JSON: ' + e.message }; }
  const lists = jsonLists(root);
  return { kind: 'json', tree: root, lists, listIndex: lists.length ? 0 : -1 };
}

function xmlLists(root) {
  const out = [];
  (function walk(n, path) {
    const groups = new Map();
    for (const k of n.kids) { const key = sk(k); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(k); }
    for (const els of groups.values()) {
      const name = els[0].name; const p = `${path}/${seg(els[0])}`; const branch = els.some((e) => e.kids.length);
      // Workday reports always repeat Report_Entry, and SOAP answers keep their items directly under Response_Data, even when the sample shows one
      const known = branch && (/^Report_Entry$/.test(local(name)) || /Response_Data$/.test(local(n.name)));
      if (branch || els.length > 1) out.push({ path: p, name: local(name), count: els.length, parent: n, els, depth: p.split('/').length, good: branch && (els.length > 1 || known) });
      els.forEach((e) => walk(e, p));
    }
  })(root, '/' + local(root.name));
  return out.sort((a, b) => (b.good - a.good) || (a.good ? a.depth - b.depth || b.count - a.count : b.count - a.count || a.depth - b.depth));
}

function columnsOfXml(els) {
  const cols = new Map(); let row = 0;
  const put = (p, key, v, x) => { if (!cols.has(p)) cols.set(p, { path: p, key, values: [], rows: [], ...x }); const c = cols.get(p); if (!(row in c.rows)) c.rows[row] = v; c.values.push(v); };
  const attrs = (n, p) => { for (const [k, v] of attrsOf(n)) put((p ? p + '/' : '') + '@' + local(k), local(k), v, { attr: true, owner: local(n.name) }); };
  const walk = (n, p) => { attrs(n, p); if (!n.kids.length) { if (!n.self || n.text) put(p, fieldName(n), n.text); return; } for (const k of n.kids) walk(k, p ? p + '/' + seg(k) : seg(k)); };
  els.forEach((e, i) => { row = i; if (!e.kids.length) { attrs(e, ''); put('', local(e.name), e.text); } else walk(e, ''); });
  return [...cols.values()];
}

/** All fields that will become fake, for the preview table. */
export function fieldsOf(an, listIndex = an.listIndex) {
  const list = listIndex >= 0 ? an.lists[listIndex] : null;
  if (an.kind === 'json') {
    const rows = list ? arrayAt(an.tree, list.path) : [an.tree];
    const inRows = jsonColumns(Array.isArray(rows) ? rows : [rows]).map((c) => ({ ...c, id: 'row:' + c.path, group: list ? 'Each record' : 'Document' }));
    if (!list) return inRows;
    const strip = JSON.parse(JSON.stringify(an.tree)); const arr = arrayAt(strip, list.path); if (Array.isArray(arr)) arr.length = 0;
    return [...jsonColumns([strip]).map((c) => ({ ...c, id: 'doc:' + c.path, group: 'Around the list' })), ...inRows];
  }
  const cols = list ? columnsOfXml(list.els).map((c) => ({ ...c, id: 'row:' + c.path, group: 'Each record' })) : [];
  const around = []; // leaves outside the row element
  const skip = list ? new Set(list.els) : new Set();
  const put = (p, key, v, x) => { const id = 'doc:' + p; const ex = around.find((y) => y.id === id); if (ex) ex.values.push(v); else around.push({ id, path: p, key, values: [v], group: 'Around the list', ...x }); };
  (function walk(n, p) { if (skip.has(n)) return; for (const [k, v] of attrsOf(n)) put(p + '/@' + local(k), local(k), v, { attr: true, owner: local(n.name) }); if (!n.kids.length) { put(p, fieldName(n), n.text); return; } const seen = new Set(); for (const k of n.kids) { if (seen.has(sk(k)) && !list) continue; seen.add(sk(k)); walk(k, p + '/' + seg(k)); } })(an.tree, local(an.tree.name));
  return [...around, ...cols];
}

/** choices: { [fieldId]: type }. opts: { total, pageSize, listIndex }. */
export function build(an, choices = {}, opts = {}) {
  const listIndex = opts.listIndex ?? an.listIndex; const list = listIndex >= 0 ? an.lists[listIndex] : null;
  const fields = fieldsOf(an, listIndex).map((f) => {
    const auto = f.attr ? classifyAttr(f.key, f.owner, f.values) : classify(f.key, f.values); const echo = /(^|\/)(Request_Criteria|Request_References|Response_Filter|Response_Group)(\[|\/|$)/.test(f.path || ''); const type = choices[f.id] || (echo && auto.type !== 'guid' ? 'keep' : auto.type);
    let c = withOpts(type, auto, f.values); let ftype = type; const every = opts.every?.[f.id];
    const dr0 = opts.dates?.[f.id]; const dr = dr0 && effectiveDate(dr0, f.values.map((v) => String(v).slice(0, 10)).filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))); if (dr && c.type === 'date') c = { ...c, from: dr.from || c.from, to: dr.to || c.to, dateOpts: dateOptsOf(dr) };   // the date rule chosen in the dates panel
    const rule = opts.rules?.[f.id] || null;
    // a data type the user changed in the field rules wins over the guess, unless they picked what the value becomes themselves
    if (rule && !choices[f.id] && rule.type && rule.type !== inferType(f)) { const o = typeToC(rule.type, f); if (o) { c = o; ftype = o.type; } }
    return { ...f, auto: auto.type, type: ftype, c, rule, every: list && f.id.startsWith('row:') && repeatFor(ftype, every) !== undefined ? every : undefined, n: list?.count || 1 };
  });
  const varied = (f) => f.id.startsWith('row:') && f.rows && f.n > 1 && new Set(Object.values(f.rows).map(String)).size > 1; const inOrder = list ? fields.filter((f) => varied(f) && ((f.type === 'keep' && !f.every) || f.every === 'like')) : [];
  const used = Math.min(TURN_MAX, list?.count || 1, ...inOrder.filter(own).map(rowsThatFit)); for (const f of fields) { f.used = used; if (f.every === 'like') f.like = likeOf(f, used); }
  const byId = new Map(fields.map((f) => [f.id, f]));
  const warnings = []; let body;
  const pagesKey = /^(totalpages|total_pages|pages|pagecount)$/i;
  const fix = (f) => (!f ? null : /Response_Results/.test(f.path || '') && /^Page$/i.test(f.key) && list ? '{{page.number}}' : /Response_Results/.test(f.path || '') && /^Page_Results$/i.test(f.key) && list ? '{{page.count}}' : /^total(s|results|count)?$|^total_results$/i.test(f.key) && /^\d+$/.test(f.values[0] || '') && list ? '{{page.total}}' : pagesKey.test(f.key) && /^\d+$/.test(f.values[0] || '') && list ? '{{page.pages}}' : null);
  if (an.kind === 'json') {
    const arr = list ? arrayAt(an.tree, list.path) : null;
    const ser = (v, p, depth) => {
      const ind = '  '.repeat(depth);
      if (list && v === arr) return `[\n{{#each records}}${emitJson(mergeVals(arr), true, 'row:', byId, fix, 0)}{{@comma}}\n{{/each}}${ind}]`;
      if (Array.isArray(v)) return v.length ? `[\n${v.slice(0, 1).map((x) => ind + '  ' + ser(x, p + '[]', depth + 1)).join(',\n')}\n${ind}]` : '[]';
      if (isObj(v)) { const ks = Object.keys(v); return ks.length ? `{\n${ks.map((k) => `${ind}  ${JSON.stringify(k)}: ${ser(v[k], p ? p + '.' + k : k, depth + 1)}`).join(',\n')}\n${ind}}` : '{}'; }
      return emitLeaf(v, byId.get('doc:' + p) || byId.get('row:' + p), false, fix);
    };
    body = ser(an.tree, '', 0);
  } else {
    const skipSet = list ? new Set(list.els) : new Set();
    const ser = (n, p, depth) => {
      const ind = '  '.repeat(depth);
      if (skipSet.has(n)) { if (n !== list.els[0]) return ''; const row = xmlRow(mergeXml(list.els), depth, byId, fix); return `{{#each records}}${row}{{/each}}`; }
      const open = `<${n.name}${maskAttrs(n.attrs, false, (k) => byId.get('doc:' + p + '/@' + local(k)))}`;
      if (!n.kids.length) { if (n.self && !n.text) return `${ind}${open}/>`; const f = byId.get('doc:' + p); return `${ind}${open}>${leafX(n.text, f, false, fix)}</${n.name}>`; }
      const seen = new Set(); const kids = [];
      for (const k of n.kids) { if (list && skipSet.has(k)) { if (k === list.els[0]) kids.push(ser(k, p + '/' + seg(k), depth + 1)); continue; } if (seen.has(sk(k))) continue; seen.add(sk(k)); kids.push(ser(k, p + '/' + seg(k), depth + 1)); }
      return `${ind}${open}>\n${kids.filter(Boolean).join('\n')}\n${ind}</${n.name}>`;
    };
    body = (an.decl ? an.decl.trim() + '\n' : '') + ser(an.tree, local(an.tree.name), 0).replace(/^\s+/, '');
  }
  if (opts.region && opts.region !== 'mixed') body = body.replace(/\{\{\$(name|firstName|lastName|email|city|phone)\}\}/g, (_, k) => `{{$${k} ${opts.region}}}`).replace(/\{\{\$name\}\} \(/g, `{{$name ${opts.region}}} (`);
  // stats and leak check
  const stats = { replaced: fields.filter((f) => f.type !== 'keep').length, kept: fields.filter((f) => f.type === 'keep').length };
  const lit = body.replace(/\{\{[^}]*\}\}/g, ' ');
  const leaks = new Set();
  for (const f of fields) if (f.type !== 'keep') for (const v of f.values) if (v.length >= 4 && lit.includes(v)) leaks.add(f.key);
  if (leaks.size) warnings.push(`Original values may remain in: ${[...leaks].slice(0, 5).join(', ')}`);
  if (inOrder.length && used < list.count) warnings.push(`Your sample has ${list.count.toLocaleString('en')} records; fields that follow it use the first ${used}`);
  if (fields.length > 1 && fields.every((f) => f.type === 'keep')) warnings.push('Every value is kept: the mock will hold the real data of your sample');
  else for (const f of fields) if (f.type === 'keep' && f.values.some((v) => /^[^\s@]+@[^\s@]+\.\w+$/.test(v) || /^\d{9,}$/.test(v))) warnings.push(`"${f.key}" is kept but looks real`);
  const out = { body, fields, stats, warnings, list: list ? { name: list.name, count: list.count, path: list.path } : null };
  return out;
}

/** What a changed data type generates. */
function typeToC(type, f) {
  const ns = (f.values || []).filter((v) => /^-?\d+(\.\d+)?$/.test(v)).map(Number); const lo = ns.length ? Math.min(...ns) : 0, hi = ns.length ? Math.max(...ns) : 9999;
  if (type === 'integer') return { type: 'int', lo: lo === hi ? 0 : Math.floor(lo), hi: lo === hi ? Math.max(9, Math.floor(hi * 2)) : Math.ceil(hi) };
  if (type === 'decimal') return { type: 'amount', lo: lo === hi ? 0 : lo, hi: lo === hi ? Math.max(10, hi * 2) : hi, dec: 2 };
  if (type === 'date') return { type: 'date', from: '2025-01-01', to: '2025-12-31' };
  if (type === 'datetime') return { type: 'date', from: '2025-01-01', to: '2025-12-31', suffix: 'T09:30:00Z' };
  if (type === 'boolean') return { type: 'pick', options: ['true', 'false'], bool: true };
  if (type === 'text') return { type: 'text' };
  return null;
}
/** Kept values that differ from record to record come back in the order of the sample, so all kept fields of a record still belong together. */
const TURN_MAX = 200, TURN_CHARS = 20000;
const turned = (f, i) => { const v = i in f.rows ? f.rows[i] : ''; return turnValue(f.orig || typeof v !== 'string' ? v : unXml(v)); };
/** How many records of the sample fit: one number for all fields, so the values of one record stay together. */
function rowsThatFit(f) { let len = 0, i = 0; for (; i < Math.min(f.n, TURN_MAX); i++) { len += turned(f, i).length + 1; if (len > TURN_CHARS && i) break; } return i; }
/** Shows the sample's own values: kept, or "one of the sample values" in the order of the sample. */
const own = (f) => f.type === 'keep' || (f.type === 'pick' && f.every === 'like' && !f.c?.bool);
function turn(f, inList) {
  if (!inList || !own(f) || !f.rows || f.n < 2 || f.every === 'one') return null;
  if (Object.values(f.rows).some((v) => typeof v === 'string' && v.includes('{{'))) return null;
  let vs = Array.from({ length: f.used || Math.min(f.n, TURN_MAX) }, (_, i) => turned(f, i)); const d = [...new Set(vs)]; if (d.length < 2) return null; if (f.every === 'values') vs = d;
  return `{{$${f.every === 'random' ? 'any' : 'turn'} ${vs.join('|')}${f.rule?.nullable ? ' ~null=20' : ''}}}`;
}
/** The pattern of the sample: its first value is 0, the next new one 1 … 4 different ones in turn are written as "4". */
export function likeOf(f, used = Math.min(f.n || 0, TURN_MAX)) {
  if (!f.rows || used < 2) return '1'; const ids = new Map(); const l = Array.from({ length: used }, (_, i) => { const v = i in f.rows ? JSON.stringify(f.rows[i]) : ''; if (!ids.has(v)) ids.set(v, ids.size); return ids.get(v); });
  return ids.size === 1 ? '1' : l.every((x, i) => x === i % ids.size) && l.length % ids.size === 0 ? String(ids.size) : l.join('.');
}
/** What "Repeats" can hold: for made-up values undefined | 0 | 1 | N | 'like', for kept ones undefined (record by record) | 'values' | 'random' | 'one'. */
export const repeatFor = (type, v) => (type === 'keep' ? (['values', 'random', 'one'].includes(v) ? v : undefined) : v === 'like' || Number.isInteger(v) ? v : undefined);
/** A short name for a field, so two fields with the same placeholder get their own values. */
export const tagOf = (id) => { let h = 5381; for (const ch of String(id)) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0; return 'f' + h.toString(36); };
/** Puts "how often does it come back" on the placeholders of one field. every: undefined (random) | 'like' (the pattern of the sample) | 0 (never) | 1 (always the same) | N (after N records). */
export function repeats(tok, every, id, like) {
  if (!tok) return tok;
  let t = String(tok).replace(/\s~(every=\d+|like=[\d.]+|as=\w+)/g, '').replace(/\{\{\$seq (\d+)\}\}/g, '{{@n:$1}}'); const how = every === 'like' && like ? `~like=${like}` : Number.isInteger(every) ? `~every=${every}` : ''; if (!how) return t;
  t = t.replace(/\{\{@n:(\d+)\}\}/g, every === 0 ? '{{@n:$1}}' : '{{$seq $1}}');
  return t.replace(/\{\{(\$[^{}]*?)\s*\}\}/g, (all, x) => (/^\$turn\b|(rule|days?|workday|period|mix|spread|over)=/.test(x) ? all : `{{${x} ${how}${/^\$seq/.test(x) ? '' : ' ~as=' + tagOf(id)}}}`));
}
const TEXT_TYPES = new Set(['name', 'firstName', 'lastName', 'email', 'phone', 'company', 'city', 'pick', 'text', 'guid']);
const single = (tok) => /^\{\{\$[^{}]*\}\}$/.test(tok);
/** Field rules in the generated template: length limits and "sometimes empty" as token filters (see server/fakedata.js). */
function ruled(tok, f) {
  const r = f.rule; if (!r || !tok || !single(tok)) return repeats(tok, f.every, f.id, f.like);
  let add = '';
  if (TEXT_TYPES.has(f.type) && !f.c?.bool) { if (r.min > 0) add += ` ~min=${r.min}`; if (r.max > 0) add += ` ~max=${r.max}`; }
  if (r.nullable) add += ' ~null=20';
  return repeats(add ? tok.replace(/\}\}$/, add + '}}') : tok, f.every, f.id, f.like);
}
function emitLeaf(v, f, inList, fix) {
  if (!f) { const c = typeof v === 'string' ? classify('', [v]) : { type: 'keep' }; return JSON.stringify(c.type === 'keep' ? v : tokenFor(c, inList)); }   // never copied unseen
  const tot = fix(f); if (tot) return typeof v === 'number' ? tot : JSON.stringify(tot);
  if (typeof v === 'string' && v.includes('{{')) return JSON.stringify(tokenFor({ type: 'text' }, inList));
  { const t = turn(f, inList); if (t) return f.rows.every((x) => typeof x === 'number' || typeof x === 'boolean') && Object.keys(f.rows).length === f.n ? t : JSON.stringify(t); }
  if (f.type === 'keep' || typeof v === 'boolean' || v === null || v === undefined) {
    // kept values can still be "sometimes empty"
    if (f.rule?.nullable && (typeof v === 'string' || typeof v === 'number') && !/[|{}~]/.test(String(v)) && String(v) !== '') { const tk = `{{$pick ${v} ~null=20}}`; return typeof v === 'number' ? tk : JSON.stringify(tk); }
    return JSON.stringify(v === undefined ? null : v);
  }
  const tok = ruled(tokenFor(f.c, inList), f);
  if (!tok) return JSON.stringify(v);
  if (f.c?.bool) return tok;
  return typeof v === 'number' && NUMERIC.has(f.type) ? tok : JSON.stringify(tok);
}
function emitJson(v, inList, prefix, byId, fix, depth = 0) {
  const ind = '  '.repeat(depth + 1);
  const go = (x, p, d) => {
    const i2 = '  '.repeat(d + 2);
    if (Array.isArray(x)) return x.length ? `[\n${x.slice(0, 1).map((y) => i2 + go(y, p + '[]', d + 1)).join(',\n')}\n${'  '.repeat(d + 1)}]` : '[]';
    if (isObj(x)) { const ks = Object.keys(x); return ks.length ? `{\n${ks.map((k) => `${i2}${JSON.stringify(k)}: ${go(x[k], p ? p + '.' + k : k, d + 1)}`).join(',\n')}\n${'  '.repeat(d + 1)}}` : '{}'; }
    return emitLeaf(x, byId.get(prefix + p), inList, fix);
  };
  return ind + go(v, '', depth + 1).replace(/^\s+/, '');
}
function leafX(text, f, inList, fix) {
  if (text.includes('{{')) return tokenFor({ type: 'text' }, inList);
  if (!f) { const c = classify('', [text]); return c.type === 'keep' ? text : tokenFor(c, inList); }   // never copied unseen
  { const t = turn(f, inList); if (t) return t; }
  if (f && f.type === 'keep' && f.rule?.nullable && text !== '' && !/[|{}~]/.test(text)) return `{{$pick ${text} ~null=20}}`;
  if (f.type === 'keep' || text === '') return text;
  const tot = fix(f); if (tot) return tot;
  const tk = tokenFor(f.c, inList); return tk === null ? text : ruled(tk, f);
}
function xmlRow(n, depth, byId, fix) {
  const walk = (e, p, d) => {
    const ind = '  '.repeat(d); const open = `<${e.name}${maskAttrs(e.attrs, true, (k) => byId.get('row:' + (p ? p + '/' : '') + '@' + local(k)))}`;
    if (!e.kids.length) { if (e.self && !e.text) return `${ind}${open}/>`; return `${ind}${open}>${leafX(e.text, byId.get('row:' + p), true, fix)}</${e.name}>`; }
    const seen = new Set(); const kids = [];
    for (const k of e.kids) { if (seen.has(sk(k))) continue; seen.add(sk(k)); kids.push(walk(k, p ? p + '/' + seg(k) : seg(k), d + 1)); }
    return `${ind}${open}>\n${kids.join('\n')}\n${ind}</${e.name}>`;
  };
  if (!n.kids.length) return `\n${'  '.repeat(depth)}<${n.name}${maskAttrs(n.attrs, true, (k) => byId.get('row:@' + local(k)))}>${leafX(n.text, byId.get('row:'), true, fix)}</${n.name}>\n`;
  return '\n' + walk(n, '', depth).replace(/^(\s*)<(\S+?)([^>]*)>\n/, (m) => m) + '\n';
}

/* ---------------- preview values: what a call would return ---------------- */
export function previewValue(token, seedText = 'preview', n = 0, base = 'preview') {
  const rnd = seeded(seedText);
  return String(token).replace(/\s~null=\d+/g, '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, k) => (k.startsWith('$') ? dynamic(k, rnd, n, base) ?? '' : /^@n(:\d+)?$/.test(k) ? String(n + 1).padStart(Number(k.split(':')[1]) || 0, '0') : /^page\./.test(k) ? '10' : ''));
}
/** Fill a template with sample values so its shape can be read: one record per list, tokens replaced. */
export function fillTemplate(tpl) {
  const t = String(tpl).replace(/\{\{#each records\}\}([\s\S]*?)\{\{\/each\}\}/g, (all, inner, at, whole) => { let one = inner.replace(/\{\{@comma\}\}/g, ''); if ((at === 0 || whole[at - 1] === '\n') && one.startsWith('\n')) one = one.slice(1); if (whole[at + all.length] === '\n' && one.endsWith('\n')) one = one.slice(0, -1); return one; });
  return previewValue(t, 'shape');
}

/** The first records of an answer, to see how values change and come back. */
export function fillRecords(tpl, count = 3) {
  const t = String(tpl).replace(/\{\{#each records\}\}([\s\S]*?)\{\{\/each\}\}/g, (all, inner, at, whole) => {
    let out = ''; const xml = /^\s*</.test(whole);
    for (let i = 0; i < count; i++) { let one = inner.replace(/\{\{@comma\}\}/g, i < count - 1 ? ',' : ''); if ((at === 0 || whole[at - 1] === '\n' || i) && one.startsWith('\n')) one = one.slice(1); const v = previewValue(one, 'shape' + i, i, 'shape'); out += xml ? v.replace(/&(?!\w+;|#)/g, '&amp;') : v; }
    return whole[at + all.length] === '\n' && out.endsWith('\n') ? out.slice(0, -1) : out;
  });
  return previewValue(t, 'shape');
}

/* ---------------- check a mock against a real response ---------------- */
function shapePaths(text) {
  const t = String(text || '').trim(); const out = new Set();
  if (t.startsWith('<')) {
    const { root } = parseXml(t); if (!root) return null;
    (function walk(n, p) { const path = p + '/' + local(n.name); if (!n.kids.length) out.add(path); n.kids.forEach((k) => walk(k, path)); })(root, '');
    return out;
  }
  let v; try { v = JSON.parse(t); } catch { return null; }
  (function walk(x, p) { if (Array.isArray(x)) { x.forEach((y) => walk(y, p + '[]')); if (!x.length) out.add(p || '$'); } else if (isObj(x)) { const ks = Object.keys(x); if (!ks.length) out.add(p || '$'); ks.forEach((k) => walk(x[k], p ? `${p}.${k}` : k)); } else out.add(p || '$'); })(v, '');
  return out;
}
export function compareShapes(mockBody, realText) {
  const a = shapePaths(fillTemplate(mockBody)), b = shapePaths(realText);
  if (!a) return { error: 'The mock body is not valid JSON or XML after filling in its values.' };
  if (!b) return { error: 'The pasted response is not valid JSON or XML.' };
  return { missing: [...b].filter((x) => !a.has(x)).sort(), extra: [...a].filter((x) => !b.has(x)).sort(), same: [...b].filter((x) => a.has(x)).length };
}

/** Route options a generated list needs. */
export function routeFor(result, opts = {}) {
  const total = Math.max(1, Math.min(100000, Number(opts.total) || 250)), size = Math.max(1, Math.min(1000, Number(opts.pageSize) || 100));
  return { total, size, hasList: !!result.list };
}
