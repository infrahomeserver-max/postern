import { useEffect, useMemo, useState } from 'react';
import { Icon, Modal, useToast } from '../../ui.jsx';
import { pickFile } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { BigText } from './ui.jsx';
import { analyse, build, previewValue } from './samplegen.js';
import { templateFields, setType, setEvery, setFixed, setKeepOne, fixedText, SET_TYPES } from './tplfields.js';
import { FieldName, Repeats, labelOf, find } from './fieldparts.jsx';
import { rulesToJson } from './rulesjson.js';
import { inferRules, suggest, schemaOf, checkResponse, toJsonSchema, RULE_TYPES, hasRule } from './rules.js';

const numOrNull = (v) => (v === '' || Number(v) < 0 ? null : Math.floor(Number(v)));
const SEV = { missing: 'warn', empty: 'warn', 'wrong type': 'warn', 'too long': 'warn', 'too short': 'warn' };

/** A fixed value is stored when you leave the box, not on every key: the list is read from the body again each time. */
function Fixed({ f, kind, onSet }) {
  const was = fixedText(f, kind); const [v, setV] = useState(was); useEffect(() => { setV(was); }, [was]);
  return <input className="mono" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== was && onSet(v)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} aria-label={'Value of ' + labelOf(f)} style={{ width: '100%', minWidth: 110 }} spellCheck={false} />;
}
/** What each field of the body becomes, read from the body itself: works for every mock, also one typed by hand. */
function Becomes({ body, onBody }) {
  const toast = useToast(); const [q, setQ] = useState(''); const [json, setJson] = useState(false);
  const t = useMemo(() => templateFields(body), [body]); if (t.error) return <div className="muted" style={{ padding: '10px 0' }} data-testid="becomes-none">{t.error}</div>;
  const list = find(t.fields, q); const made = t.fields.filter((f) => f.type !== 'keep').length; const text = json ? rulesToJson(t.fields, { fixed: (f) => (f.turn ? undefined : fixedText(f, t.kind)) }) : '';
  return <div data-testid="becomes" className="typed">
    <div className="row" style={{ gap: 8, marginBottom: 6, flexWrap: 'wrap' }}><span className="row typed-find"><Icon n="search" s={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find in ${t.fields.length} fields`} aria-label="Find a field" spellCheck={false} /></span>
      <span className="muted">{made} made up · {t.fields.length - made} kept as is</span>{t.more && <span className="chip warn">Only the first 2,000 fields are shown</span>}<span className="grow" />
      {json && <button type="button" className="btn sm" onClick={() => copyWithToast(text, toast, 'Rules copied')}><Icon n="copy" s={12} />Copy</button>}
      <span className="seg" role="group" aria-label="Show the rules as"><button type="button" className={json ? '' : 'on'} aria-pressed={!json} onClick={() => setJson(false)}>Table</button><button type="button" className={json ? 'on' : ''} aria-pressed={json} onClick={() => setJson(true)} data-testid="becomes-json">JSON</button></span></div>
    {json ? <pre className="mono typed-out tall" tabIndex={0} aria-label="Rules as JSON" data-testid="becomes-json-text">{text}</pre> : <div className="typed-fields" style={{ '--h': '360px' }}><table className="tbl" style={{ width: '100%', fontSize: 12.5 }} data-testid="becomes-table">
      <thead><tr><th style={{ textAlign: 'left' }}>Field</th><th style={{ textAlign: 'left' }}>Becomes</th><th style={{ textAlign: 'left' }}>For example</th>{t.hasList && <th style={{ textAlign: 'left' }}>Repeats</th>}</tr></thead>
      <tbody>{list.map((f) => { const other = f.type === 'other' || f.type === 'pick' || f.turn; return <tr key={f.id} data-field={f.key}><td><FieldName f={f} /></td>
        <td><select value={f.turn ? 'turn' : f.type} onChange={(e) => onBody(setType(body, f, e.target.value, t.kind))} aria-label={'Type of ' + labelOf(f)} style={{ width: 150 }}>{other && <option value={f.turn ? 'turn' : f.type} disabled>{f.turn ? 'Values of the sample' : f.type === 'pick' ? 'One of a list' : 'Own placeholder'}</option>}{SET_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
        <td className="mono">{f.type === 'keep' && !f.turn ? <Fixed f={f} kind={t.kind} onSet={(v) => onBody(setFixed(body, f, v, t.kind))} /> : <span title={f.text}>{(() => { const v = f.type === 'other' ? f.text : previewValue(f.text, f.id, 0, 'shape'); return v.length > 36 ? v.slice(0, 35) + '…' : v; })()}</span>}</td>
        {t.hasList && <td><Repeats f={f} value={f.every} like={!!f.like} doubles={f.doubles} onChange={(v) => onBody(v === 'one' ? setKeepOne(body, f, t.kind) : setEvery(body, f, v, t.kind))} disabled={!f.inRow || (f.type === 'keep' && !f.turn) || f.type === 'other' || f.byRule} why={!f.inRow ? 'once per answer' : f.byRule ? 'set by the date rule' : f.type === 'keep' ? 'same in all' : ''} /></td>}</tr>; })}{!list.length && <tr><td colSpan={4} className="muted">No field has that name.</td></tr>}</tbody></table></div>}
    <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>This is read from the response body and changes it. Every change can be undone.</div>
  </div>;
}

/** The field rules of one route: edit them, check a real response against them, copy them as JSON Schema. */
export default function FieldRules({ route, body, onBody, onChange, onClose }) {
  const [tab, setTab] = useState('becomes'); const TABS = [['becomes', 'What each field becomes'], ['check', `Checks for real responses${route.schema ? ` · ${route.schema.fields.length}` : ''}`]];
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

  return <Modal title="Field rules" onClose={onClose} wide="x" expandable footer={<button className="btn" onClick={onClose}>Close</button>}>
    <div className="tabs" role="tablist" style={{ marginBottom: 10 }}>{TABS.map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={tab === v} className={'tab' + (tab === v ? ' active' : '')} data-testid={'rules-tab-' + v} onClick={() => setTab(v)}>{l}</button>)}</div>
    {tab === 'becomes' ? <Becomes body={body} onBody={onBody} /> : !schema ? <div data-testid="rules-empty">
      <p className="muted" style={{ marginTop: 0 }}>Optional. Rules say what each field may look like: its data type, whether it must be there, whether it may be empty, and its length. Paste a real response to list its fields. Everything starts as “none”.</p>
      <BigText value={sample} onChange={setSample} noFile minHeight={150} label="Sample response for the rules" placeholder='{ "employees": [ { "id": "E-1001", "name": "…" } ] }   or   <Response>…</Response>' style={{ height: 150 }} />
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
