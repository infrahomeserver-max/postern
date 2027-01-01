import { useEffect, useMemo, useState } from 'react';
import { api, fmtBytes, fmtDate } from '../../api.js';
import { Icon, Modal, Spinner } from '../../ui.jsx';

const KINDS = { differ: 'Different', onlyA: 'Only left', onlyB: 'Only right', same: 'Same' };
/** The two open folders side by side: what is different, what is missing, and buttons to copy the ticked files to either side. */
export default function Compare({ sid, a, b, filterOn, onCopy, onClose }) {
  const [deep, setDeep] = useState(true); const [content, setContent] = useState(false); const [r, setR] = useState(null); const [err, setErr] = useState(''); const [run, setRun] = useState(0);
  const [show, setShow] = useState({ differ: true, onlyA: true, onlyB: true, same: false }); const [picked, setPicked] = useState(new Set()); const [max, setMax] = useState(400);
  useEffect(() => { let on = true; setR(null); setErr(''); setPicked(new Set()); setMax(400); api(`/sftp/${sid}/compare`, { method: 'POST', body: { a: { kind: a.kind, path: a.path }, b: { kind: b.kind, path: b.path }, deep, content } }).then((x) => on && setR(x)).catch((e) => on && setErr(e.message)); return () => { on = false; }; }, [sid, a.path, b.path, a.kind, b.kind, deep, content, run]);
  const count = useMemo(() => { const c = { differ: 0, onlyA: 0, onlyB: 0, same: 0 }; for (const x of r?.rows || []) c[x.state]++; return c; }, [r]);
  const rows = useMemo(() => (r?.rows || []).filter((x) => show[x.state]), [r, show]);
  const chosen = rows.filter((x) => picked.has(x.rel)); const right = chosen.filter((x) => x.a), left = chosen.filter((x) => x.b); const lost = (l, s) => l.filter((x) => x[s]).length;
  const tick = (rel) => setPicked((p) => { const n = new Set(p); n.has(rel) ? n.delete(rel) : n.add(rel); return n; }); const all = rows.length > 0 && rows.every((x) => picked.has(x.rel));
  const newer = (x) => (x.a && x.b && x.state === 'differ' && Math.abs(x.a.mtime - x.b.mtime) > 2000 ? (x.a.mtime > x.b.mtime ? 'a' : 'b') : '');
  const go = (dir, list) => { onCopy(dir, list.map((x) => x.rel)); onClose(); };
  const Side = ({ x, n }) => (x ? <span className={n ? '' : 'muted'} title={fmtDate(x.mtime)}>{fmtBytes(x.size)}{n && <b> · newer</b>}</span> : <span className="muted">missing</span>);
  return (
    <Modal wide title="Compare folders" onClose={onClose} footer={<>
      <span className="muted grow" data-testid="cmp-picked">{chosen.length} ticked</span><button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn" data-testid="cmp-left" disabled={!left.length} onClick={() => go('ba', left)} title={`Copies ${left.length} file(s) from ${b.title} to ${a.title}`}><Icon n="chevl" s={13} />Copy {left.length} to the left{lost(left, 'a') ? ` (${lost(left, 'a')} replaced)` : ''}</button>
      <button className="btn" data-testid="cmp-right" disabled={!right.length} onClick={() => go('ab', right)} title={`Copies ${right.length} file(s) from ${a.title} to ${b.title}`}>Copy {right.length} to the right{lost(right, 'b') ? ` (${lost(right, 'b')} replaced)` : ''}<Icon n="chev" s={13} /></button></>}>
      <div className="col" style={{ gap: 10, minHeight: 0 }} data-testid="compare">
        <div className="cmp-heads"><div><b>{a.title}</b><div className="mono muted ellipsis" title={a.path}>{a.path}</div></div><div><b>{b.title}</b><div className="mono muted ellipsis" title={b.path}>{b.path}</div></div></div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
          <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} />With subfolders</label>
          <label className="row" style={{ gap: 6 }} title="Files of the same size are read on both sides and compared byte by byte. Slow for large folders."><input type="checkbox" checked={content} onChange={(e) => setContent(e.target.checked)} />Compare the content too</label>
          <span className="grow" /><button className="btn sm" onClick={() => setRun((n) => n + 1)}><Icon n="refresh" s={13} />Again</button>
        </div>
        {err ? <div className="err-text" role="alert">{err}</div> : !r ? <div className="row muted" style={{ gap: 8, padding: 20 }}><Spinner />Comparing…</div> : <>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{Object.entries(KINDS).map(([k, l]) => <button key={k} className={'btn sm' + (show[k] ? ' primary' : '')} aria-pressed={show[k]} data-testid={'cmp-' + k} onClick={() => setShow({ ...show, [k]: !show[k] })}>{l} {count[k].toLocaleString('en-US')}</button>)}
            <span className="muted" style={{ fontSize: 12 }}>{content ? '' : 'Files of the same size count as the same. '}{r.left ? `${r.left} left out by the name filter. ` : filterOn ? 'The name filter is on. ' : ''}{r.links ? `${r.links} links left out.` : ''}</span></div>
          <div className="cmp-list" role="table" aria-label="Differences">
            <div className="cmp-row head"><input type="checkbox" checked={all} disabled={!rows.length} aria-label="Tick all shown" onChange={() => setPicked(all ? new Set() : new Set(rows.map((x) => x.rel)))} /><span>File</span><span>Left</span><span /><span>Right</span></div>
            {rows.slice(0, max).map((x) => { const n = newer(x); return <label key={x.rel} className="cmp-row" data-testid="cmp-row"><input type="checkbox" checked={picked.has(x.rel)} onChange={() => tick(x.rel)} aria-label={x.rel} /><span className="ellipsis" title={x.rel}>{x.rel}</span><Side x={x.a} n={n === 'a'} /><span className={'cmp-mark ' + x.state} title={KINDS[x.state]}>{{ differ: '≠', onlyA: '→', onlyB: '←', same: '=' }[x.state]}</span><Side x={x.b} n={n === 'b'} /></label>; })}
            {!rows.length && <div className="muted" style={{ padding: 14 }}>{r.rows.length ? (count.same === r.rows.length ? 'Both folders hold the same files.' : 'Nothing of the kinds shown above.') : 'Both folders are empty.'}</div>}
            {rows.length > max && <button className="btn sm" style={{ margin: 8 }} onClick={() => setMax(max + 2000)}>Show more ({(rows.length - max).toLocaleString('en-US')} left)</button>}
          </div></>}
      </div>
    </Modal>);
}
