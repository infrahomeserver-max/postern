// Pure helpers of the response viewer (kept apart so they can be tested without a browser).
export const CHUNK = 1500, MAX_MATCHES = 5000;
export const indentOf = (l) => { let n = 0; while (n < l.length && l.charCodeAt(n) === 32) n++; return n; };

/* ---- colouring: a line becomes [{ t: text, c: class }] ---- */
const JSON_RE = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const XML_RE = /(<\/?)([\w:.-]+)|(\s[\w:.-]+=)("[^"]*"|'[^']*')/g;
export function colour(s, kind) {
  if (kind !== 'json' && kind !== 'xml') return [{ t: s, c: '' }];
  const out = []; let at = 0; const push = (t, c) => { if (t) out.push({ t, c }); };
  const re = kind === 'json' ? JSON_RE : XML_RE; re.lastIndex = 0; let m;
  while ((m = re.exec(s))) {
    push(s.slice(at, m.index), '');
    if (kind === 'json') { if (m[1]) { push(m[1], m[2] ? 'tok-k' : 'tok-s'); push(m[2] || '', ''); } else push(m[0], m[3] ? 'tok-b' : 'tok-n'); }
    else if (m[2]) { push(m[1], ''); push(m[2], 'tok-k'); } else { push(m[3], ''); push(m[4], 'tok-s'); }
    at = m.index + m[0].length;
  }
  push(s.slice(at), ''); return out;
}
/** Cut the coloured pieces at the match edges. marks: [[from, to, isCurrent]] sorted, inside one line. */
export function withMarks(segs, marks) {
  if (!marks.length) return segs.map((s) => ({ ...s, m: 0 }));
  const out = []; let pos = 0; let k = 0;
  for (const s of segs) {
    let from = 0; const end = s.t.length;
    while (from < end) {
      while (k < marks.length && marks[k][1] <= pos + from) k++;
      const mk = marks[k]; const abs = pos + from;
      if (!mk || mk[0] >= pos + end) { out.push({ t: s.t.slice(from), c: s.c, m: 0 }); break; }
      if (mk[0] > abs) { out.push({ t: s.t.slice(from, mk[0] - pos), c: s.c, m: 0 }); from = mk[0] - pos; continue; }
      const to = Math.min(mk[1], pos + end) - pos; out.push({ t: s.t.slice(from, to), c: s.c, m: mk[2] ? 2 : 1 }); from = to;
    }
    pos += end;
  }
  return out;
}


/** Foldable blocks of pretty-printed text: a line followed by a deeper line opens one; it ends before the next line that is not deeper.
 *  A closing line (} ] </tag>) right after it is folded into the same line. Returns a Map(startLine -> block). */
export function findBlocks(lines, rest, ind) {
  const map = new Map(); const blank = (l) => !l.trim();
  for (let i = 0; i < lines.length - 1; i++) {
    if (blank(lines[i])) continue; let n = i + 1; while (n < lines.length && blank(lines[n])) n++;
    if (n >= lines.length || ind[n] <= ind[i]) continue;
    let k = n; while (k < lines.length && (blank(lines[k]) || ind[k] > ind[i])) k++;
    const closer = k < lines.length && /^(\}|\]|<\/)/.test(rest[k]);
    map.set(i, { start: i, indent: ind[i], hiddenTo: closer ? k : k - 1, guideTo: k - 1, closer: closer ? rest[k] : '' });
  }
  return map;
}
/** Every place the text occurs: [[line, column]]. */
export function findAll(rest, q, cs, max = MAX_MATCHES) {
  const out = []; if (!q) return out; const needle = cs ? q : q.toLowerCase();
  for (let i = 0; i < rest.length && out.length < max; i++) { const hay = cs ? rest[i] : rest[i].toLowerCase(); let at = hay.indexOf(needle); while (at !== -1 && out.length < max) { out.push([i, at]); at = hay.indexOf(needle, at + Math.max(1, needle.length)); } }
  return out;
}
