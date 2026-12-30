import { Fragment, useEffect, useMemo, useState } from 'react';
import { analyse, build, fieldsOf, previewValue, tokenFor, TYPES, fillTemplate } from './samplegen.js';
import { inferRules, suggest, schemaOf, RULE_TYPES } from './rules.js';
import DateRule from './DateRule.jsx';

const short = (s, n = 26) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** Typed preview: every field of the sample, what it becomes, and how many records the mock will serve. */
export default function SampleStep({ text, onChange }) {
  const [tall, setTall] = useState(false);
  const an = useMemo(() => analyse(text), [text]);
  const [choices, setChoices] = useState({}); const [region] = useState(() => { try { return localStorage.getItem('dh.mockRegion') || 'mixed'; } catch { return 'mixed'; } }); const [li, setLi] = useState(null);   // names: chosen in Settings > Mock sharing > Fake data
  const [total, setTotal] = useState(250); const [size, setSize] = useState(100); const [same, setSame] = useState(true); const [nodata, setNodata] = useState(true); const [errors, setErrors] = useState(true);
  const [useRules, setUseRules] = useState(false); const [rules, setRules] = useState({}); const [dates, setDates] = useState({}); const [openDate, setOpenDate] = useState(null);
  const listIndex = li ?? an.listIndex;
  const res = useMemo(() => (an.error ? null : build(an, choices, { listIndex, region, rules: useRules ? rules : null, dates })), [an, choices, listIndex, region, useRules, rules, dates]);
  const info = useMemo(() => (res ? inferRules(res.fields, res.list, an.kind) : []), [res]); // eslint-disable-line
  const infoById = useMemo(() => Object.fromEntries(info.map((r) => [r.id, r])), [info]);
  const ruleOf = (id) => ({ type: '', required: false, nullable: false, min: null, max: null, ...rules[id] });
  const setRule = (id, patch) => setRules((r) => ({ ...r, [id]: { ...ruleOf(id), ...patch } }));
  const numOrNull = (v) => (v === '' || Number(v) < 0 ? null : Math.floor(Number(v)));
  const hasList = !!res?.list;
  useEffect(() => { if (res) onChange({ body: res.body, kind: an.kind, hasList, total, size, same, nodata, errors, stats: res.stats, warnings: res.warnings, schema: useRules ? schemaOf(info, rules, res.list, an.kind) : null }); else onChange(null); }, [res, total, size, same, nodata, errors, useRules, rules]); // eslint-disable-line
  const sample = useMemo(() => { if (!res) return ''; try { return fillTemplate(res.body).split('\n').slice(0, 24).join('\n'); } catch { return ''; } }, [res]);
  if (an.error) return <div className="err-text" role="alert">{an.error}</div>;
  return <div data-testid="typed-step">
    <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
      <b data-testid="typed-stats">{res.stats.replaced} replaced · {res.stats.kept} kept</b>
      {res.warnings.map((w, i) => <span key={i} className="chip warn" role="alert">{w}</span>)}
      <span className="grow" />
    </div>
    {an.lists.length > 0 && <div className="card" style={{ padding: 8, marginBottom: 8 }} data-testid="list-box">
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span>{hasList ? <>This looks like a <b>list</b> of <b>{res.list.count}</b> “{res.list.name}”. The mock makes as many records as you ask for.</> : 'No list used: the mock always returns this one record.'}</span>
        {an.lists.length > 1 && <select value={listIndex} onChange={(e) => setLi(+e.target.value)} aria-label="Which list repeats"><option value={-1}>No list</option>{an.lists.slice(0, 8).map((l, i) => <option key={i} value={i}>{l.name} ({l.count})</option>)}</select>}
      </div>
      {hasList && <div className="row" style={{ flexWrap: 'wrap', marginTop: 6 }}>
        <label className="row"><span className="muted">Records in total</span><input type="number" min="1" max="100000" value={total} onChange={(e) => setTotal(+e.target.value)} style={{ width: 80 }} aria-label="Records in total" /></label>
        <label className="row"><span className="muted">Per page</span><input type="number" min="1" max="1000" value={size} onChange={(e) => setSize(+e.target.value)} style={{ width: 70 }} aria-label="Records per page" /></label>
        <label className="row" title="Same call, same data: handy for tests that compare results"><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />Same data every call</label>
      </div>}
      <div className="row" style={{ flexWrap: 'wrap', marginTop: 6 }}>
        <label className="row"><input type="checkbox" checked={nodata} onChange={(e) => setNodata(e.target.checked)} />Add a “No data” example</label>
        <label className="row"><input type="checkbox" checked={errors} onChange={(e) => setErrors(e.target.checked)} />Add common errors (404, 429, 500, 503)</label>
      </div>
    </div>}
    <div className="card" style={{ padding: 8, marginBottom: 8 }} data-testid="rules-bar">
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="row" title="Optional. Off: nothing is checked and every field is free."><input type="checkbox" checked={useRules} onChange={(e) => setUseRules(e.target.checked)} data-testid="use-rules" /><b style={{ fontWeight: 600 }}>Use field rules</b></label>
        <span className="muted" style={{ fontSize: 12 }}>Optional. Everything starts as “none”: set only what you know, a sample cannot tell what is required.</span>
        <span className="grow" />
        {useRules && <><button className="btn sm" data-testid="rules-suggest" onClick={() => setRules(suggest(info))} title="Fills the type from the values, Required when a field was in every record, Null ok when it was ever empty">Suggest from the sample</button>
          <button className="btn sm" onClick={() => setRules({})}>Clear all</button></>}
      </div>
      {useRules && <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>The rules are saved with the route, so you can check a real response against them later. In the fake data they set lengths and “sometimes empty” for names, e-mails, text and similar fields, and a changed data type changes what is generated. IDs with a prefix, dates and amounts keep their own format.</div>}
    </div>
    <div style={{ maxHeight: useRules ? 330 : 250, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
      <table className="tbl" style={{ width: '100%', fontSize: 12.5 }} data-testid="field-table">
        <thead><tr><th style={{ textAlign: 'left' }}>Field</th><th style={{ textAlign: 'left' }}>Your sample</th><th style={{ textAlign: 'left' }}>Becomes</th><th />{useRules && <><th style={{ textAlign: 'left' }}>Data type</th><th style={{ textAlign: 'left' }}>In sample</th><th>Required</th><th title="The field may be null or empty. Generated data is then sometimes empty (about 1 in 5)">Null ok</th><th>Min</th><th>Max</th></>}</tr></thead>
        <tbody>{res.fields.map((f, i, all) => <Fragment key={f.id}>
          {(i === 0 || all[i - 1].group !== f.group) && all.some((x) => x.group !== f.group) && <tr key={'g' + f.group}><td colSpan={useRules ? 10 : 4} className="muted" style={{ fontSize: 11 }}>{f.group}</td></tr>}
          <tr key={f.id} data-field={f.key}>
            <td className="mono">{short(f.key, 22)}</td><td className="muted">{short(f.values[0])}</td>
            <td className="mono">{f.type === 'keep' ? <span className="muted">{short(f.values[0])}</span> : short(previewValue(tokenFor(f.c, true) || '', f.id + '1'), 34)}</td>
            <td><select value={f.type} onChange={(e) => setChoices({ ...choices, [f.id]: e.target.value })} aria-label={'Type of ' + f.key} style={{ maxWidth: 140 }}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}{v === f.auto ? ' (auto)' : ''}</option>)}</select>{f.type === 'date' && <button type="button" className="btn sm ghost" data-testid={'date-open-' + f.key} aria-expanded={openDate === f.id} onClick={() => setOpenDate(openDate === f.id ? null : f.id)} title="Choose how the dates are picked">{dates[f.id] ? 'Date rule ✓' : 'Date rule'}</button>}</td>
          
            {useRules && (() => { const r = ruleOf(f.id), n = infoById[f.id] || {}; return <>
              <td><select value={r.type} onChange={(e) => setRule(f.id, { type: e.target.value })} aria-label={'Data type of ' + f.key} style={{ width: 146 }}>{RULE_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
              <td className="muted" style={{ whiteSpace: 'nowrap', fontSize: 11.5 }} title="In how many of the sample's records the field appeared">{n.seen}/{n.rows}{n.empties ? ` · empty ${n.empties}` : ''}</td>
              <td style={{ textAlign: 'center' }}><input type="checkbox" checked={r.required} onChange={(e) => setRule(f.id, { required: e.target.checked })} aria-label={'Required: ' + f.key} /></td>
              <td style={{ textAlign: 'center' }}><input type="checkbox" checked={r.nullable} onChange={(e) => setRule(f.id, { nullable: e.target.checked })} aria-label={'Null ok: ' + f.key} /></td>
              <td><input type="number" min="0" placeholder="none" value={r.min ?? ''} onChange={(e) => setRule(f.id, { min: numOrNull(e.target.value) })} style={{ width: 62 }} aria-label={'Minimum length of ' + f.key} /></td>
              <td><input type="number" min="0" placeholder="none" value={r.max ?? ''} onChange={(e) => setRule(f.id, { max: numOrNull(e.target.value) })} style={{ width: 62 }} aria-label={'Maximum length of ' + f.key} /></td></>; })()}
          </tr>
        </Fragment>)}</tbody></table></div>
    {(() => { const f = res.fields.find((x) => x.id === openDate && x.type === 'date'); if (!f) return null; return <div style={{ marginTop: 8 }}>
      <div className="muted" style={{ fontSize: 12 }}>Dates of <b className="mono">{f.key}</b></div>
      <DateRule values={f.values.map((v) => String(v).slice(0, 10)).filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))} from={dates[f.id]?.from || f.c.from || '2025-01-01'} to={dates[f.id]?.to || f.c.to || '2025-12-31'} st={dates[f.id]} onChange={(st) => setDates((d) => ({ ...d, [f.id]: st }))} total={hasList ? total : 0} hasList={hasList} /></div>; })()}
    <div className="row" style={{ fontSize: 11.5, margin: '6px 0 2px', gap: 8 }}><span className="muted">What one call returns (first lines, already formatted)</span><span className="grow" />
      <button type="button" className="btn sm" data-testid="sample-taller" onClick={() => setTall((t) => !t)}>{tall ? 'Smaller' : 'Show more'}</button></div>
    <pre className="mono" style={{ maxHeight: tall ? 420 : 130, overflow: 'auto', margin: 0, fontSize: 11.5 }} data-testid="typed-sample">{sample}</pre>
  </div>;
}
