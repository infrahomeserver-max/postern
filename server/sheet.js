/* Minimal read-only XLSX reader (zip + XML, no dependencies). Values only: no formulas, styles or dates-as-text. */
import zlib from 'node:zlib';

const MAX_PART = 40 * 1024 * 1024;   // inflated size cap per part (zip-bomb guard)
const MAX_ROWS = 5000, MAX_COLS = 100;

function zipEntries(buf) {
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Not a valid .xlsx file');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = new Map();
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt .xlsx file');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    out.set(name, { flags, method, csize, off }); p += 46 + nl + xl + cl;
  }
  return out;
}
function part(buf, ent) {
  if (!ent) return null;
  if (ent.flags & 1) throw new Error('Password-protected workbooks are not supported');
  const o = ent.off; if (buf.readUInt32LE(o) !== 0x04034b50) throw new Error('Corrupt .xlsx file');
  const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  const raw = buf.subarray(start, start + ent.csize);
  if (ent.method === 0) return raw.toString('utf8');
  if (ent.method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: MAX_PART }).toString('utf8');
  throw new Error('Unsupported compression in .xlsx');
}
const unesc = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, g) => g[0] === '#' ? String.fromCodePoint(g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)) : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[g.toLowerCase()]);
const textOf = (xml) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join('');
const colNum = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export function readXlsx(buf) {
  const z = zipEntries(buf);
  const wb = part(buf, z.get('xl/workbook.xml')); if (!wb) throw new Error('Not an Excel workbook');
  const rels = part(buf, z.get('xl/_rels/workbook.xml.rels')) || '';
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const ss = part(buf, z.get('xl/sharedStrings.xml'));
  const strings = ss ? [...ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1])) : [];
  const sheets = []; let truncated = false;
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unesc(/name="([^"]*)"/.exec(m[0])?.[1] || 'Sheet'); const rid = /r:id="([^"]+)"/.exec(m[0])?.[1];
    let t = target.get(rid) || ''; t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    const xml = part(buf, z.get(t)); if (xml == null) continue;
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      if (rows.length >= MAX_ROWS) { truncated = true; break; }
      const rn = Number(/\br="(\d+)"/.exec(r[0])?.[1] || rows.length + 1) - 1; while (rows.length < rn && rows.length < MAX_ROWS) rows.push([]);
      const row = [];
      for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1]; const ci = ref ? colNum(ref) : row.length; if (ci >= MAX_COLS) { truncated = true; continue; }
        const ty = /\bt="(\w+)"/.exec(c[1])?.[1]; const body = c[2] || ''; const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = '';
        if (ty === 'inlineStr') val = textOf(body); else if (v == null) val = ''; else if (ty === 's') val = strings[Number(v)] ?? ''; else if (ty === 'b') val = v === '1' ? 'TRUE' : 'FALSE'; else val = unesc(v);
        while (row.length < ci) row.push(''); row[ci] = val;
      }
      rows.push(row);
    }
    sheets.push({ name, rows });
  }
  if (!sheets.length) throw new Error('No sheets found in this workbook');
  return { sheets, truncated };
}
