import { useMemo } from 'react';
import { dateSlots, dateOptions } from '../../../../server/fakedata.js';
import { learnDates, stateFromLearn, dateOptsOf, monthRows, effectiveDate, DATE_MODES, RULES, MIX_KINDS } from './datelearn.js';

const iso = (x) => Date.parse(String(x) + 'T00:00:00Z');
/** How the dates of one field are chosen. `values` are the dates in the sample, `st` the settings (undefined = untouched). */
export default function DateRule({ values, from, to, st, onChange, total, hasList }) {
  const hasSample = values.length > 0;
  const learned = useMemo(() => (hasSample ? learnDates(values) : null), [values, hasSample]);
  const base = st || { mode: 'any', spread: 'any', over: 'stop' };
  const follow = !!base.follow && hasSample;
  const cur = follow ? effectiveDate(base, values) : base;   // following the sample: the pattern it shows, kept up to date
  const set = (p) => onChange({ ...base, ...p });
  const lock = follow;
  const mode = cur.mode, mixTotal = (cur.mix || []).reduce((t, r) => t + (Number(r[1]) || 0), 0);
  const slots = useMemo(() => { const a = iso(from), b = iso(to); if (!(a <= b)) return 0; const w = dateOptsOf({ ...cur, spread: 'any' }).split(' ').filter(Boolean); return dateSlots(dateOptions(w).o, a, b).length; }, [cur, from, to]);
  const noRepeat = cur.spread === 'once' && mode !== 'mix';
  const tooFew = noRepeat && hasList && total > slots;
  const useLearned = () => onChange({ ...stateFromLearn(learned, cur), follow: false, spread: cur.spread || 'any', over: cur.over || 'stop' });
  const desc = DATE_MODES.find((m) => m[0] === mode)?.[2];
  return <div className="date-rule card" data-testid="date-rule" style={{ padding: 10, margin: '4px 0 8px' }}>
    <div className="row" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <label className="row" style={{ gap: 6 }}><b>How should dates be chosen?</b>
        <select value={mode} disabled={lock} onChange={(e) => { const m = e.target.value; set({ mode: m, ...(m === 'permonth' && !(cur.table || []).length ? { table: monthRows(from, to) } : {}), ...(m === 'mix' && !(cur.mix || []).length ? { mix: [['eom', 40], ['som', 10], ['wknd', 10], ['any', 40]] } : {}) }); }} aria-label="How dates are chosen" data-testid="date-mode" disabled={lock}>{DATE_MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="row" style={{ gap: 6, opacity: hasSample ? 1 : 0.6 }} title={hasSample ? 'The dates follow the pattern found in your sample, and change if the sample changes' : 'There are no dates in the sample to learn from'}>
        <input type="checkbox" checked={follow} disabled={!hasSample} onChange={(e) => set({ follow: e.target.checked })} data-testid="date-follow" />Follow the sample's pattern</label>
      {!hasSample && <span className="muted" style={{ fontSize: 12 }}>No sample dates here: set them yourself.</span>}
    </div>
    <div className="muted" style={{ fontSize: 12, margin: '4px 0 6px' }}>{desc}</div>
    {follow && learned && <div className="chip" data-testid="date-found" style={{ whiteSpace: 'normal', marginBottom: 6 }}>Found in your sample: {learned.evidence}</div>}
    {!follow && learned && learned.mode !== 'any' && mode !== learned.mode && !(mode === 'rule' && ['lastwork', 'firstwork', 'lastday', 'firstday', 'nthwork'].includes(learned.mode)) && <div className="chip" data-testid="date-detected" style={{ whiteSpace: 'normal', marginBottom: 6 }}>Detected from sample: {learned.evidence} <button type="button" className="btn sm ghost" onClick={useLearned}>Use this</button></div>}
    <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
      <label className="row"><span className="muted">From</span><input type="date" value={from} onChange={(e) => set({ from: e.target.value })} aria-label="Dates from" data-testid="date-from" /></label>
      <label className="row"><span className="muted">To</span><input type="date" value={to} onChange={(e) => set({ to: e.target.value })} aria-label="Dates to" data-testid="date-to" /></label>
      {mode === 'day' && <label className="row"><span className="muted">Day of the month</span><input type="number" min="1" max="31" value={cur.day ?? 27} disabled={lock} onChange={(e) => set({ day: e.target.value })} style={{ width: 64 }} aria-label="Day of the month" /></label>}
      {mode === 'rule' && <select value={cur.rule || 'lastwork'} disabled={lock} onChange={(e) => set({ rule: e.target.value })} aria-label="Month rule">{RULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
      {mode === 'rule' && cur.rule === 'nthwork' && <><input type="number" min="1" max="23" value={cur.nth ?? 2} disabled={lock} onChange={(e) => set({ nth: e.target.value })} style={{ width: 60 }} aria-label="Working day number" />
        <select value={cur.fromEnd ? 'end' : 'start'} disabled={lock} onChange={(e) => set({ fromEnd: e.target.value === 'end' })} aria-label="Counted from"><option value="start">counted from the start</option><option value="end">counted from the end</option></select></>}
      {mode === 'period' && <label className="row"><span className="muted">Days in a period</span><input type="number" min="1" max="366" value={cur.period ?? 28} disabled={lock} onChange={(e) => set({ period: e.target.value })} style={{ width: 70 }} aria-label="Days in a period" /></label>}
    </div>
    {mode === 'permonth' && <div style={{ marginTop: 6 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
        {hasSample && !lock && <button type="button" className="btn sm ghost" onClick={() => { const r = learnDates(values); onChange({ ...base, mode: 'permonth', table: r.table || monthRows(from, to) }); }}>Reset to sample</button>}
        <span className="muted" style={{ fontSize: 12 }}>{lock ? 'Following the sample.' : 'A blank month gets no date. Type over any day.'}</span></div>
      <div className="date-table" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 4 }}>
        {(cur.table || []).map((r, i) => <label key={r[0]} className="row" style={{ gap: 4 }}><span className="muted" style={{ width: 54, fontSize: 12 }}>{r[2]}</span><input type="number" min="1" max="31" value={r[1]} placeholder="—" disabled={lock} onChange={(e) => set({ table: cur.table.map((x, j) => (j === i ? [x[0], e.target.value, x[2]] : x)) })} style={{ width: 52, ...(r[1] === '' ? { borderColor: 'var(--warn, #c9a227)' } : {}) }} aria-label={'Day for ' + r[2]} /></label>)}
      </div>
      {(cur.table || []).some((r) => r[1] === '') && <div className="chip warn" style={{ marginTop: 6 }}>{(cur.table || []).filter((r) => r[1] === '').length} month(s) have no day yet, so they get no date.</div>}
    </div>}
    {mode === 'mix' && <div style={{ marginTop: 6 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {(cur.mix || []).map((r, i) => <label key={r[0]} className="row" style={{ gap: 4 }}><span className="muted">{(MIX_KINDS.find((k) => k[0] === r[0]) || [0, 'Day ' + r[0].slice(1)])[1]}</span><input type="number" min="0" max="100" step="any" value={r[1]} disabled={lock} onChange={(e) => set({ mix: cur.mix.map((x, j) => (j === i ? [x[0], e.target.value] : x)) })} style={{ width: 62 }} aria-label={'Share of ' + r[0]} />%</label>)}
        <button type="button" className="btn sm ghost" onClick={() => { const n = Number(prompt0()); if (n >= 1 && n <= 31 && !(cur.mix || []).some((x) => x[0] === 'd' + n)) set({ mix: [...(cur.mix || []), ['d' + n, 5]] }); }}>Add a day…</button>
      </div>
      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Shares add up to {Math.round(mixTotal * 10) / 10}%. They are used in proportion, so they need not be exactly 100.</div>
    </div>}
    {mode !== 'mix' && <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
      <label className="row"><span className="muted">Repeats</span><select value={cur.spread || 'any'} onChange={(e) => set({ spread: e.target.value })} aria-label="Repeats" data-testid="date-spread"><option value="any">Dates may repeat</option><option value="once">No date repeats</option></select></label>
      <span className="muted" style={{ fontSize: 12 }} data-testid="date-slots">{slots} date{slots === 1 ? '' : 's'} fit between From and To.</span>
    </div>}
    <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!base.caller} onChange={(e) => set({ caller: e.target.checked })} data-testid="date-caller" />The caller sets the range</label>
      {base.caller && <><label className="row"><span className="muted">Start parameter</span><input className="mono" value={base.callerFrom ?? 'from'} onChange={(e) => set({ callerFrom: e.target.value })} style={{ width: 110 }} aria-label="Start parameter" data-testid="date-caller-from" spellCheck={false} /></label>
        <label className="row"><span className="muted">End parameter</span><input className="mono" value={base.callerTo ?? 'to'} onChange={(e) => set({ callerTo: e.target.value })} style={{ width: 110 }} aria-label="End parameter" data-testid="date-caller-to" spellCheck={false} /></label>
        <span className="muted" style={{ fontSize: 12 }}>A call with <code>?{base.callerFrom ?? 'from'}=2026-03-01&amp;{base.callerTo ?? 'to'}=2026-03-31</code> gets dates in March, chosen by the rule above. Without them, From and To count.</span></>}
    </div>
    {tooFew && <div className="card" data-testid="date-toofew" style={{ padding: 8, marginTop: 8 }}>
      <div className="chip warn" role="alert" style={{ whiteSpace: 'normal' }}>You ask for {total} records but only {slots} different dates fit. What should the extra {total - slots} get?</div>
      {[['stop', `Return only ${slots} records`], ['loop', 'Start over from the first date'], ['extend', 'Continue past To (the same rule, the following years)']].map(([v, l]) => <label key={v} className="row" style={{ marginTop: 4 }}><input type="radio" name="over" checked={(cur.over || 'stop') === v} onChange={() => set({ over: v })} />{l}</label>)}
    </div>}
  </div>;
}
function prompt0() { try { return window.prompt('Which day of the month (1 to 31)?', '27') || ''; } catch { return ''; } }
