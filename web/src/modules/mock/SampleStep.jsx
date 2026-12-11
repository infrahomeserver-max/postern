import { Fragment, useEffect, useMemo, useState } from 'react';
import { analyse, build, fieldsOf, previewValue, tokenFor, TYPES, fillTemplate } from './samplegen.js';

const REGIONS = [['mixed', 'Mixed'], ['english', 'English'], ['spanish', 'Spanish'], ['french', 'French'], ['japanese', 'Japanese'], ['indian', 'Indian']];
const short = (s, n = 26) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** Typed preview: every field of the sample, what it becomes, and how many records the mock will serve. */
export default function SampleStep({ text, onChange }) {
  const an = useMemo(() => analyse(text), [text]);
  const [choices, setChoices] = useState({}); const [region, setRegion] = useState('mixed'); const [li, setLi] = useState(null);
  const [total, setTotal] = useState(250); const [size, setSize] = useState(100); const [same, setSame] = useState(true); const [nodata, setNodata] = useState(true); const [errors, setErrors] = useState(true);
  const listIndex = li ?? an.listIndex;
  const res = useMemo(() => (an.error ? null : build(an, choices, { listIndex, region })), [an, choices, listIndex, region]);
  const hasList = !!res?.list;
  useEffect(() => { if (res) onChange({ body: res.body, kind: an.kind, hasList, total, size, same, nodata, errors, stats: res.stats, warnings: res.warnings }); else onChange(null); }, [res, total, size, same, nodata, errors]); // eslint-disable-line
  const sample = useMemo(() => { if (!res) return ''; try { return fillTemplate(res.body).split('\n').slice(0, 24).join('\n'); } catch { return ''; } }, [res]);
  if (an.error) return <div className="err-text" role="alert">{an.error}</div>;
  return <div data-testid="typed-step">
    <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
      <b data-testid="typed-stats">{res.stats.replaced} replaced · {res.stats.kept} kept</b>
      {res.warnings.map((w, i) => <span key={i} className="chip warn" role="alert">{w}</span>)}
      <span className="grow" />
      <label className="row" title="Names, e-mails, cities and phone numbers come from this language / region"><span className="muted">Names</span><select value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Name region">{REGIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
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
    <div style={{ maxHeight: 250, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
      <table className="tbl" style={{ width: '100%', fontSize: 12.5 }} data-testid="field-table">
        <thead><tr><th style={{ textAlign: 'left' }}>Field</th><th style={{ textAlign: 'left' }}>Your sample</th><th style={{ textAlign: 'left' }}>Becomes</th><th /></tr></thead>
        <tbody>{res.fields.map((f, i, all) => <Fragment key={f.id}>
          {(i === 0 || all[i - 1].group !== f.group) && all.some((x) => x.group !== f.group) && <tr key={'g' + f.group}><td colSpan={4} className="muted" style={{ fontSize: 11 }}>{f.group}</td></tr>}
          <tr key={f.id} data-field={f.key}>
            <td className="mono">{short(f.key, 22)}</td><td className="muted">{short(f.values[0])}</td>
            <td className="mono">{f.type === 'keep' ? <span className="muted">{short(f.values[0])}</span> : short(previewValue(tokenFor(f.c, true) || '', f.id + '1'), 34)}</td>
            <td><select value={f.type} onChange={(e) => setChoices({ ...choices, [f.id]: e.target.value })} aria-label={'Type of ' + f.key} style={{ maxWidth: 140 }}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}{v === f.auto ? ' (auto)' : ''}</option>)}</select></td>
          </tr></Fragment>)}</tbody></table></div>
    <div className="muted" style={{ fontSize: 11.5, margin: '6px 0 2px' }}>What one call returns (first lines)</div>
    <pre className="mono" style={{ maxHeight: 130, overflow: 'auto', margin: 0, fontSize: 11.5 }} data-testid="typed-sample">{sample}</pre>
  </div>;
}
