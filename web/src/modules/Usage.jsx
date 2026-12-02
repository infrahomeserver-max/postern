import { useState, useEffect, useCallback } from 'react';
import { api, fmtBytes } from '../api.js';
import { useToast } from '../ui.jsx';

const PERIODS = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
const num = (n) => Number(n || 0).toLocaleString();
const Metric = ({ label, value, sub }) => (
  <div style={{ background: 'var(--panel2)', borderRadius: 8, padding: '10px 12px' }}><div className="muted" style={{ fontSize: 12 }}>{label}</div><div style={{ fontSize: 22, fontWeight: 600 }}>{value}</div>{sub && <div className="muted" style={{ fontSize: 12 }}>{sub}</div>}</div>
);
function Bars({ series, field, label }) {
  const max = Math.max(1, ...series.map((d) => d[field]));
  return (
    <div role="img" aria-label={label} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 54, margin: '4px 0 12px' }}>
      {series.map((d) => <div key={d.day} title={`${d.day}: ${num(d[field])}`} style={{ flex: 1, minWidth: 2, height: Math.max(2, Math.round((d[field] / max) * 54)), background: d[field] ? 'var(--accent)' : 'var(--line)', borderRadius: 2 }} />)}
    </div>
  );
}
const Table = ({ head, rows }) => (
  <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
    <thead><tr className="muted" style={{ textAlign: 'left' }}>{head.map((h, i) => <th key={h} style={{ fontWeight: 400, padding: '4px 0', textAlign: i ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
    <tbody>{rows.length ? rows.map((r) => <tr key={r[0]} style={{ borderTop: '1px solid var(--line)' }}>{r.map((c, i) => <td key={i} style={{ padding: '6px 0', textAlign: i ? 'right' : 'left', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c}</td>)}</tr>) : <tr><td colSpan={head.length} className="muted" style={{ padding: '8px 0' }}>Nothing recorded in this period.</td></tr>}</tbody>
  </table>
);

export default function Usage({ dlg }) {
  const toast = useToast(); const [days, setDays] = useState(7); const [view, setView] = useState('in'); const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => api('/usage?days=' + days).then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message)), [days]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  if (!d) return <p className="muted">{err || 'Loading…'}</p>;
  const t = d.totals;
  const keep = async (v) => { await api('/usage/keep', { method: 'PUT', body: { keep: v } }); load(); };
  const clear = async () => { if (await dlg.confirm('Clear usage data?', 'All counters are removed. This cannot be undone.', true)) { await api('/usage', { method: 'DELETE' }); toast('Usage cleared', 'success'); load(); } };
  return <>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      <span className="seg" role="group" aria-label="Period">{PERIODS.map(([v, l]) => <button key={v} type="button" className={days === v ? 'on' : ''} aria-pressed={days === v} onClick={() => setDays(v)}>{l}</button>)}</span>
      <span className="seg" role="group" aria-label="Direction"><button type="button" className={view === 'in' ? 'on' : ''} aria-pressed={view === 'in'} onClick={() => setView('in')}>Incoming</button><button type="button" className={view === 'out' ? 'on' : ''} aria-pressed={view === 'out'} onClick={() => setView('out')}>Outgoing</button></span>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginBottom: 14 }}>
      <Metric label="Calls in" value={num(t.in.calls)} sub={t.in.errors ? `${num(t.in.errors)} answered with an error` : 'to your mocks'} />
      <Metric label="Data returned" value={fmtBytes(t.in.bytesOut) || '0 B'} sub={`${fmtBytes(t.in.bytesIn) || '0 B'} received`} />
      <Metric label="Calls out" value={num(t.out.calls)} sub={t.out.errors ? `${num(t.out.errors)} failed or errored` : 'sent from Requests'} />
      <Metric label="Data received" value={fmtBytes(t.out.bytesRecv) || '0 B'} sub={`${fmtBytes(t.out.bytesSent) || '0 B'} sent`} />
    </div>
    {t.blocked > 0 && <p className="muted">{num(t.blocked)} call{t.blocked === 1 ? ' was' : 's were'} refused by the network rules (an address that is not allowed).</p>}
    {view === 'in' ? <>
      <Bars series={d.series} field="callsIn" label="Calls in per day" />
      <h4 style={{ margin: '0 0 6px' }}>By mock</h4>
      <Table head={['Mock', 'Calls', 'Errors', 'Returned']} rows={d.byMock.map((r) => [r.name, num(r.calls), num(r.errors), fmtBytes(r.bytesOut) || '0 B'])} />
      <h4 style={{ margin: '14px 0 6px' }}>By caller</h4>
      <Table head={['Caller', 'Calls', 'Received', 'Returned']} rows={d.byCaller.map((r) => [r.key, num(r.calls), fmtBytes(r.bytesIn) || '0 B', fmtBytes(r.bytesOut) || '0 B'])} />
      <p className="muted" style={{ fontSize: 12 }}>A caller shown by name used a key (verified) or sent X-Mock-Caller (self-declared). Otherwise the address is shown.</p>
    </> : <>
      <Bars series={d.series} field="callsOut" label="Calls out per day" />
      <h4 style={{ margin: '0 0 6px' }}>By host</h4>
      <Table head={['Host', 'Calls', 'Failed', 'Received']} rows={d.byHost.map((r) => [r.key, num(r.calls), num(r.errors), fmtBytes(r.bytesRecv) || '0 B'])} />
    </>}
    <div className="row" style={{ gap: 12, marginTop: 16, flexWrap: 'wrap' }}>
      <label className="set-toggle" style={{ margin: 0 }}><input type="checkbox" checked={d.keep} onChange={(e) => keep(e.target.checked)} /><span><b>Keep usage data</b> <span className="muted">counts and sizes only, never bodies or headers, kept 90 days</span></span></label>
      <button className="btn" onClick={clear}>Clear usage</button>
    </div>
    <p className="muted" style={{ fontSize: 12 }}>Totals cover this Postern only. Sizes are the body bytes Postern sent and received, not exact network traffic.</p>
  </>;
}
