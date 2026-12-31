import { Fragment, useEffect, useMemo, useState } from 'react';
import { analyse, build, previewValue, tokenFor, TYPES, fillRecords, unXml } from './samplegen.js';
import { FieldName, Repeats, labelOf, find } from './fieldparts.jsx';
import { rulesToJson, rulesFromJson } from './rulesjson.js';
import { inferRules, suggest, schemaOf, RULE_TYPES } from './rules.js';
import DateRule from './DateRule.jsx';
import { Icon, NumBox, useToast } from '../../ui.jsx';
import { copyWithToast } from '../../clip.js';

const short = (s, n = 26) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

const varied = (f) => !!f.rows && f.n > 1 && new Set(Object.values(f.rows).map(String)).size > 1;
const differ = (f) => { if (!f.rows || f.n < 2) return ''; const v = Object.values(f.rows), d = new Set(v.map(String)).size; return d === 1 ? 'same in all' : d === v.length ? 'all different' : `${d} different`; };
/** The rules as text: read, copy, change, or paste the ones of another sample. */
function JsonRules({ json, fields, onApply }) {
  const toast = useToast(); const [txt, setTxt] = useState(json); const [err, setErr] = useState(''); const [note, setNote] = useState(''); useEffect(() => { setTxt(json); }, [json]);
  const apply = () => { setErr(''); setNote(''); try { const r = rulesFromJson(txt, fields); onApply(r); setNote(`${r.used} field${r.used === 1 ? '' : 's'} set${r.unknown.length ? `. Not in this sample: ${r.unknown.slice(0, 5).join(', ')}${r.unknown.length > 5 ? ` and ${r.unknown.length - 5} more` : ''}` : ''}`); } catch (e) { setErr(e.message); } };
  return <div className="typed-json"><textarea className="mono" value={txt} onChange={(e) => { setTxt(e.target.value); setNote(''); }} spellCheck={false} aria-label="Rules as JSON" data-testid="rules-json" />
    <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}><button type="button" className="btn sm primary" disabled={txt === json} onClick={apply} data-testid="rules-json-apply">Apply changes</button><button type="button" className="btn sm" onClick={() => copyWithToast(txt, toast, 'Rules copied')}><Icon n="copy" s={12} />Copy</button>
      {err ? <span className="err-text" role="alert">{err}</span> : <span className="muted" style={{ fontSize: 12 }} role="status">{note || 'Holds names and rules only, no values of your sample. You can paste it for a similar sample.'}</span>}</div></div>;
}

/** Typed preview: every field of the sample, what it becomes, and how many records the mock will serve. */
export default function SampleStep({ text, onChange }) {
  const [tall, setTall] = useState(false);
  const an = useMemo(() => analyse(text), [text]);
  const [choices, setChoices] = useState({}); const [region] = useState(() => { try { return localStorage.getItem('dh.mockRegion') || 'mixed'; } catch { return 'mixed'; } }); const [li, setLi] = useState(null);   // names: chosen in Settings > Mock sharing > Fake data
  const [total, setTotal] = useState(250); const [size, setSize] = useState(100); const [same, setSame] = useState(true); const [nodata, setNodata] = useState(true); const [errors, setErrors] = useState(true);
  const [useRules, setUseRules] = useState(false); const [rules, setRules] = useState({}); const [dates, setDates] = useState({}); const [openDate, setOpenDate] = useState(null);
  const [before, setBefore] = useState(null); const [every, setEvery] = useState({}); const [q, setQ] = useState(''); const [mode, setMode] = useState('table'); const [allTo, setAllTo] = useState('');
  const listIndex = li ?? an.listIndex;
  const res = useMemo(() => (an.error ? null : build(an, choices, { listIndex, region, rules: useRules ? rules : null, dates, every })), [an, choices, listIndex, region, useRules, rules, dates, every]);
  const info = useMemo(() => (res ? inferRules(res.fields, res.list, an.kind) : []), [res]); // eslint-disable-line
  const infoById = useMemo(() => Object.fromEntries(info.map((r) => [r.id, r])), [info]);
  const ruleOf = (id) => ({ type: '', required: false, nullable: false, min: null, max: null, ...rules[id] });
  const setRule = (id, patch) => setRules((r) => ({ ...r, [id]: { ...ruleOf(id), ...patch } }));
  const numOrNull = (v) => (v === '' || Number(v) < 0 ? null : Math.floor(Number(v)));
  const hasList = !!res?.list;
  useEffect(() => { if (res) onChange({ body: res.body, kind: an.kind, hasList, total, size, same, nodata, errors, stats: res.stats, warnings: res.warnings, schema: useRules ? schemaOf(info, rules, res.list, an.kind) : null }); else onChange(null); }, [res, total, size, same, nodata, errors, useRules, rules]); // eslint-disable-line
  const sample = useMemo(() => { if (!res) return ''; try { return fillRecords(res.body, res.list ? Math.min(total, Math.max(3, Math.min(res.list.count + 1, 8))) : 1).split('\n').slice(0, 400).join('\n'); } catch { return ''; } }, [res, total]);
  if (an.error) return <div className="err-text" role="alert">{an.error}</div>;
  const shown = find(res.fields, q); const json = mode === 'json' ? rulesToJson(res.fields, { list: res.list?.name, total, size, rules: useRules ? rules : {}, dates }) : '';
  // back to how the review opened: every field automatic, no repeats, no date rules, no field rules
  const touched = [choices, every, dates, rules].some((o) => Object.keys(o).length) || useRules;
  const reset = () => { setBefore({ choices, every, dates, rules, useRules }); setChoices({}); setEvery({}); setDates({}); setRules({}); setUseRules(false); setOpenDate(null); };
  const unreset = () => { setChoices(before.choices); setEvery(before.every); setDates(before.dates); setRules(before.rules); setUseRules(before.useRules); setBefore(null); };
  const follows = hasList && res.list.count > 1 && total > res.list.count && res.fields.some((f) => f.id.startsWith('row:') && varied(f) && (f.type === 'keep' ? !f.every : f.every === 'like'));
  const REPEAT = { 'r-like': ['like', undefined], 'r-random': [undefined, 'random'], 'r-never': [0, null], 'r-same': [1, 'one'] };   // [made-up fields, kept fields]; null: leave it
  const setAll = (t) => { setAllTo(''); if (REPEAT[t]) { setEvery((e) => { const n = { ...e }; for (const f of shown) { const v = REPEAT[t][f.type === 'keep' ? 1 : 0]; if (v === null) continue; if (v === undefined) delete n[f.id]; else n[f.id] = v; } return n; }); return; } setChoices((c) => { const n = { ...c }; for (const f of shown) { if (t === 'auto') delete n[f.id]; else n[f.id] = t; } return n; }); };
  const fromJson = (r) => { setChoices((c) => ({ ...c, ...r.choices })); setEvery((e) => { const n = { ...e }; for (const id of Object.keys(r.choices)) delete n[id]; return { ...n, ...r.every }; }); setDates((d) => ({ ...d, ...r.dates })); if (Object.keys(r.rules).length) { setUseRules(true); setRules((x) => ({ ...x, ...r.rules })); } if (r.records) setTotal(r.records); if (r.perPage) setSize(r.perPage); };
  return <div className="typed two" data-testid="typed-step"><div className="typed-main">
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
        <label className="row"><span className="muted">Records in total</span><NumBox min={1} max={100000} value={total} onChange={setTotal} style={{ width: 80 }} aria-label="Records in total" /></label>
        <label className="row"><span className="muted">Per page</span><NumBox min={1} max={10000} value={size} onChange={setSize} style={{ width: 70 }} aria-label="Records per page" /></label>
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
    <div className="row" style={{ gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
      <span className="row typed-find"><Icon n="search" s={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find in ${res.fields.length} fields`} aria-label="Find a field" data-testid="field-find" spellCheck={false} /></span>
      <select value={allTo} onChange={(e) => setAll(e.target.value)} aria-label="Set all fields" data-testid="set-all" disabled={mode === 'json' || !shown.length} style={{ width: 190 }}><option value="">{q.trim() ? `Set these ${shown.length} to…` : 'Set all to…'}</option>
        <optgroup label="Becomes"><option value="keep">Keep as is</option><option value="auto">Automatic</option></optgroup>{hasList && <optgroup label="Repeats"><option value="r-like">As in the sample</option><option value="r-random">Random</option><option value="r-never">Never (unique)</option><option value="r-same">Same in all</option></optgroup>}</select>
      {before && !touched ? <button type="button" className="btn sm" onClick={unreset} data-testid="fields-unreset" title="Bring back what you had set"><Icon n="undo" s={13} />Undo reset</button>
        : <button type="button" className="btn sm" disabled={!touched} onClick={reset} data-testid="fields-reset" title="Every field back to how it was when this list opened"><Icon n="refresh" s={13} />Reset</button>}
      <span className="grow" />
      <span className="seg" role="group" aria-label="Show the rules as"><button type="button" className={mode === 'table' ? 'on' : ''} aria-pressed={mode === 'table'} onClick={() => setMode('table')}>Table</button><button type="button" className={mode === 'json' ? 'on' : ''} aria-pressed={mode === 'json'} onClick={() => setMode('json')} data-testid="rules-as-json">JSON</button></span>
    </div>
    {mode === 'json' ? <JsonRules json={json} fields={res.fields} onApply={fromJson} /> : <div className="typed-fields" style={{ '--h': useRules ? '330px' : '270px' }}>
      <table className="tbl" style={{ width: '100%', fontSize: 12.5 }} data-testid="field-table">
        <thead><tr><th style={{ textAlign: 'left' }}>Field</th><th style={{ textAlign: 'left' }}>Your sample</th><th style={{ textAlign: 'left' }}>Becomes</th><th />{hasList && <th style={{ textAlign: 'left' }} title="How often the same value comes back from record to record">Repeats</th>}{useRules && <><th style={{ textAlign: 'left' }}>Data type</th><th style={{ textAlign: 'left' }}>In sample</th><th>Required</th><th title="The field may be null or empty. Generated data is then sometimes empty (about 1 in 5)">Null ok</th><th>Min</th><th>Max</th></>}</tr></thead>
        <tbody>{!shown.length && <tr><td colSpan={11} className="muted">No field has that name.</td></tr>}{shown.map((f, i, all) => <Fragment key={f.id}>
          {(i === 0 || all[i - 1].group !== f.group) && all.some((x) => x.group !== f.group) && <tr key={'g' + f.group}><td colSpan={useRules ? 11 : 5} className="muted" style={{ fontSize: 11 }}>{f.group}</td></tr>}
          <tr key={f.id} data-field={f.key}>
            <td><FieldName f={f} /></td><td className="muted"><span title={String(f.values[0] ?? '')}>{short(an.kind === 'xml' ? unXml(String(f.values[0] ?? '')) : f.values[0], 22)}</span>{hasList && differ(f) && <span className="differ">{differ(f)}</span>}</td>
            <td className="mono">{f.type === 'keep' || (f.type === 'pick' && f.every === 'like') ? <span className="muted">{hasList && varied(f) && f.every !== 'one' ? (f.every === 'random' ? 'one of the sample’s values' : 'the sample’s values in turn') : short(an.kind === 'xml' ? unXml(String(f.values[0] ?? '')) : f.values[0])}</span> : short(previewValue(tokenFor(f.c, true) || '', f.id + '1'), 34)}</td>
            <td><select value={f.type} onChange={(e) => setChoices({ ...choices, [f.id]: e.target.value })} aria-label={'Type of ' + labelOf(f)} style={{ maxWidth: 140 }}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}{v === f.auto ? ' (auto)' : ''}</option>)}</select>{f.type === 'date' && <button type="button" className="btn sm ghost" data-testid={'date-open-' + f.key} aria-expanded={openDate === f.id} onClick={() => setOpenDate(openDate === f.id ? null : f.id)} title="Choose how the dates are picked">{dates[f.id] ? 'Date rule ✓' : 'Date rule'}</button>}</td>
            {hasList && <td><Repeats f={f} value={f.every} like={f.n > 1} doubles={varied(f) && new Set(f.rows.map(String)).size < f.n} onChange={(v) => setEvery((e) => { const n = { ...e }; if (v === undefined) delete n[f.id]; else n[f.id] = v; return n; })} disabled={!f.id.startsWith('row:') || (f.type === 'keep' && !varied(f)) || !!dates[f.id]} why={!f.id.startsWith('row:') ? 'once per answer' : f.type === 'keep' ? 'same in all' : dates[f.id] ? 'set by the date rule' : 'once per answer'} /></td>}
          
            {useRules && (() => { const r = ruleOf(f.id), n = infoById[f.id] || {}; return <>
              <td><select value={r.type} onChange={(e) => setRule(f.id, { type: e.target.value })} aria-label={'Data type of ' + labelOf(f)} style={{ width: 146 }}>{RULE_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
              <td className="muted" style={{ whiteSpace: 'nowrap', fontSize: 11.5 }} title="In how many of the sample's records the field appeared">{n.seen}/{n.rows}{n.empties ? ` · empty ${n.empties}` : ''}</td>
              <td style={{ textAlign: 'center' }}><input type="checkbox" checked={r.required} onChange={(e) => setRule(f.id, { required: e.target.checked })} aria-label={'Required: ' + labelOf(f)} /></td>
              <td style={{ textAlign: 'center' }}><input type="checkbox" checked={r.nullable} onChange={(e) => setRule(f.id, { nullable: e.target.checked })} aria-label={'Null ok: ' + labelOf(f)} /></td>
              <td><input type="number" min="0" placeholder="none" value={r.min ?? ''} onChange={(e) => setRule(f.id, { min: numOrNull(e.target.value) })} style={{ width: 62 }} aria-label={'Minimum length of ' + labelOf(f)} /></td>
              <td><input type="number" min="0" placeholder="none" value={r.max ?? ''} onChange={(e) => setRule(f.id, { max: numOrNull(e.target.value) })} style={{ width: 62 }} aria-label={'Maximum length of ' + labelOf(f)} /></td></>; })()}
          </tr>
        </Fragment>)}</tbody></table></div>}
    {follows && <div className="muted" style={{ fontSize: 12, marginTop: 6 }} data-testid="follows">Your sample has {res.list.count.toLocaleString()} records, the mock {total.toLocaleString()}. Fields that repeat “As in the sample” start again after record {(res.fields[0]?.used || res.list.count).toLocaleString()}.</div>}
    {(() => { const f = res.fields.find((x) => x.id === openDate && x.type === 'date'); if (!f) return null; return <div style={{ marginTop: 8 }}>
      <div className="muted" style={{ fontSize: 12 }}>Dates of <b>{labelOf(f)}</b></div>
      <DateRule values={f.values.map((v) => String(v).slice(0, 10)).filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))} from={dates[f.id]?.from || f.c.from || '2025-01-01'} to={dates[f.id]?.to || f.c.to || '2025-12-31'} st={dates[f.id]} onChange={(st) => setDates((d) => ({ ...d, [f.id]: st }))} total={hasList ? total : 0} hasList={hasList} /></div>; })()}
    </div><div className="typed-side"><div className="row" style={{ fontSize: 11.5, margin: '6px 0 2px', gap: 8 }}><span className="muted">What one call returns (the first {hasList ? 'records' : 'lines'})</span><span className="grow" />
      <button type="button" className="icon-btn" data-testid="sample-taller" aria-expanded={tall} aria-label={tall ? 'Show less of the answer' : 'Show more of the answer'} title={tall ? 'Show less' : 'Show more'} onClick={() => setTall((t) => !t)}><Icon n={tall ? 'shrink' : 'expand'} s={14} /></button></div>
    <pre className={'mono typed-out' + (tall ? ' tall' : '')} tabIndex={0} aria-label="What one call returns" data-testid="typed-sample">{sample}</pre></div>
  </div>;
}
