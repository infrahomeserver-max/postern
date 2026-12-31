// What a route does over several calls: remembering records, answers in sequence, and simulated faults.
import { useState, useEffect, useCallback } from 'react';
import { api } from '../../api.js';
import { Icon, NumBox } from '../../ui.jsx';

export const FAULTS = [['', 'None', ''], ['drop', 'Connection dropped', 'The connection closes and no answer comes.'], ['cut', 'Cut off half way', 'Half of the answer arrives, then the connection closes.'], ['slow', 'Very slow', 'The answer trickles in over 10 seconds.'], ['hang', 'Never answers', 'The call hangs. After 2 minutes the connection closes.'], ['garbage', 'Not a valid answer', 'What comes back is not HTTP.']];
/** What to show beside the name of an answer: its fault, or its status. Nothing when the name says it already. */
export const answerHint = (x) => (!x.fault ? String(x.status) : faultName(x.fault).toLowerCase() === String(x.name || '').toLowerCase() ? '' : faultName(x.fault).toLowerCase());
export const faultName = (f) => FAULTS.find((x) => x[0] === f)?.[1] || '';
export function FaultSelect({ value, onChange }) {
  return <label className="row" title={'What goes wrong with this answer. ' + (FAULTS.find((x) => x[0] === (value || ''))?.[2] || 'For testing how a caller deals with a bad network or a broken server.')}><span className="muted">Fault</span>
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Fault" data-testid="route-fault" style={{ width: value ? 170 : 90 }}>{FAULTS.map(([v, l, d]) => <option key={v} value={v} title={d}>{l}</option>)}</select></label>;
}

/** What the server remembers for this route right now, looked up again every few seconds. */
function useMemory(mockId, routeId, on) {
  const [m, setM] = useState(null); const load = useCallback(() => api(`/mocks/${mockId}/memory`).then((r) => setM(r[routeId] || {})).catch(() => {}), [mockId, routeId]);
  useEffect(() => { if (!on) return undefined; load(); const t = setInterval(load, 2500); return () => clearInterval(t); }, [on, load]);
  const clear = async () => { await api(`/mocks/${mockId}/memory?route=${encodeURIComponent(routeId)}`, { method: 'DELETE' }).catch(() => {}); load(); }; return [m, clear];
}
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

export const canRemember = (route) => !/^\s*</.test(route.body || '') && !route.soapOperation && !route.soapAction;
export function Memory({ mock, route, set }) {
  const st = route.store || {}; const on = st.enabled === true && canRemember(route); const [m, clear] = useMemory(mock.id, route.id, on); const up = (p) => set({ store: { enabled: false, idField: '', start: 'body', ...st, ...p } }); const [id, setId] = useState(st.idField || '');
  const p = '/' + String(route.path || '/').split('/').filter(Boolean).join('/'); const one = (p === '/' ? '' : p) + '/7'; const name = m?.idField || st.idField || 'id';
  return <div className="scn" data-testid="memory">
    <label className="row" style={{ gap: 6 }}><input type="checkbox" data-testid="remember" checked={on} disabled={!canRemember(route)} onChange={(e) => up({ enabled: e.target.checked })} /><b style={{ fontWeight: 600 }}>Remember records</b><span className="muted">What callers create, change or delete here stays that way</span></label>
    {!canRemember(route) && <div className="muted" style={{ fontSize: 12 }}>For routes that answer with JSON. This one answers with XML.</div>}
    {on && <>
      <table className="kv mem-table"><tbody>{[['GET', p, 'the list, with your paging. ?city=Pune keeps the records with that value'], ['POST', p, 'creates a record and answers 201 with its new ' + name], ['GET', one, 'one record, or 404'], ['PUT', one, 'replaces it'], ['PATCH', one, 'changes only the fields that are sent'], ['DELETE', one, 'removes it, answers 204']].map(([a, b, c]) => <tr key={a + b}><td style={{ width: 70 }}><span className={'method m-' + a}>{a}</span></td><td className="mono" style={{ width: 200 }}>{b}</td><td className="muted">{c}</td></tr>)}</tbody></table>
      <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6 }}><span className="muted">Starts with</span><select value={st.start || 'body'} onChange={(e) => up({ start: e.target.value })} aria-label="Starts with"><option value="body">The records of the response body</option><option value="empty">Nothing</option></select></label>
        <label className="row" style={{ gap: 6 }} title="The field that names a record. Left empty, Postern takes id or the first field that ends in id."><span className="muted">Id field</span><input value={id} onChange={(e) => setId(e.target.value)} onBlur={() => { if (id.trim() !== (st.idField || '')) up({ idField: id.trim() }); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder={m?.idField ? `${m.idField} (found)` : 'found by itself'} aria-label="Id field" className="mono" style={{ width: 150 }} maxLength={60} /></label></div>
      <div className="row" style={{ gap: 10 }}><span data-testid="memory-now">{m?.records === undefined ? 'Nothing yet: it fills at the first call.' : `Holds ${plural(m.records, 'record')} now${m.made ? `, ${m.made} made by callers` : ''}.`}</span><button type="button" className="btn sm" data-testid="memory-clear" disabled={m?.records === undefined} onClick={clear}><Icon n="refresh" s={12} />Start over</button></div>
      <div className="muted" style={{ fontSize: 12 }}>Kept while Postern is open. It also starts over when you change the body, the paging or these settings. An example with a condition, or one a caller asks for by name, still answers instead.</div></>}
  </div>;
}

export function Sequence({ mock, route, set, onAddFaults }) {
  const scs = route.scenarios || []; const q = { enabled: false, then: 'last', steps: [], ...(route.sequence || {}) }; const on = q.enabled; const [m, clear] = useMemory(mock.id, route.id, on); const up = (p) => set({ sequence: { ...q, ...p } });
  const step = (i, p) => up({ steps: q.steps.map((x, j) => (j === i ? { ...x, ...p } : x)) }); const move = (i, d) => { const s = [...q.steps]; const [x] = s.splice(i, 1); s.splice(i + d, 0, x); up({ steps: s }); };
  const start = (v) => up({ enabled: v, steps: q.steps.length ? q.steps : [{ use: (scs.find((s) => s.status >= 500) || scs[0])?.id || '', times: 1 }, { use: '', times: 1 }] });
  return <div className="col" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 8 }} data-testid="sequence">
    <label className="row" style={{ gap: 6 }}><input type="checkbox" data-testid="sequence-on" checked={on} onChange={(e) => start(e.target.checked)} /><b style={{ fontWeight: 600 }}>Answer in sequence</b><span className="muted">The first call gets one answer, the next call another</span></label>
    {on && <>
      {q.steps.map((x, i) => <div key={i} className="row" style={{ gap: 6 }} data-testid="sequence-step"><span className="muted" style={{ width: 22, textAlign: 'right' }}>{i + 1}.</span>
        <select value={scs.some((s) => s.id === x.use) ? x.use : ''} onChange={(e) => step(i, { use: e.target.value })} aria-label={`Answer of step ${i + 1}`} style={{ width: 210 }}><option value="">Data (default) · {route.status}</option>{scs.map((s) => <option key={s.id} value={s.id}>{[s.name, answerHint(s)].filter(Boolean).join(' · ')}</option>)}</select>
        <span className="muted">for</span><NumBox min={1} max={1000} value={x.times} onChange={(times) => step(i, { times })} style={{ width: 64 }} aria-label={`Calls of step ${i + 1}`} /><span className="muted">{x.times === 1 ? 'call' : 'calls'}</span>
        <button type="button" className="icon-btn" disabled={!i} onClick={() => move(i, -1)} aria-label="Move up" title="Move up">↑</button><button type="button" className="icon-btn" disabled={i === q.steps.length - 1} onClick={() => move(i, 1)} aria-label="Move down" title="Move down">↓</button>
        <button type="button" className="icon-btn" disabled={q.steps.length < 2} onClick={() => up({ steps: q.steps.filter((_, j) => j !== i) })} aria-label="Remove step" title="Remove step"><Icon n="x" s={12} /></button></div>)}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><button type="button" className="btn sm" data-testid="sequence-add" disabled={q.steps.length >= 50} onClick={() => up({ steps: [...q.steps, { use: '', times: 1 }] })}><Icon n="plus" s={12} />Add step</button>
        <label className="row" style={{ gap: 6 }}><span className="muted">After the last step</span><select value={q.then} onChange={(e) => up({ then: e.target.value })} aria-label="After the last step"><option value="last">keep giving the last answer</option><option value="repeat">start again at step 1</option></select></label>
        <span className="grow" /><span className="muted" data-testid="sequence-now">{m?.calls ? `${plural(m.calls, 'call')} so far` : 'no call yet'}</span><button type="button" className="btn sm" data-testid="sequence-clear" disabled={!m?.calls} onClick={clear}><Icon n="refresh" s={12} />Start over</button></div>
      {!scs.length && <div className="muted" style={{ fontSize: 12 }}>There is only one answer so far. <button type="button" className="btn sm ghost" onClick={onAddFaults}>Add fault examples</button></div>}</>}
  </div>;
}
