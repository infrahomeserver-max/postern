// Field rules (0.2.21): what a sample's fields are allowed to look like. Optional: nothing is checked until a rule is set.
// Pure functions, no network, no DOM. The rules are kept with the route (never the sample values).
//
//   inferType(field)               -> 'text' | 'integer' | 'decimal' | 'boolean' | 'date' | 'datetime'
//   inferRules(fields, list, kind) -> one row per field: path, guessed type, how often it was seen, whether it was ever empty
//   suggest(rows)                  -> { [id]: rule } filled from what the sample shows (type, required, nullable)
//   schemaOf(rows, rules, list, kind) -> what is saved on the route
//   checkResponse(schema, text)    -> { ok, problems, extra, records }
//   toJsonSchema(schema)           -> JSON Schema (JSON samples)
import { parseXml, isFrameAttr } from './samplegen.js';

export const RULE_TYPES = [['', 'Any'], ['text', 'Text'], ['integer', 'Whole number'], ['decimal', 'Decimal number'], ['boolean', 'True / false'], ['date', 'Date'], ['datetime', 'Date and time']];
const local = (n) => String(n).replace(/^.*:/, '');
const stripType = (p) => String(p || '').replace(/\[[^\]]*\]|\(\d+\)/g, '');
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** The data type the sample's values for one field suggest. */
export function inferType(f) {
  const orig = f.orig; const vs = (f.values || []).filter((v) => v !== '' && v !== 'null');
  if (!vs.length) return 'text';
  if (vs.every((v) => /^(true|false)$/i.test(v)) && (!orig || orig.every((v) => v === null || typeof v === 'boolean'))) return 'boolean';
  if (vs.some((v) => /^-?0\d/.test(v))) return 'text'; // 007 is an ID, not a number
  if (vs.every((v) => /^-?\d+$/.test(v))) return 'integer';
  if (vs.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return 'decimal';
  if (vs.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))) return 'date';
  if (vs.every((v) => /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v))) return 'datetime';
  return 'text';
}

/** Where a field sits in a whole response: `Report_Entry[].Company`, `/Report/Entry/Company`. */
export function absPath(f, list, kind) {
  const rel = f.path || '';
  if (kind === 'xml') {
    const clean = stripType(rel);
    if (f.id.startsWith('row:') && list) return stripType(list.path) + (clean ? '/' + clean : '');
    return '/' + clean;
  }
  if (f.id.startsWith('row:') && list) { const base = list.path === '$' ? '' : list.path; return base + '[]' + (rel ? (rel.startsWith('[') ? rel : '.' + rel) : ''); }
  return rel || '$';
}

export function inferRules(fields, list, kind) {
  const rows = list?.count || 1;
  return fields.map((f) => {
    const inRows = f.group === 'Each record' && !!list; const total = inRows ? rows : 1;
    const empties = (f.values || []).filter((v) => v === '' || v === 'null').length;
    return { id: f.id, path: absPath(f, list, kind), key: f.key, group: f.group, type: inferType(f), quoted: !!f.orig && f.orig.some((v) => typeof v === 'string'),
      seen: Math.min(f.rows && inRows ? Object.keys(f.rows).length : (f.values || []).length, total), rows: total, empties, example: (f.values || [])[0] ?? '' };
  });
}

/** "Suggest from the sample": the guessed type, required when it was in every record, nullable when it was ever empty. */
export function suggest(rows) {
  const out = {};
  for (const r of rows) out[r.id] = { type: r.type, required: r.rows > 1 && r.seen >= r.rows, nullable: r.empties > 0, min: null, max: null };
  return out;
}

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.floor(Number(v)));
/** What is saved with the route: only fields that carry a rule. */
export function schemaOf(rows, rules, list, kind) {
  const fields = [];
  for (const r of rows) {
    const x = rules?.[r.id]; if (!x) continue;
    const f = { id: r.id, path: r.path, key: r.key, group: r.group, type: x.type || '', quoted: !!r.quoted, required: !!x.required, nullable: !!x.nullable, min: num(x.min), max: num(x.max) };
    fields.push(f);
  }
  const used = fields.some((f) => f.type || f.required || f.nullable || f.min !== null || f.max !== null);
  if (!used) return null;
  return { v: 1, kind, list: list ? { name: list.name, path: list.path } : null, fields };
}
/** Is a rule row doing anything? */
export const hasRule = (x) => !!x && !!(x.type || x.required || x.nullable || num(x.min) !== null || num(x.max) !== null);

/* ---------------- check a response ---------------- */
function collect(t, schema) {
  const leaves = new Map(); let records = 0;
  const put = (p, v) => { if (!leaves.has(p)) leaves.set(p, []); leaves.get(p).push(v); };
  const attrs = schema.fields.some((f) => f.path.includes('/@'));   // rules made before attributes were listed do not report them as unknown
  const listPath = schema.list ? (schema.kind === 'xml' ? stripType(schema.list.path) : (schema.list.path === '$' ? '' : schema.list.path)) : null;
  if (t.startsWith('<')) {
    const { root } = parseXml(t); if (!root) return { error: 'The pasted response is not valid XML.' };
    (function walk(n, p) { const path = p + '/' + local(n.name); if (listPath !== null && path === listPath) records += 1; if (attrs) for (const m of String(n.attrs || '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) if (!isFrameAttr(m[1])) put(path + '/@' + local(m[1]), m[2] ?? m[3] ?? ''); if (!n.kids.length) put(path, n.text); n.kids.forEach((k) => walk(k, path)); })(root, '');
    return { leaves, records };
  }
  let v; try { v = JSON.parse(t); } catch (e) { return { error: 'The pasted response is not valid JSON: ' + e.message }; }
  (function walk(x, p) {
    if (Array.isArray(x)) { if (listPath !== null && p === listPath) records += x.length; x.forEach((y) => walk(y, p + '[]')); }
    else if (isObj(x)) Object.keys(x).forEach((k) => walk(x[k], p ? p + '.' + k : k));
    else put(p || '$', x);
  })(v, '');
  return { leaves, records };
}
/** 2026-02-30 looks like a date and is not one. */
const realDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
const okType = (type, v) => {
  const s = typeof v === 'string' ? v.trim() : v;
  switch (type) {
    case 'integer': return (typeof s === 'number' && Number.isInteger(s)) || (typeof s === 'string' && /^-?\d+$/.test(s));
    case 'decimal': return typeof s === 'number' || (typeof s === 'string' && /^-?\d+(\.\d+)?$/.test(s));
    case 'boolean': return typeof s === 'boolean' || (typeof s === 'string' && /^(true|false)$/i.test(s));
    case 'date': return typeof s === 'string' && realDay(s);
    case 'datetime': return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}[T ]([01]\d|2[0-3]):[0-5]\d/.test(s) && realDay(s.slice(0, 10));
    default: return true;
  }
};
const TYPE_NAME = Object.fromEntries(RULE_TYPES);
const show = (v) => { const s = typeof v === 'string' ? `“${v}”` : String(v); return s.length > 40 ? s.slice(0, 39) + '…' : s; };

export function checkResponse(schema, text) {
  const t = String(text || '').trim(); if (!t) return { error: 'Paste a response first.' };
  if (!schema?.fields?.length) return { error: 'There are no field rules to check against.' };
  const c = collect(t, schema); if (c.error) return c;
  const problems = []; const known = new Set(schema.fields.map((f) => f.path));
  for (const f of schema.fields) {
    const inRows = f.group === 'Each record' && !!schema.list; const expected = inRows ? c.records : 1;
    const vals = c.leaves.get(f.path) || []; const add = (problem, found, rule, count) => problems.push({ path: f.path, key: f.key, problem, found, rule, count: count || 1 });
    if (f.required && expected > 0 && vals.length < expected) add('missing', inRows && expected > 1 ? `missing in ${expected - vals.length} of ${expected} records` : 'not in the response', 'required', expected - vals.length);
    let empty = 0, wrong = null, wrongN = 0, long = null, longN = 0, short = null, shortN = 0;
    for (const v of vals) {
      if (v === null || v === '') { empty += 1; continue; }
      if (f.type && !okType(f.type, v)) { wrongN += 1; wrong ??= v; continue; }
      if (typeof v === 'string') {
        if (f.max !== null && v.length > f.max) { longN += 1; long ??= v; }
        if (f.min !== null && v.length < f.min) { shortN += 1; short ??= v; }
      }
    }
    if (f.required && !f.nullable && empty) add('empty', empty > 1 ? `${empty} empty values` : 'empty', 'must not be empty', empty);
    if (wrongN) add('wrong type', show(wrong), TYPE_NAME[f.type] || f.type, wrongN);
    if (longN) add('too long', `${long.length} characters`, `max ${f.max}`, longN);
    if (shortN) add('too short', `${short.length} characters`, `min ${f.min}`, shortN);
  }
  const extra = [...c.leaves.keys()].filter((p) => !known.has(p)).sort().slice(0, 50);
  return { ok: problems.length === 0, problems, extra, records: c.records, checked: schema.fields.length };
}

/* ---------------- JSON Schema ---------------- */
const leafSchema = (f) => {
  const o = {};
  if (f.type === 'integer') { if (f.quoted) { o.type = 'string'; o.pattern = '^-?\\d+$'; } else o.type = 'integer'; }
  else if (f.type === 'decimal') { if (f.quoted) { o.type = 'string'; o.pattern = '^-?\\d+(\\.\\d+)?$'; } else o.type = 'number'; }
  else if (f.type === 'boolean') o.type = 'boolean';
  else if (f.type === 'date') { o.type = 'string'; o.format = 'date'; }
  else if (f.type === 'datetime') { o.type = 'string'; o.format = 'date-time'; }
  else if (f.type === 'text') o.type = 'string';
  if (o.type === 'string') { if (f.min !== null) o.minLength = f.min; if (f.max !== null) o.maxLength = f.max; }
  if (f.nullable) { if (o.type) o.type = [o.type, 'null']; }
  return o;
};
/** JSON samples only. Fields without any rule stay open (any value). */
export function toJsonSchema(schema) {
  if (!schema?.fields?.length) return null;
  if (schema.kind === 'xml') return { error: 'JSON Schema is for JSON samples.' };
  const root = { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: {} };
  const ensure = (parent, seg) => {
    const m = /^(.*?)((?:\[\])*)$/.exec(seg); const name = m[1], depth = m[2].length / 2;
    const target = parent; let holder = name ? (target.properties[name] ??= {}) : target;
    if (!name && !depth) return holder;
    let cur = holder;
    for (let i = 0; i < depth; i++) { cur.type = 'array'; cur.items ??= {}; cur = cur.items; }
    if (!cur.type || cur.type === 'object') { cur.type = 'object'; cur.properties ??= {}; }
    return cur;
  };
  for (const f of schema.fields) {
    let node = root; const p = f.path === '$' ? '' : f.path;
    if (p.startsWith('[]')) { root.type = 'array'; delete root.properties; root.items = { type: 'object', properties: {} }; node = root.items; }
    const segs = (p.startsWith('[]') ? p.slice(2) : p).split('.').filter(Boolean);
    if (!segs.length) { Object.assign(node, leafSchema(f)); continue; }
    for (let i = 0; i < segs.length; i++) {
      const last = i === segs.length - 1;
      if (!last) { node = ensure(node, segs[i]); continue; }
      const m = /^(.*?)((?:\[\])*)$/.exec(segs[i]); const name = m[1], depth = m[2].length / 2;
      node.properties ??= {}; node.type ||= 'object';
      let slot = node.properties[name] ??= {}; const leaf = leafSchema(f);
      if (depth) { for (let d = 0; d < depth; d++) { slot.type = 'array'; slot.items ??= {}; slot = slot.items; } }
      Object.assign(slot, leaf);
      if (f.required) { (node.required ??= []); if (!node.required.includes(name)) node.required.push(name); }
    }
  }
  return root;
}
