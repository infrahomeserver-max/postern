// A small XML reader for files of other tools: elements, attributes and text. No DTD, no outside entities, so a file cannot make it load or expand anything.
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const unesc = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (m, h, d, n) => { if (n) return ENT[n] ?? m; const c = h ? parseInt(h, 16) : Number(d); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; });
export const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const local = (n) => n.replace(/^.*:/, '');
/** → { name (without prefix), attrs, kids, text } of the outer element. Throws when the tags do not fit together. */
export function readXml(src) {
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s<>]+)\s*>|<([^\s/<>!?]+)((?:[^<>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  const root = { name: '', attrs: {}, kids: [], text: '' }; const stack = [root]; let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) { if (stack.length < 2 || top.name !== local(m[2])) throw new Error('This is not valid XML'); stack.pop(); }
    else if (m[3] !== undefined) { const n = { name: local(m[3]), attrs: {}, kids: [], text: '' }; for (const a of (m[4] || '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.attrs[local(a[1])] = unesc(a[2] ?? a[3]); top.kids.push(n); if (m[5] !== '/') { if (stack.length > 400) throw new Error('This XML is nested too deep'); stack.push(n); } }
    else if (m[6] !== undefined) top.text += unesc(m[6]);
  }
  if (stack.length !== 1 || root.kids.length !== 1) throw new Error('This is not valid XML'); return root.kids[0];
}
export const kids = (n, name) => (n?.kids || []).filter((k) => k.name === name);
export const kid = (n, name) => (n?.kids || []).find((k) => k.name === name);
export const textOf = (n, name) => (name ? kid(n, name) : n)?.text.trim() || '';
