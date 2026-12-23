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

/** Query names the templates already read: {{query.name}}. */
const queryNamesIn = (route) => { const out = new Set(); for (const t of [route.body, ...(route.scenarios || []).map((s) => s.body)]) for (const m of String(t || '').matchAll(/\{\{\s*query\.([\w.!-]+)/g)) out.add(m[1]); return [...out]; };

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
  const rows = route.filters || []; const [seen, setSeen] = useState({}); const [loaded, setLoaded] = useState(false);
  const fields = useMemo(() => namesIn(route), [route.body, route.scenarios]); // eslint-disable-line
  const set = (next) => onChange({ filters: next });
  const pick = (e) => { try { if (document.getElementById('fl-names')?.options.length) e.target.showPicker?.(); } catch { /* not supported */ } };
  const upd = (id, patch) => {
    const next = rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
    // a parameter that is now a range start or end, and has nothing set of its own, does not need its own row
    const used = [patch.start, patch.end].filter(Boolean);
    set(used.length ? next.filter((x) => !(x.kind === 'param' && used.includes(x.param) && !x.only.length && !x.echo.length && !x.required)) : next);
  };
  // the query names this route has been called with (request log) and the ones its templates read: offered while typing and as one-click chips
  useEffect(() => { let off = false; api(`/mocks/${mock.id}/logs`).then((logs) => {
    if (off) return; const s = {}; for (const l of (logs || [])) { if (l.route && l.route !== route.id) continue; const q = String(l.path).split('?')[1]; if (!q) continue; for (const [k, v] of new URLSearchParams(q)) if (!(k in s)) s[k] = v.slice(0, 60); }
    setSeen(s); setLoaded(true); }).catch(() => setLoaded(true)); return () => { off = true; }; }, [mock.id, route.id]);
  const inTemplates = useMemo(() => queryNamesIn(route), [route.body, route.scenarios]); // eslint-disable-line
  const have = new Set(rows.flatMap((r) => [r.param, r.start, r.end].filter(Boolean)));
  const addNamed = (k) => set([...rows, { id: uid(), kind: 'param', param: k, only: [], required: false, otherwise: '', echo: [] }]);
  const names = [...new Set([...Object.keys(seen), ...inTemplates])]; const offer = names.filter((n) => !have.has(n));
  return <Modal title="Request filters" onClose={onClose} wide expandable footer={<button className="btn" onClick={onClose}>Close</button>}>
    <div data-testid="filters-box" style={{ display: "flex", flexDirection: "column", gap: 12, flex: "0 0 auto" }}>
      <p className="muted" style={{ margin: 0 }}>Make the answer follow the request. Each filter reads one query parameter (the part after <code>?</code> in the address) and does something with it. A parameter with nothing set is ignored.</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" data-testid="filters-add" onClick={() => set([...rows, { id: uid(), kind: 'param', param: '', only: [], required: false, otherwise: '', echo: [] }])}>+ Add filter</button>
        <button className="btn sm" data-testid="filters-add-range" title="Dates in the answer fall between a start and an end parameter" onClick={() => set([...rows, { id: uid(), kind: 'range', start: '', end: '', fields: [] }])}>+ Add date range</button>
      </div>
      <div className="rqf-seen" data-testid="filters-seen">
        {offer.length ? <><span className="muted">Parameters your client sent or the body reads. Click one to add it:</span>{offer.map((n) => <button key={n} type="button" className="chip" data-testid="filters-seen-chip" onClick={() => addNamed(n)} title={seen[n] !== undefined ? 'last value: ' + seen[n] : 'read by the body as {{query.' + n + '}}'} style={{ cursor: 'pointer' }}>+ <span className="mono">{n}</span></button>)}</>
          : loaded && !names.length ? <span className="muted">Parameter names appear here once this route has been called with a query string (for example <code>?company=A1</code>), or when the body reads <code>{'{{query.name}}'}</code>. You can also type a name.</span> : null}
      </div>
      <datalist id="fl-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <datalist id="fl-fields">{fields.map((n) => <option key={n} value={n} />)}</datalist>
      {!rows.length && <div className="muted" data-testid="filters-empty" style={{ padding: '10px 2px' }}>No filters yet: every parameter is ignored. Add one above.</div>}
      {rows.map((r) => <div key={r.id} className="rqf-row" data-testid="filter-row">
        {r.kind === 'range' ? <>
          <div className="rqf-head"><b className="grow">Date range</b><button className="icon-btn" aria-label="Remove this filter" data-testid="filter-remove" onClick={() => set(rows.filter((x) => x.id !== r.id))}>✕</button></div>
          <div className="muted" style={{ fontSize: 12.5 }} title="Accepts a date or a timestamp, with milliseconds or microseconds and a time zone. A date alone as the end means the whole day. The dates are written in the time zone of the request and in the shape of your sample.">Dates in the answer fall between the start and the end parameter.</div>
          <div className="rqf-grid">
            <label>Start parameter</label><input className="mono" list="fl-names" onFocus={pick} value={r.start} onChange={(e) => upd(r.id, { start: e.target.value })} aria-label="Start parameter" data-testid="range-start" placeholder="e.g. from_date" />
            <label>End parameter</label><input className="mono" list="fl-names" onFocus={pick} value={r.end} onChange={(e) => upd(r.id, { end: e.target.value })} aria-label="End parameter" data-testid="range-end" placeholder="e.g. to_date" />
            <label>Date fields in the answer</label><Chips value={r.fields} onChange={(v) => upd(r.id, { fields: v })} placeholder="add a field…" listId="fl-fields" label="Date fields" testid="range-fields" />
          </div>
        </> : <>
          <div className="rqf-head"><b>Parameter</b><input className="mono grow" list="fl-names" onFocus={pick} value={r.param} onChange={(e) => upd(r.id, { param: e.target.value })} placeholder="type or pick a parameter name" aria-label="Query parameter" data-testid="filter-param" />{seen[r.param] !== undefined && <span className="muted">seen: <code className="mono">{seen[r.param]}</code></span>}<button className="icon-btn" aria-label="Remove this filter" data-testid="filter-remove" onClick={() => set(rows.filter((x) => x.id !== r.id))}>✕</button></div>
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
