// Reads the fields of a mock's body back out of its template, so what each value becomes can be seen and changed at any time,
// also in mocks that were typed by hand. Nothing extra is saved: the body is the only truth. Pure functions, no DOM.
//   templateFields(body)         -> { kind, fields: [{ id, path, key, group, text, start, end, quoted, type, every, … }] } or { error }
//   setType / setEvery / setFixed(body, field, …) -> the new body
import { unturn } from '../../../../server/fakedata.js';
import { tokenFor, repeats, TYPES, isFrameAttr } from './samplegen.js';

export const MAX_FIELDS = 2000;
const local = (n) => String(n).replace(/^.*:/, '');
const EACH = '{{#each records}}', END = '{{/each}}';
const unXml = (t) => String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const escXml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** What a piece of the template makes. */
export function describe(text) {
  const t = String(text ?? ''); if (!t.includes('{{')) return { type: 'keep' };
  const ev = /~every=(\d+)/.exec(t); const like = /~like=([\d.]+)/.exec(t)?.[1]; const every = ev ? Number(ev[1]) : undefined; const bare = t.replace(/\s~(every|like|as|null|min|max)=[\w.]+/g, '');
  const is = (re) => re.test(bare); const R = '(?: \\w+)?'; const out = (type, x) => ({ type, every: like ? 'like' : every, like, sometimesEmpty: /~null=/.test(t), ...x });
  if (is(new RegExp(`^(\\{\\{\\$int \\d+ \\d+\\}\\} ?[/|-] ?)?\\{\\{\\$name${R}\\}\\}( \\(\\{\\{\\$int \\d+ \\d+\\}\\}\\))?$`))) return out('name');
  for (const k of ['firstName', 'lastName', 'email', 'phone', 'company', 'city']) if (is(new RegExp(`^\\{\\{\\$${k}${R}\\}\\}$`, 'i'))) return out(k);
  if (is(/^\{\{\$guid( plain)?\}\}$/)) return out('guid', { plain: / plain/.test(bare) }); if (is(/^\{\{\$code [\w-]+\}\}$/)) return out('code');
  if (is(/^\{\{\$date [^{}]*\}\}[^{}]*$/)) return out('date', { byRule: /(rule|days?|workday|period|mix|spread|over|from|to)=/.test(bare) });
  if (is(/^\{\{\$amount [^{}]*\}\}$/)) return out('amount'); if (is(/^\{\{\$int [^{}]*\}\}$/)) return out('int');
  if (is(/^[^{}]*\{\{(@n:?\d*|\$seq \d+)\}\}$/)) return out('pattern', { every: like ? 'like' : every ?? (/@n/.test(bare) ? 0 : undefined) }); if (is(/^[^{}]+\{\{\$int \d+ \d+ \d+\}\}$/)) return out('pattern');
  if (is(/^\{\{\$(turn|any) [^{}]*\}\}$/)) { const v = bare.replace(/^\{\{\$\w+ |\}\}$/g, '').split('|'); return { type: 'keep', turn: v, every: /^\{\{\$any/.test(bare) ? 'random' : undefined, doubles: new Set(v).size < v.length }; }
  if (is(/^\{\{\$pick [^{}]*\}\}$/)) return out(tokenFor({ type: 'text' }) === bare ? 'text' : 'pick');
  return { type: 'other' };
}

/* ---- XML ---- */
function xmlFields(body, out) {
  const re = /\{\{#each records\}\}|\{\{\/each\}\}|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/([^\s<>]+)\s*>|<([^\s/<>!?]+)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const stack = []; let m, inRow = false, rowAt = -1;
  const here = () => { const from = inRow ? rowAt + 1 : 0; return stack.slice(from).map((s) => s.seg).join('/'); };
  while ((m = re.exec(body))) {
    if (out.length > MAX_FIELDS) return;
    if (m[0] === EACH) { inRow = true; rowAt = stack.length; continue; } if (m[0] === END) { inRow = false; rowAt = -1; continue; }
    if (m[2] !== undefined) {
      const top = stack[stack.length - 1]; if (top) top.leaf = false;
      const type = (/(?:^|\s)(?:[\w.-]+:)?type\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(m[3]) || []).slice(1).find((x) => x !== undefined) || '';
      const n = { seg: local(m[2]) + (type && !type.includes('{{') ? `[${type}]` : ''), key: type && !type.includes('{{') ? type : local(m[2]), leaf: true, from: re.lastIndex }; stack.push(n); const p = here(); const a0 = m.index + 1 + m[2].length;
      for (const a of m[3].matchAll(/([^\s=]+)(\s*=\s*)("([^"]*)"|'([^']*)')/g)) { if (isFrameAttr(a[1])) continue; const start = a0 + a.index + a[1].length + a[2].length + 1, text = a[4] ?? a[5] ?? ''; out.push({ path: (p ? p + '/' : '') + '@' + local(a[1]), key: local(a[1]), attr: true, group: inRow, text, start, end: start + text.length, quoted: true }); }
      if (m[4]) stack.pop();
    } else if (m[1] !== undefined) {
      const n = stack.pop(); if (n?.leaf) { stack.push(n); const p = here(); stack.pop(); const text = body.slice(n.from, m.index); if (!text.includes('<')) out.push({ path: p, key: n.key, group: inRow, text, start: n.from, end: m.index, quoted: true }); }
    }
  }
}
/* ---- JSON, with {{…}} allowed in the place of any value ---- */
function jsonFields(s, out) {
  let i = 0, inRow = false; const bad = () => { throw new Error('This body is not JSON'); };
  const skip = () => { for (;;) { while (/\s/.test(s[i] || '')) i++; if (s.startsWith(EACH, i)) { inRow = true; i += EACH.length; } else if (s.startsWith(END, i)) { inRow = false; i += END.length; } else if (s.startsWith('{{@comma}}', i)) i += 10; else return; } };
  const str = () => { const a = i++; while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1; if (s[i] !== '"') bad(); i++; return [a, i]; };
  const val = (p, d) => {
    if (d > 200) bad(); skip(); if (out.length > MAX_FIELDS) return;
    if (s[i] === '"') { const [a, b] = str(); out.push(leaf(p, a, b, true)); return; }
    if (s.startsWith('{{', i)) { const a = i; while (s.startsWith('{{', i)) { const e = s.indexOf('}}', i); if (e < 0) bad(); i = e + 2; } out.push(leaf(p, a, i, false)); return; }
    if (s[i] === '{') { i++; skip(); while (s[i] !== '}') { if (s[i] !== '"') bad(); const [a, b] = str(); let k; try { k = JSON.parse(s.slice(a, b)); } catch { k = s.slice(a + 1, b - 1); } skip(); if (s[i++] !== ':') bad(); val(p === null ? null : p ? `${p}.${k}` : k, d + 1); skip(); if (s[i] === ',') { i++; skip(); } else if (s[i] !== '}') bad(); } i++; return; }
    if (s[i] === '[') { i++; skip(); let first = true; while (s[i] !== ']') { const rows = inRow && !row; if (rows) row = true; val(rows ? '' : first && p !== null ? p + '[]' : null, d + 1); if (rows) row = false; first = false; skip(); if (s[i] === ',') { i++; skip(); } else if (s[i] !== ']') bad(); } i++; return; }
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(s.slice(i, i + 40)); if (!m) bad(); const a = i; i += m[0].length; out.push(leaf(p, a, i, false));
  };
  let row = false;
  const leaf = (p, a, b, quoted) => { let text = s.slice(a, b); if (quoted) { try { text = JSON.parse(text); } catch { text = text.slice(1, -1); } } return { path: p === null ? null : p || '$', key: (p || '$').split('.').pop().replace(/\[\]/g, '') || '$', group: row, text, start: a, end: b, quoted }; };
  val('', 0); skip(); if (i < s.length) bad();
}

export function templateFields(body) {
  const s = String(body || ''); const t = s.trim(); if (!t) return { error: 'The body is empty.' };
  const out = []; let kind;
  if (t[0] === '<') { kind = 'xml'; xmlFields(s, out); } else if (t[0] === '{' && !t.startsWith('{{') || t[0] === '[') { kind = 'json'; try { jsonFields(s, out); } catch { return { error: 'The body is neither valid JSON nor XML, so its fields cannot be listed.' }; } } else return { error: 'Only JSON and XML bodies have fields.' };
  const seen = new Map(); const list = out.filter((f) => f.path !== null).slice(0, MAX_FIELDS).map((f) => { const base = (f.group ? 'row:' : 'doc:') + f.path; const n = (seen.get(base) || 0) + 1; seen.set(base, n); return { ...f, id: n > 1 ? `${base}#${n}` : base, inRow: f.group, group: f.group ? 'Each record' : 'Around the list', ...describe(f.text) }; });
  return { kind, fields: list, hasList: s.includes(EACH), more: out.length > MAX_FIELDS };
}

const put = (body, f, text, quoted, kind) => body.slice(0, f.start) + (kind === 'json' && quoted ? JSON.stringify(text) : text) + body.slice(f.end);
const NUMERIC = new Set(['amount', 'int']);
/** Types that can be made without the sample. */
export const SET_TYPES = TYPES.filter(([v]) => v !== 'pick').map(([v, l]) => (v === 'keep' ? ['keep', 'Fixed value'] : [v, l]));
export function setType(body, f, type, kind) {
  if (type === 'keep') return put(body, f, f.quoted || kind === 'xml' ? '' : 'null', f.quoted, kind);
  const c = { amount: { lo: 10, hi: 10000, dec: 2 }, int: { lo: 0, hi: 999 }, date: { from: '2025-01-01', to: '2025-12-31' }, guid: { plain: f.plain }, code: { mask: 'AAA' }, pattern: { prefix: 'ID-', width: 4 } }[type] || {};
  const tok = repeats(tokenFor({ type, ...c }, f.inRow), f.inRow ? f.every : undefined, f.id);
  return put(body, f, tok, !(NUMERIC.has(type) && !f.quoted), kind);
}
const keepText = (f, how) => { const nul = /~null=\d+/.exec(f.text)?.[0]; const v = how === 'values' ? [...new Set(f.turn)] : f.turn; return `{{$${how === 'random' ? 'any' : 'turn'} ${v.join('|')}${nul ? ' ' + nul : ''}}}`; };
/** 'one': the first of the sample's values from now on, in every record. */
export const setKeepOne = (body, f, kind) => { const v = unturn(f.turn[0]); return v === null && kind === 'json' ? body.slice(0, f.start) + 'null' + body.slice(f.end) : setFixed(body, f, v ?? '', kind); };
export const setEvery = (body, f, every, kind) => put(body, f, f.turn ? keepText(f, every) : repeats(f.text, every, f.id, f.like), f.quoted, kind);
/** A fixed value; in JSON a number, true, false or null stays what it is when the field was not text before. */
export function setFixed(body, f, value, kind) { const v = String(value).replaceAll('{{', '{ {'); if (kind === 'xml') return put(body, f, escXml(v), true, kind); return !f.quoted && /^(-?\d+(\.\d+)?|true|false|null)$/.test(v) ? put(body, f, v, false, kind) : put(body, f, v, true, kind); }
export const fixedText = (f, kind) => (kind === 'xml' ? unXml(f.text) : String(f.text));
