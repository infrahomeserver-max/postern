// Small, dependency-free path filters for the response viewer: a JSONPath subset for JSON and XPath (the browser's own) for XML.

const unq = (s) => s.replace(/^(['"])(.*)\1$/, '$2');

/** Supports: $ . name  ..name  .*  [n]  [-n]  [*]  ['key']  and a bare path such as data.items[0].id */
export function parsePath(expr) {
  let s = String(expr || '').trim(); if (s.startsWith('$')) s = s.slice(1);
  const out = []; let i = 0;
  while (i < s.length) {
    if (s.startsWith('..', i)) { i += 2; const m = /^[^.[\]]+/.exec(s.slice(i)); if (!m) throw new Error('Expected a name after ..'); out.push({ rec: m[0] }); i += m[0].length; continue; }
    if (s[i] === '.') { i++; if (s[i] === '*') { out.push({ all: true }); i++; continue; } const m = /^[^.[\]]+/.exec(s.slice(i)); if (!m) throw new Error('Expected a name after .'); out.push({ key: m[0] }); i += m[0].length; continue; }
    if (s[i] === '[') {
      const j = s.indexOf(']', i); if (j < 0) throw new Error('Missing ]'); const inner = s.slice(i + 1, j).trim(); i = j + 1;
      if (inner === '*') out.push({ all: true }); else if (/^-?\d+$/.test(inner)) out.push({ idx: Number(inner) }); else if (/^(['"]).*\1$/.test(inner)) out.push({ key: unq(inner) }); else throw new Error('Unsupported [' + inner + ']');
      continue;
    }
    const m = /^[^.[\]]+/.exec(s.slice(i)); if (!m) throw new Error('Unexpected ' + s[i]); out.push({ key: m[0] }); i += m[0].length; // a leading bare name
  }
  return out;
}
const kids = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const deep = (v, key, acc) => { if (v && typeof v === 'object') { if (!Array.isArray(v) && key in v) acc.push(v[key]); for (const c of kids(v)) deep(c, key, acc); } return acc; };

export function jsonPath(data, expr) {
  const steps = parsePath(expr); let cur = [data];
  for (const st of steps) {
    const next = [];
    for (const v of cur) {
      if (st.key !== undefined) { if (v && typeof v === 'object' && !Array.isArray(v) && st.key in v) next.push(v[st.key]); }
      else if (st.idx !== undefined) { if (Array.isArray(v)) { const x = v[st.idx < 0 ? v.length + st.idx : st.idx]; if (x !== undefined) next.push(x); } }
      else if (st.all) next.push(...kids(v));
      else if (st.rec) deep(v, st.rec, next);
    }
    cur = next;
  }
  return cur;
}

/** Returns the matching nodes or values as text (browser only). */
export function xmlPath(text, expr) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The response is not valid XML');
  const r = doc.evaluate(expr, doc, null, XPathResult.ANY_TYPE, null); const out = [];
  if (r.resultType === XPathResult.NUMBER_TYPE) out.push(String(r.numberValue));
  else if (r.resultType === XPathResult.STRING_TYPE) out.push(r.stringValue);
  else if (r.resultType === XPathResult.BOOLEAN_TYPE) out.push(String(r.booleanValue));
  else { let n; while ((n = r.iterateNext())) out.push(n.nodeType === 1 ? new XMLSerializer().serializeToString(n) : n.textContent); }
  return out;
}

/** The rows for a table view: an array of objects, or the first array of objects inside an object. */
export function tableOf(v) {
  const isRows = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (isRows(v)) return v;
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const x of Object.values(v)) if (isRows(x)) return x;
  return null;
}

/** How many records of a list are in the first `limit` characters, for the "369 of 500 records shown" line. Null when the text is not clearly one list. */
export function countRecords(text, limit, kind) {
  const count = (re, s) => { let n = 0; re.lastIndex = 0; while (re.exec(s)) n++; return n; };
  if (kind === 'xml') { // the element that repeats directly under the root (or under a single wrapper such as a SOAP body)
    const head = text.slice(0, 20000); const tags = [...head.matchAll(/<([A-Za-z_][\w:.-]*)(?=[\s>/])/g)].slice(0, 12).map((m) => m[1]);
    for (const t of tags) { const esc = t.replace(/[.]/g, '\\$&'); const total = count(new RegExp(`<${esc}(?=[\\s>/])`, 'g'), text); if (total > 1) return { shown: count(new RegExp(`</${esc}>`, 'g'), text.slice(0, limit)), total }; }
    return null;
  }
  if (kind === 'json') {
    let v; try { v = JSON.parse(text); } catch { return null; }
    const list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v).filter(Array.isArray).sort((a, b) => b.length - a.length)[0] : null;
    const first = list?.[0]; if (!first || typeof first !== 'object' || Array.isArray(first)) return null; const k = Object.keys(first)[0]; if (!k) return null;
    const re = new RegExp(`${JSON.stringify(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`, 'g'); const total = count(re, text); if (total !== list.length) return null;   // the name is also used elsewhere: no claim
    return { shown: Math.max(0, count(re, text.slice(0, limit)) - 1), total };   // the last one is cut off
  }
  return null;
}
