/* RFC 4180 CSV/TSV parse + serialize. Round-trips quotes, embedded delimiters and newlines. */
export function parseCsv(text, delim) {
  const rows = []; let row = [], cur = '', q = false, i = 0; const n = text.length;
  if (text.charCodeAt(0) === 0xFEFF) i = 1;
  for (; i < n; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && cur === '') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
export function toCsv(rows, delim, eol = '\n') {
  const esc = (v) => { v = v == null ? '' : String(v); return v.includes(delim) || /["\r\n]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  let last = rows.length; while (last > 0 && rows[last - 1].every(c => c === '' || c == null)) last--;   // drop trailing empty rows
  return rows.slice(0, last).map(r => r.map(esc).join(delim)).join(eol) + (last ? eol : '');
}
export const detectDelim = (name, text) => /\.tsv$/i.test(name) || (!/\.csv$/i.test(name) && (text.split('\n', 1)[0].match(/\t/g) || []).length > (text.split('\n', 1)[0].match(/,/g) || []).length) ? '\t' : ',';
export const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
export const isSheet = (name) => /\.(csv|tsv|xlsx|xlsm)$/i.test(name);
