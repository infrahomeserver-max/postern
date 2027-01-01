import { useState, useEffect, useRef } from 'react';
import { Icon, Spinner, useToast } from '../../ui.jsx';
import { SectionBar, FindBox, useStep } from '../../panels.jsx';
import { copyWithToast } from '../../clip.js';
import { fmtBytes } from '../../api.js';
import { useConn, clearLog } from './wsconn.js';

const pretty = (t) => { if (!/^\s*[{[]/.test(t || '')) return t; try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };
const one = (e) => (e.text !== undefined ? e.text.replace(/\s+/g, ' ').slice(0, 400) : `(binary, ${fmtBytes(e.size)})`);
const hex = (b64) => { const s = atob(b64.slice(0, 2736)); let out = ''; for (let i = 0; i < s.length; i += 16) { const p = s.slice(i, i + 16); out += i.toString(16).padStart(6, '0') + '  ' + [...p].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ').padEnd(48) + '  ' + p.replace(/[^\x20-\x7e]/g, '.') + '\n'; } return out; };
/** The messages of a WebSocket tab: what was sent, what came, and when. */
export default function Socket({ p, tab, view, setView }) {
  const c = useConn(tab.tid); const toast = useToast(); const q = view.wsFind || ''; const only = view.wsOnly || ''; const [open, setOpen] = useState(null); const box = useRef(); const atEnd = useRef(true);
  const list = c.events.filter((e) => (!only || e.dir === only || e.dir === 'info') && (!q || (e.text || '').toLowerCase().includes(q.toLowerCase()))); const n = (d) => c.events.filter((e) => e.dir === d).length;
  const found = list.filter((e) => e.dir !== 'info'); const [at, step] = useStep(q, found.length); const now = q ? found[at]?.k : null;
  useEffect(() => { if (now === null) return; atEnd.current = false; box.current?.querySelector('.hit-now')?.scrollIntoView({ block: 'nearest' }); }, [now]);
  useEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [list.length, tab.tid]);
  return <div className="col" style={{ flex: 1, minHeight: 0 }} data-testid="ws-log">
    <SectionBar title="Messages" p={p} testid="ws-bar" info={<>
      <span className={'chip ' + (c.state === 'open' ? 'ok' : c.state === 'connecting' ? 'info' : '')} role="status" data-testid="ws-state">{c.state === 'open' ? 'Connected' : c.state === 'connecting' ? 'Connecting…' : 'Not connected'}</span>
      {!p.isMin && <span className="seg" role="group" aria-label="Which messages">{[['', `All ${n('in') + n('out')}`], ['in', `Received ${n('in')}`], ['out', `Sent ${n('out')}`]].map(([v, l]) => <button key={v} type="button" className={only === v ? 'on' : ''} aria-pressed={only === v} onClick={() => setView({ wsOnly: v })}>{l}</button>)}</span>}</>}>
      <FindBox value={q} onChange={(v) => setView({ wsFind: v })} at={at} count={found.length} go={step} label="Find in messages" testid="ws-find" />
      <button type="button" className="btn sm" disabled={!c.events.length} onClick={() => { clearLog(tab.tid); setOpen(null); }}>Clear</button></SectionBar>
    {!p.isMin && <>
    {c.error && <div className="err-text" role="alert" style={{ padding: '10px 14px' }}>{c.error}</div>}
    {!c.events.length ? !c.error && <div className="empty"><div>{c.state === 'connecting' ? <Spinner /> : c.state === 'open' ? 'No messages yet.' : <>Press <b>Connect</b>. Messages appear here.</>}</div></div>
      : <div ref={box} tabIndex={0} role="region" aria-label="Messages" style={{ overflow: 'auto', flex: 1 }} onScroll={(e) => { const b = e.currentTarget; atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 30; }}>
        {list.map((e) => <div key={e.k} className={now === e.k ? 'hit-now' : undefined} style={{ borderBottom: '1px solid var(--line)' }}>
          <button type="button" className="ws-row" data-dir={e.dir} data-testid="ws-row" aria-expanded={open === e.k} disabled={e.dir === 'info'} onClick={() => setOpen(open === e.k ? null : e.k)}>
            <span className="muted mono" style={{ fontSize: 11 }}>{new Date(e.t).toLocaleTimeString([], { hour12: false })}</span><span className={'ws-dir ' + e.dir} title={e.dir === 'in' ? 'Received' : e.dir === 'out' ? 'Sent' : ''}>{e.dir === 'in' ? '↓' : e.dir === 'out' ? '↑' : '·'}</span>
            <span className={'grow ellipsis' + (e.dir === 'info' ? ' muted' : ' mono')} style={{ fontSize: 12.5 }}>{one(e)}</span>{e.dir !== 'info' && <span className="muted" style={{ fontSize: 11 }}>{fmtBytes(e.size)}</span>}</button>
          {open === e.k && <div style={{ padding: '4px 12px 10px', background: 'var(--panel2)' }}><div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn sm" onClick={() => copyWithToast(e.text ?? e.base64, toast, 'Message copied')}><Icon n="copy" s={12} />Copy</button></div>
            <pre className="code" style={{ padding: 0, maxHeight: 420, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{e.text !== undefined ? pretty(e.text) : hex(e.base64)}</pre>{e.cut && <div className="muted">Only the first part is shown.</div>}</div>}</div>)}
        {!list.length && <div className="muted" style={{ padding: 14 }}>No message matches.</div>}</div>}
    </>}
  </div>;
}
