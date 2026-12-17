import { useMemo, useState } from 'react';
import { Modal, useToast } from '../../ui.jsx';
import { pickFile } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { analyse, build } from './samplegen.js';
import { inferRules, suggest, schemaOf, checkResponse, toJsonSchema, RULE_TYPES, hasRule } from './rules.js';

const numOrNull = (v) => (v === '' || Number(v) < 0 ? null : Math.floor(Number(v)));
const SEV = { missing: 'warn', empty: 'warn', 'wrong type': 'warn', 'too long': 'warn', 'too short': 'warn' };

/** The field rules of one route: edit them, check a real response against them, copy them as JSON Schema. */
export default function FieldRules({ route, onChange, onClose }) {
  const toast = useToast(); const schema = route.schema || null;
  const [sample, setSample] = useState(''); const [err, setErr] = useState('');
  const [resp, setResp] = useState(''); const [out, setOut] = useState(null);
  const setField = (i, patch) => onChange({ schema: { ...schema, fields: schema.fields.map((f, k) => (k === i ? { ...f, ...patch } : f)) } });

  const create = (withSuggestions) => {
    setErr(''); const an = analyse(sample); if (an.error) { setErr(an.error); return; }
    const res = build(an, {}, {}); const rows = inferRules(res.fields, res.list, an.kind);
    if (!rows.length) { setErr('No fields were found in this sample.'); return; }
    if (rows.length > 500) { setErr('This sample has more than 500 fields. Rules are limited to 500 per route.'); return; }
    const rules = withSuggestions ? suggest(rows) : {};
    const sc = schemaOf(rows, rules, res.list, an.kind) || { v: 1, kind: an.kind, list: res.list ? { name: res.list.name, path: res.list.path } : null, fields: rows.map((r) => ({ id: r.id, path: r.path, key: r.key, group: r.group, type: '', quoted: !!r.quoted, required: false, nullable: false, min: null, max: null })) };
    // schemaOf drops fields that carry no rule; keep every field in the list so any of them can be given a rule later
    const have = new Set(sc.fields.map((f) => f.id));
    for (const r of rows) if (!have.has(r.id)) sc.fields.push({ id: r.id, path: r.path, key: r.key, group: r.group, type: '', quoted: !!r.quoted, required: false, nullable: false, min: null, max: null });
    sc.fields.sort((a, b) => rows.findIndex((r) => r.id === a.id) - rows.findIndex((r) => r.id === b.id));
    onChange({ schema: sc }); setSample('');
  };
  const run = () => setOut(checkResponse(schema, resp));
  const copySchema = () => { const j = toJsonSchema(schema); if (!j || j.error) { toast(j?.error || 'Nothing to copy', 'warn'); return; } copyWithToast(JSON.stringify(j, null, 2), toast, 'JSON Schema copied'); };
  const ruled = useMemo(() => (schema ? schema.fields.filter(hasRule).length : 0), [schema]);

  return <Modal title="Field rules" onClose={onClose} wide expandable footer={<button className="btn" onClick={onClose}>Close</button>}>
    {!schema ? <div data-testid="rules-empty">
      <p className="muted" style={{ marginTop: 0 }}>Optional. Rules say what each field may look like: its data type, whether it must be there, whether it may be empty, and its length. Paste a real response to list its fields. Everything starts as “none”.</p>
      <textarea value={sample} onChange={(e) => setSample(e.target.value)} style={{ width: '100%', height: 150 }} spellCheck={false} aria-label="Sample response for the rules" placeholder='{ "employees": [ { "id": "E-1001", "name": "…" } ] }   or   <Response>…</Response>' />
      {err && <div className="err-text" role="alert">{err}</div>}
      <div className="row" style={{ marginTop: 8 }}><button className="btn primary" disabled={!sample.trim()} onClick={() => create(false)} data-testid="rules-create">List the fields</button><button className="btn" disabled={!sample.trim()} onClick={() => create(true)}>List them and suggest from the sample</button></div>
      <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>The sample is read in this page only. Only the field names and your rules are saved, never the values.</div>
    </div> : <div data-testid="rules-box">
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <b>{schema.fields.length} fields</b><span className="muted">{ruled} with a rule</span><span className="grow" />
        <button className="btn sm" onClick={copySchema} disabled={schema.kind === 'xml'} title={schema.kind === 'xml' ? 'JSON Schema is for JSON samples' : 'For other tools'} data-testid="rules-jsonschema">Copy as JSON Schema</button>
        <button className="btn sm" onClick={() => onChange({ schema: null })} data-testid="rules-remove">Remove the rules</button>
      </div>
      <div style={{ maxHeight: 280, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
        <table className="tbl" style={{ width: '100%', fontSize: 12.5 }} data-testid="rules-table">
          <thead><tr><th style={{ textAlign: 'left' }}>Field</th><th style={{ textAlign: 'left' }}>Data type</th><th>Required</th><th title="The field may be null or empty">Null ok</th><th>Min</th><th>Max</th></tr></thead>
          <tbody>{schema.fields.map((f, i) => <tr key={f.id + i} data-field={f.key}>
            <td className="mono" title={f.path}>{f.path.length > 46 ? '…' + f.path.slice(-45) : f.path}</td>
            <td><select value={f.type || ''} onChange={(e) => setField(i, { type: e.target.value })} aria-label={'Data type of ' + f.key} style={{ width: 146 }}>{RULE_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
            <td style={{ textAlign: 'center' }}><input type="checkbox" checked={!!f.required} onChange={(e) => setField(i, { required: e.target.checked })} aria-label={'Required: ' + f.key} /></td>
            <td style={{ textAlign: 'center' }}><input type="checkbox" checked={!!f.nullable} onChange={(e) => setField(i, { nullable: e.target.checked })} aria-label={'Null ok: ' + f.key} /></td>
            <td><input type="number" min="0" placeholder="none" value={f.min ?? ''} onChange={(e) => setField(i, { min: numOrNull(e.target.value) })} style={{ width: 62 }} aria-label={'Minimum length of ' + f.key} /></td>
            <td><input type="number" min="0" placeholder="none" value={f.max ?? ''} onChange={(e) => setField(i, { max: numOrNull(e.target.value) })} style={{ width: 62 }} aria-label={'Maximum length of ' + f.key} /></td>
          </tr>)}</tbody></table></div>
      <div className="muted" style={{ fontSize: 12, margin: '6px 0 12px' }}>Rules shape the fake data when a mock is made from a sample (length, “sometimes empty”, data type), and are what “Check a response” tests against.</div>

      <b>Check a response</b>
      <div className="muted" style={{ fontSize: 12, margin: '2px 0 6px' }}>Paste a real response (or choose a file). It is checked here, nothing is sent anywhere.</div>
      <textarea value={resp} onChange={(e) => { setResp(e.target.value); setOut(null); }} style={{ width: '100%', height: 110 }} spellCheck={false} aria-label="Response to check" />
      <div className="row" style={{ margin: '8px 0', flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={!resp.trim()} onClick={run} data-testid="rules-check">Check</button>
        <button className="btn sm" onClick={async () => { const f = await pickFile('.json,.xml,.txt'); if (f) { setResp(await f.text()); setOut(null); } }}>Choose a file…</button>
        {out && !out.error && <span className={'chip ' + (out.ok ? 'ok' : 'warn')} role="status" data-testid="rules-result">{out.ok ? `All good · ${out.records || 1} ${out.records === 1 ? 'record' : 'records'} checked` : `${out.problems.length} ${out.problems.length === 1 ? 'problem' : 'problems'}`}{out.extra.length ? ` · ${out.extra.length} field${out.extra.length === 1 ? '' : 's'} without a rule` : ''}</span>}
      </div>
      {out?.error && <div className="err-text" role="alert">{out.error}</div>}
      {out && !out.error && out.problems.length > 0 && <table className="tbl" style={{ width: '100%', fontSize: 12.5 }} data-testid="rules-problems">
        <thead><tr><th style={{ textAlign: 'left' }}>Field</th><th style={{ textAlign: 'left' }}>Problem</th><th style={{ textAlign: 'left' }}>Found</th><th style={{ textAlign: 'left' }}>Rule</th></tr></thead>
        <tbody>{out.problems.map((p, i) => <tr key={i}><td className="mono" title={p.path}>{p.key}</td><td><span className={'chip ' + (SEV[p.problem] || '')}>{p.problem}{p.count > 1 ? ` ×${p.count}` : ''}</span></td><td className="muted">{p.found}</td><td className="muted">{p.rule}</td></tr>)}</tbody></table>}
      {out && !out.error && out.extra.length > 0 && <div className="muted" style={{ fontSize: 12, marginTop: 6 }} data-testid="rules-extra">Not in the rules: <span className="mono">{out.extra.slice(0, 8).join(', ')}{out.extra.length > 8 ? ` … +${out.extra.length - 8}` : ''}</span></div>}
    </div>}
  </Modal>;
}
