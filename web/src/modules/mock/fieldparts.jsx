import { NumBox } from '../../ui.jsx';

/** Company › WID: where a field sits, so ten fields called WID can be told apart. */
export const partsOf = (path, key) => { const p = String(path || key).replace(/\(\d+\)/g, '').split(/[/]|\.(?![^[]*\])/).filter(Boolean).map((x) => x.replace(/^@/, '').replace(/^[^[]+\[([^\]]+)\]$/, '$1').replace(/\[\]$/, '')); return p.length ? p : [key]; };
export const labelOf = (f) => partsOf(f.path, f.key).join(' › ');
export function FieldName({ f }) {
  const p = partsOf(f.path, f.key), last = p.pop();
  return <span className="fname" title={f.path || f.key}>{p.length > 0 && <span className="muted fname-in"><bdi>{p.join(' › ')} ›</bdi></span>}<b>{last}</b>{f.attr && <span className="muted fname-attr" title="An attribute of the tag, written inside < >">attribute</span>}</span>;
}
/** How often a value comes back from record to record. */
export function Repeats({ f, value, onChange, disabled, why, like, doubles }) {
  if (disabled) return <span className="muted" style={{ fontSize: 11.5 }}>{why}</span>;
  if (f.type === 'keep') return <select value={value || ''} aria-label={'Repeats of ' + labelOf(f)} data-testid="repeats" onChange={(e) => onChange(e.target.value || undefined)} style={{ width: 150 }}>
    <option value="" title="Record by record, then from the start again">As in the sample</option>{doubles && <option value="values" title="1, 1, 2, 3 becomes 1, 2, 3, 1, 2, 3 …">Each value once</option>}<option value="random">Random from the sample</option><option value="one">Same in all</option></select>;
  const kind = value === undefined ? '' : value === 'like' ? 'like' : value === 0 ? 'never' : value === 1 ? 'same' : 'after';
  return <span className="row" style={{ gap: 5 }}><select value={kind} aria-label={'Repeats of ' + labelOf(f)} data-testid="repeats" onChange={(e) => onChange({ '': undefined, never: 0, same: 1, after: 5, like: 'like' }[e.target.value])} style={{ width: kind === 'after' ? 90 : 150 }}>
    <option value="">Random</option>{like && <option value="like" title="Made-up values that come back the way the values of your sample do">As in the sample</option>}<option value="never">Never (unique)</option><option value="same">Same in all</option><option value="after">After…</option></select>
    {kind === 'after' && <NumBox min={2} max={100000} value={value} onChange={onChange} style={{ width: 58 }} aria-label={'Repeats after how many records: ' + labelOf(f)} title="After this many different records the values start again" />}</span>;
}
export const find = (fields, q) => { const s = q.trim().toLowerCase(); return s ? fields.filter((f) => (labelOf(f) + ' ' + (f.path || '')).toLowerCase().includes(s)) : fields; };
