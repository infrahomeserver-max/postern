import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../ui.jsx';
import { api } from '../../api.js';

const uid = () => Math.random().toString(36).slice(2, 10);
/** Names of the fields found in the bodies of a route (XML tags and JSON keys), to suggest while typing. */
const namesIn = (route) => {
  const out = new Set(); const texts = [route.body, ...(route.scenarios || []).map((s) => s.body)].map((t) => String(t || '').replace(/\{\{[^}]*\}\}/g, ''));
  for (const t of texts) { for (const m of t.matchAll(/<([A-Za-z_][\w.:-]*)[\s/>]/g)) out.add(m[1]); for (const m of t.matchAll(/"([A-Za-z_][\w.-]*)"\s*:/g)) out.add(m[1]); if (out.size > 400) break; }
  return [...out].slice(0, 400);
};

/** A small list of typed values: Enter or a comma adds one, a click on a value removes it. */
function Chips({ value = [], onChange, placeholder, listId, label, testid }) {
  const [t, setT] = useState('');
  const add = () => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setT(''); };
  return <span className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
    {value.map((v) => <button key={v} type="button" className="chip" title="Remove" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} style={{ cursor: 'pointer' }}><span className="mono">{v}</span> ✕</button>)}
    <input value={t} list={listId} onChange={(e) => setT(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} placeholder={placeholder} aria-label={label} data-testid={testid} style={{ width: 150 }} />
  </span>;
}

/** Request filters of one route: what a query parameter does to the answer. Nothing here is tied to a service: you name the parameters and the fields. */
export default function Filters({ route, mock, onChange, onClose }) {
  const rows = route.filters || []; const [seen, setSeen] = useState({}); const [msg, setMsg] = useState('');
  const fields = useMemo(() => namesIn(route), [route.body, route.scenarios]); // eslint-disable-line
  const set = (next) => onChange({ filters: next });
  const upd = (id, patch) => {
    const next = rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
    // a parameter that is now a range start or end, and has nothing set of its own, does not need its own row
    const used = [patch.start, patch.end].filter(Boolean);
    set(used.length ? next.filter((x) => !(x.kind === 'param' && used.includes(x.param) && !x.only.length && !x.echo.length && !x.required)) : next);
  };
  const fromCall = async () => {
    setMsg('');
    try {
      const logs = await api(`/mocks/${mock.id}/logs`); const e = (logs || []).find((l) => l.route === route.id && String(l.path).includes('?')) || (logs || []).find((l) => String(l.path).includes('?'));
      if (!e) { setMsg('No call with a query string in the request log yet. Send one (for example from Requests), then try again.'); return; }
      const q = new URLSearchParams(String(e.path).split('?')[1]); const s = {}; for (const [k, v] of q) if (!(k in s)) s[k] = v.slice(0, 60);
      setSeen(s); const have = new Set(rows.flatMap((r) => [r.param, r.start, r.end].filter(Boolean))); const add = Object.keys(s).filter((k) => !have.has(k));
      setMsg(add.length ? `Found ${Object.keys(s).length} parameters in the last call. Each is ignored until you give it something to do.` : 'All parameters of the last call are already listed.');
      if (add.length) set([...rows, ...add.map((k) => ({ id: uid(), kind: 'param', param: k, only: [], required: false, otherwise: '', echo: [] }))]);
    } catch (err) { setMsg(String(err.message || err)); }
  };
  const names = Object.keys(seen);
  return <Modal title="Request filters" onClose={onClose} wide expandable footer={<button className="btn" onClick={onClose}>Close</button>}>
    <div data-testid="filters-box" style={{ display: "flex", flexDirection: "column", gap: 12, flex: "0 0 auto" }}>
      <p className="muted" style={{ margin: 0 }}>A mock cannot look anything up. Here you say what a query parameter does to the answer: only some values are allowed, the value is put into a field, or the dates in the answer fall inside a requested range. A parameter with nothing set is ignored. Works for any parameter and any field name.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" data-testid="filters-from-call" onClick={fromCall} title="Reads the parameter names from the latest call in the request log">Add from last call</button>
        <button className="btn sm" data-testid="filters-add" onClick={() => set([...rows, { id: uid(), kind: 'param', param: '', only: [], required: false, otherwise: '', echo: [] }])}>+ Add filter</button>
        <button className="btn sm" data-testid="filters-add-range" onClick={() => set([...rows, { id: uid(), kind: 'range', start: '', end: '', fields: [] }])}>+ Add date range</button>
        {msg && <span className="muted" role="status" style={{ fontSize: 12 }}>{msg}</span>}
      </div>
      <datalist id="fl-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="fl-fields">{fields.map((n) => <option key={n} value={n} />)}</datalist>
      {!rows.length && <div className="muted" data-testid="filters-empty" style={{ padding: '10px 2px' }}>No filters yet: every parameter is ignored. Press “Add from last call” to list the parameters your client sends, or add one by hand.</div>}
      {rows.map((r) => <div key={r.id} className="rqf-row" data-testid="filter-row">
        {r.kind === 'range' ? <>
          <div className="rqf-head"><b className="grow">Date range</b><button className="icon-btn" aria-label="Remove this filter" data-testid="filter-remove" onClick={() => set(rows.filter((x) => x.id !== r.id))}>✕</button></div>
          <div className="muted" style={{ fontSize: 12.5 }}>The listed fields get a moment inside the range. Accepts a date or a timestamp, with milliseconds or microseconds and a time zone. A date alone as the end means the whole day. The dates are written in the time zone of the request and in the shape of your sample.</div>
          <div className="rqf-grid">
            <label>Start parameter</label><input className="mono" list="fl-names" value={r.start} onChange={(e) => upd(r.id, { start: e.target.value })} aria-label="Start parameter" data-testid="range-start" placeholder="e.g. from_date" />
            <label>End parameter</label><input className="mono" list="fl-names" value={r.end} onChange={(e) => upd(r.id, { end: e.target.value })} aria-label="End parameter" data-testid="range-end" placeholder="e.g. to_date" />
            <label>Date fields in the answer</label><Chips value={r.fields} onChange={(v) => upd(r.id, { fields: v })} placeholder="add a field…" listId="fl-fields" label="Date fields" testid="range-fields" />
          </div>
        </> : <>
          <div className="rqf-head"><b>Parameter</b><input className="mono grow" list="fl-names" value={r.param} onChange={(e) => upd(r.id, { param: e.target.value })} placeholder="query parameter name" aria-label="Query parameter" data-testid="filter-param" />{seen[r.param] !== undefined && <span className="muted">seen: <code className="mono">{seen[r.param]}</code></span>}<button className="icon-btn" aria-label="Remove this filter" data-testid="filter-remove" onClick={() => set(rows.filter((x) => x.id !== r.id))}>✕</button></div>
          <div className="rqf-grid">
            <label>Only these values</label><Chips value={r.only} onChange={(v) => upd(r.id, { only: v })} placeholder="add a value…" label="Allowed values" testid="filter-only" />
            <label>Required</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={r.required} onChange={(e) => upd(r.id, { required: e.target.checked })} data-testid="filter-required" /><span className="muted">a call without it is refused</span></label>
            {(r.only.length > 0 || r.required) && <><label>Otherwise answer with</label><select value={r.otherwise} onChange={(e) => upd(r.id, { otherwise: e.target.value })} aria-label="Answer for a refused call" data-testid="filter-otherwise"><option value="">An error (400) that says why</option>{(route.scenarios || []).map((s) => <option key={s.id} value={s.name}>The “{s.name}” example</option>)}</select></>}
            <label>Put the value in the answer</label><Chips value={r.echo} onChange={(v) => upd(r.id, { echo: v })} placeholder="add a field…" listId="fl-fields" label="Fields that get the value" testid="filter-echo" />
          </div>
        </>}
      </div>)}
    </div>
  </Modal>;
}
