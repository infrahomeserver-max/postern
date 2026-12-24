import { useState, useEffect, useMemo } from 'react';
import { api } from '../../api.js';
import { Icon, Modal, useToast, Spinner } from '../../ui.jsx';
import { parseCsv, toCsv, detectDelim, colName } from './csv.js';
import { extOf } from './prefs.js';

const base = (kind, sid) => kind === 'local' ? '/local' : `/sftp/${sid}`;
const q = (p) => encodeURIComponent(p);
const MAX_VIEW = 60 * 1024 * 1024;

/* ---- text editor (any text file) ---- */
function TextEdit({ kind, sid, path, onClose }) {
  const [text, setText] = useState(null); const [orig, setOrig] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const toast = useToast();
  useEffect(() => { api(`${base(kind, sid)}/text?path=${q(path)}`).then(r => { setText(r.text); setOrig(r.text); }).catch(e => setErr(e.message)); }, [kind, sid, path]);
  const save = async () => { setBusy(true); try { await api(`${base(kind, sid)}/text?path=${q(path)}`, { method: 'PUT', body: { text } }); setOrig(text); toast('Saved', 'success'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const close = () => { if (text !== orig && !window.confirm('Close without saving your changes?')) return; onClose(); };
  return (
    <Modal wide title={`Edit ${path}`} onClose={close} footer={<><span className="muted grow">{text !== orig ? 'Unsaved changes' : ''}</span><button className="btn" onClick={close}>Close</button><button className="btn primary" disabled={busy || text === orig || text === null} onClick={save}>{busy ? <Spinner /> : 'Save'}</button></>}>
      {err ? <div className="err-text">{err}</div> : text === null ? <Spinner /> :
        <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} style={{ width: '100%', height: 380 }} data-testid="tx-text"
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (text !== orig) save(); } }} />}
    </Modal>
  );
}

/* ---- spreadsheet grid: CSV/TSV editable, XLSX read-only ---- */
function Grid({ rows, setRows, readOnly }) {
  const cols = Math.max(1, ...rows.map(r => r.length)); const [sel, setSel] = useState([0, 0]);
  const set = (r, c, v) => setRows(rs => rs.map((row, i) => { if (i !== r) return row; const n = row.slice(); while (n.length <= c) n.push(''); n[c] = v; return n; }));
  const shown = rows.length > 2000 ? rows.slice(0, 2000) : rows;
  return (
    <div className="sheet" data-testid="sheet-grid">
      <table>
        <thead><tr><th className="rn" />{[...Array(cols)].map((_, c) => <th key={c} className={sel[1] === c ? 'cur' : ''}>{colName(c)}</th>)}</tr></thead>
        <tbody>{shown.map((row, r) => <tr key={r}><th className={'rn' + (sel[0] === r ? ' cur' : '')}>{r + 1}</th>{[...Array(cols)].map((_, c) =>
          <td key={c} className={sel[0] === r && sel[1] === c ? 'cur' : ''}>
            {readOnly ? <div className="ro" onClick={() => setSel([r, c])} title={row[c] || ''}>{row[c] ?? ''}</div>
              : <input value={row[c] ?? ''} onFocus={() => setSel([r, c])} onChange={(e) => set(r, c, e.target.value)} aria-label={`${colName(c)}${r + 1}`}
                  onKeyDown={(e) => { const mv = (dr, dc) => { e.preventDefault(); document.querySelector(`.sheet input[aria-label="${colName(c + dc)}${r + 1 + dr}"]`)?.focus(); };
                    if (e.key === 'Enter') mv(e.shiftKey ? -1 : 1, 0); else if (e.key === 'ArrowDown') mv(1, 0); else if (e.key === 'ArrowUp') mv(-1, 0); }} />}
          </td>)}</tr>)}</tbody>
      </table>
      {rows.length > shown.length && <div className="muted" style={{ padding: 8 }}>Showing the first {shown.length} of {rows.length} rows.</div>}
    </div>);
}
function SheetEdit({ kind, sid, path, onClose }) {
  const toast = useToast(); const xl = /\.(xlsx|xlsm)$/i.test(path);
  const [sheets, setSheets] = useState(null); const [cur, setCur] = useState(0); const [err, setErr] = useState(''); const [orig, setOrig] = useState(''); const [info, setInfo] = useState({ delim: ',', eol: '\n' }); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  useEffect(() => {
    if (xl) api(`${base(kind, sid)}/sheet?path=${q(path)}`).then(r => { setSheets(r.sheets); if (r.truncated) setNote('Large sheet: only the first 5000 rows and 100 columns are shown.'); }).catch(e => setErr(e.message));
    else api(`${base(kind, sid)}/text?path=${q(path)}`).then(r => { const d = detectDelim(path, r.text); const eol = r.text.includes('\r\n') ? '\r\n' : '\n'; setInfo({ delim: d, eol }); const rows = parseCsv(r.text, d); setSheets([{ name: path.split('/').pop(), rows: rows.length ? rows : [['']] }]); setOrig(JSON.stringify(rows.length ? rows : [['']])); }).catch(e => setErr(e.message));
  }, [kind, sid, path, xl]);
  const dirty = !xl && sheets && JSON.stringify(sheets[0].rows) !== orig;
  const setRows = (fn) => setSheets(ss => ss.map((s, i) => i === cur ? { ...s, rows: typeof fn === 'function' ? fn(s.rows) : fn } : s));
  const save = async () => { setBusy(true); try { await api(`${base(kind, sid)}/text?path=${q(path)}`, { method: 'PUT', body: { text: toCsv(sheets[0].rows, info.delim, info.eol) } }); setOrig(JSON.stringify(sheets[0].rows)); toast('Saved', 'success'); } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); } };
  const close = () => { if (dirty && !window.confirm('Close without saving your changes?')) return; onClose(); };
  const rows = sheets?.[cur]?.rows || []; const nc = Math.max(1, ...rows.map(r => r.length));
  return (
    <Modal wide title={`${xl ? 'View' : 'Edit'} ${path}`} onClose={close} footer={<><span className="muted grow">{xl ? 'Excel workbooks open read-only (values only). Download to edit with formatting and formulas.' : dirty ? 'Unsaved changes' : (info.delim === '\t' ? 'Tab-separated' : 'Comma-separated') + ' · ' + rows.length + ' rows'}</span><button className="btn" onClick={close}>Close</button>{!xl && <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? <Spinner /> : 'Save'}</button>}</>}>
      {err ? <div className="err-text">{err}</div> : !sheets ? <Spinner /> : <>
        {!xl && <div className="row" style={{ gap: 6, marginBottom: 8 }}>
          <button className="btn sm" onClick={() => setRows(r => [...r, Array(nc).fill('')])}><Icon n="plus" s={12} />Row</button>
          <button className="btn sm" onClick={() => setRows(r => r.map(x => [...x, ...Array(Math.max(0, nc - x.length)).fill(''), '']))}><Icon n="plus" s={12} />Column</button>
          <button className="btn sm" disabled={rows.length < 2} onClick={() => setRows(r => r.slice(0, -1))}>− Row</button>
          <button className="btn sm" disabled={nc < 2} onClick={() => setRows(r => r.map(x => x.slice(0, nc - 1)))}>− Column</button></div>}
        {note && <div className="muted" style={{ marginBottom: 6 }}>{note}</div>}
        <Grid rows={rows} setRows={setRows} readOnly={xl} />
        {sheets.length > 1 && <div className="sheet-tabs">{sheets.map((s, i) => <button key={i} className={i === cur ? 'on' : ''} onClick={() => setCur(i)}>{s.name}</button>)}</div>}
      </>}
    </Modal>);
}

export function Editor(props) { return /\.(csv|tsv|xlsx|xlsm)$/i.test(props.path) ? <SheetEdit {...props} /> : <TextEdit {...props} />; }

/* ---- in-app preview (a new browser tab is blocked in the desktop app, and would escape our sandbox) ---- */
export function Preview({ kind, sid, path, onClose }) {
  const [state, setState] = useState({ loading: true }); const name = path.split('/').pop(); const ext = extOf(name);
  useEffect(() => {
    let url, dead = false;
    (async () => {
      try {
        const r = await fetch(`/api${base(kind, sid)}/view?path=${q(path)}`, { headers: { 'X-Requested-With': 'devhub' } });
        if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch { /* */ } throw new Error(m || `Preview failed (${r.status})`); }
        const len = Number(r.headers.get('content-length') || 0); if (len > MAX_VIEW) throw new Error('This file is too large to preview — download it instead');
        const type = (r.headers.get('content-type') || '').split(';')[0]; const blob = await r.blob();
        if (dead) return;
        if (type.startsWith('text/')) setState({ type, text: await blob.text() }); else { url = URL.createObjectURL(blob); setState({ type, url }); }
      } catch (e) { if (!dead) setState({ error: e.message }); }
    })();
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [kind, sid, path]);
  const s = state;
  return (
    <Modal wide title={`Preview ${name}`} onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="preview" data-testid="tx-preview">
        {s.loading ? <Spinner /> : s.error ? <div className="err-text">{s.error}</div>
          : s.text != null ? <pre className="mono" style={{ margin: 0, maxHeight: 440, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 12.5 }}>{s.text}</pre>
          : s.type.startsWith('image/') ? <img src={s.url} alt={name} style={{ maxWidth: '100%', maxHeight: 440, display: 'block', margin: '0 auto' }} />
          : s.type.startsWith('video/') ? <video src={s.url} controls style={{ maxWidth: '100%', maxHeight: 440 }} />
          : s.type.startsWith('audio/') ? <audio src={s.url} controls style={{ width: '100%' }} />
          : <iframe title={name} src={s.url} style={{ width: '100%', height: 440, border: 0 }} />}
      </div>
    </Modal>);
}
