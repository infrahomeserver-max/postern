// Learn how the dates of a sample were chosen, so the mock can choose them the same way.
// learnDates(['2026-01-30', ...]) -> { mode, opts, confidence, evidence, table?, mix? }
//   mode: 'day' | 'lastwork' | 'firstwork' | 'lastday' | 'firstday' | 'period' | 'permonth' | 'mix' | 'any'
//   opts: the extra words for {{$date from to <opts>}}
const pad2 = (n) => String(n).padStart(2, '0');
const dimOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m is 1-12
const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)); if (!m) return null; const y = +m[1], mo = +m[2], d = +m[3]; if (mo < 1 || mo > 12 || d < 1 || d > dimOf(y, mo)) return null; return { y, m: mo, d, ms: Date.UTC(y, mo - 1, d), dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() }; };
const lastWork = (y, m) => { let d = dimOf(y, m); const w = (x) => new Date(Date.UTC(y, m - 1, x)).getUTCDay(); while (w(d) === 0 || w(d) === 6) d--; return d; };
const firstWork = (y, m) => { let d = 1; const w = (x) => new Date(Date.UTC(y, m - 1, x)).getUTCDay(); while (w(d) === 0 || w(d) === 6) d++; return d; };
const nthWorkOf = (y, m, d) => { const last = dimOf(y, m); const days = []; for (let x = 1; x <= last; x++) { const w = new Date(Date.UTC(y, m - 1, x)).getUTCDay(); if (w !== 0 && w !== 6) days.push(x); } const i = days.indexOf(d); return i < 0 ? null : [i + 1, i - days.length]; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function learnDates(values) {
  const ds = values.map(parse).filter(Boolean); const n = ds.length;
  if (n < 3) return { mode: 'any', opts: '', confidence: 30, evidence: 'Only ' + n + ' date' + (n === 1 ? '' : 's') + ' in the sample, too few to see a pattern. Any day in the range is used.' };
  const all = (f) => ds.every(f);
  const months = new Set(ds.map((d) => d.y * 12 + d.m)).size;
  if (all((d) => d.d === dimOf(d.y, d.m)) && months > 1) return { mode: 'lastday', opts: 'rule=lastday', confidence: 100, evidence: `All ${n} dates are the last day of their month.` };
  if (all((d) => d.d === 1) && months > 1) return { mode: 'firstday', opts: 'rule=firstday', confidence: 100, evidence: `All ${n} dates are the first day of their month.` };
  if (all((d) => d.d === lastWork(d.y, d.m)) && months > 1) return { mode: 'lastwork', opts: 'rule=lastwork', confidence: 100, evidence: `All ${n} dates are the last working day (Monday to Friday) of their month.` };
  if (all((d) => d.d === firstWork(d.y, d.m)) && months > 1) return { mode: 'firstwork', opts: 'rule=firstwork', confidence: 100, evidence: `All ${n} dates are the first working day (Monday to Friday) of their month.` };
  const day0 = ds[0].d;
  if (months > 1 && all((d) => d.d === day0 || (d.d === dimOf(d.y, d.m) && day0 > d.d))) return { mode: 'day', opts: 'day=' + day0, confidence: 100, evidence: `All ${n} dates fall on day ${day0} of the month (a shorter month uses its last day).` };
  if (months > 1) {   // the same working day counted from the start (2nd, 7th …) or from the end (2nd last …) of every month
    const ns = ds.map((d) => nthWorkOf(d.y, d.m, d.d));
    if (ns.every(Boolean)) {
      const st = ns[0][0], en = ns[0][1];
      if (ns.every((x) => x[0] === st)) return { mode: 'nthwork', opts: 'workday=' + st, confidence: 100, evidence: `All ${n} dates are working day number ${st} (Monday to Friday) of their month.` };
      if (ns.every((x) => x[1] === en)) return { mode: 'nthwork', opts: 'workday=' + en, confidence: 100, evidence: `All ${n} dates are the working day ${-en}${-en === 1 ? '' : ' (counted'} from the end of their month${-en === 1 ? '' : ')'}.` };
    }
  }
  const uniq = [...new Set(ds.map((d) => d.ms))].sort((a, b) => a - b);
  if (uniq.length >= 4) {
    const gaps = uniq.slice(1).map((x, i) => Math.round((x - uniq[i]) / 86400000));
    if (gaps.every((g) => g === gaps[0]) && gaps[0] >= 7) return { mode: 'period', opts: 'period=' + gaps[0], confidence: 100, evidence: `The dates are ${gaps[0]} days apart, every time: ${uniq.length} fixed-length periods.` };
  }
  // a day for each month: one day per month (or per year and month) in the whole sample
  const byYm = new Map(), byM = new Map();
  for (const d of ds) { const k = `${d.y}-${pad2(d.m)}`; if (!byYm.has(k)) byYm.set(k, new Set()); byYm.get(k).add(d.d); if (!byM.has(d.m)) byM.set(d.m, new Set()); byM.get(d.m).add(d.d); }
  const perMonthCount = new Map(); for (const d of ds) { const k = `${d.y}-${pad2(d.m)}`; perMonthCount.set(k, (perMonthCount.get(k) || 0) + 1); }
  const confirmed = [...perMonthCount.values()].some((c) => c >= 2);   // a month seen twice with the same day proves the day belongs to the month
  const distinctDays = new Set([...byYm.values()].map((s) => [...s][0])).size;
  if (byYm.size >= 3 && [...byYm.values()].every((s) => s.size === 1) && distinctDays > 1 && (confirmed || (byYm.size >= 4 && distinctDays > byYm.size * 0.6))) {
    const sameAcrossYears = [...byM.values()].every((s) => s.size === 1);
    const table = sameAcrossYears ? [...byM.entries()].sort((a, b) => a[0] - b[0]).map(([m, s]) => [String(m), [...s][0], MON[m - 1]]) : [...byYm.entries()].sort().map(([k, s]) => [k, [...s][0], MON[+k.slice(5) - 1] + ' ' + k.slice(0, 4)]);
    return { mode: 'permonth', opts: 'days=' + table.map((t) => t[0] + ':' + t[1]).join(','), confidence: 100, table, evidence: `Each month has its own day (${table.slice(0, 4).map((t) => t[2] + ' ' + t[1]).join(', ')}…) and every date in that month uses it.` };
  }
  // a mix: month end, month start, weekends and a few favourite days, as shares of the sample
  const cats = new Map(); const add = (k) => cats.set(k, (cats.get(k) || 0) + 1);
  const dayCount = new Map(); for (const d of ds) dayCount.set(d.d, (dayCount.get(d.d) || 0) + 1);
  for (const d of ds) {
    if (d.d === dimOf(d.y, d.m)) add('eom'); else if (d.d === 1) add('som'); else if (dayCount.get(d.d) >= Math.max(3, n * 0.08)) add('d' + d.d); else if (d.dow === 0 || d.dow === 6) add('wknd'); else add('any');
  }
  const covered = n - (cats.get('any') || 0); const pct = Math.round((covered / n) * 100);
  if (pct >= 60 && cats.size <= 8) {
    const mix = [...cats.entries()].sort((a, b) => b[1] - a[1]).map(([k, c]) => [k, Math.round((c / n) * 1000) / 10]);
    const label = { eom: 'month end', som: 'month start', wknd: 'weekends', any: 'any other day' };
    return { mode: 'mix', opts: 'mix=' + mix.map(([k, p]) => k + ':' + p).join(','), confidence: pct, mix, evidence: `A mix: ${mix.map(([k, p]) => `${p}% ${label[k] || 'day ' + k.slice(1)}`).join(', ')}.` };
  }
  return { mode: 'any', opts: '', confidence: 100 - pct, evidence: `The dates look scattered: no month rule, fixed day or fixed gap fits. Any day in the range is used.` };
}

/* ---- the settings the person edits -> the words after the range in {{$date from to …}} ---- */
export const DATE_MODES = [
  ['any', 'Random day', 'Each record gets a random day between From and To. This is what a sample gets by default.'],
  ['day', 'Fixed day each month', 'For example the 27th. A month that is too short uses its last day.'],
  ['rule', 'Month start or end', 'The first or last day of a month, the first or last working day (Monday to Friday), or the 2nd, 7th … working day.'],
  ['permonth', 'Day set per month', 'For example Jan 25, Feb 27, Mar 30. Fill the table from the sample, then type over any day.'],
  ['period', 'Fiscal periods', 'For example 13 periods of 28 days: each date is the last day of a period, counted from From.'],
  ['mix', 'Mixed dates', 'Shares for month end, month start, weekends and special days such as the 15th or the 27th.'],
];
export const RULES = [['lastwork', 'Last working day'], ['firstwork', 'First working day'], ['nthwork', 'Working day number …'], ['lastday', 'Last day of the month'], ['firstday', 'First day of the month']];
export const MIX_KINDS = [['eom', 'Month end'], ['som', 'Month start'], ['wknd', 'Weekends'], ['any', 'Any other day']];
/** st: { mode, day, rule, table:[[key,day]], period, mix:[[kind,share]], spread:'any'|'once', over:'stop'|'loop'|'extend' } */
export function dateOptsOf(st) {
  if (!st) return '';
  const w = [];
  if (st.mode === 'day') w.push('day=' + (Number(st.day) || 1));
  else if (st.mode === 'rule') w.push(st.rule === 'nthwork' ? 'workday=' + (st.fromEnd ? -1 : 1) * Math.max(1, Math.trunc(Number(st.nth) || 2)) : 'rule=' + (st.rule || 'lastwork'));
  else if (st.mode === 'permonth') { const t = (st.table || []).filter((r) => Number(r[1]) > 0); if (t.length) w.push('days=' + t.map((r) => r[0] + ':' + Number(r[1])).join(',')); }
  else if (st.mode === 'period') w.push('period=' + (Number(st.period) || 28));
  else if (st.mode === 'mix') { const m = (st.mix || []).filter((r) => Number(r[1]) > 0); if (m.length) w.push('mix=' + m.map((r) => r[0] + ':' + Number(r[1])).join(',')); }
  if (st.mode !== 'any' && st.mode !== 'mix' && st.spread === 'once') { w.push('spread=once'); if (st.over && st.over !== 'loop') w.push('over=' + st.over); }
  if (st.mode === 'any' && st.spread === 'once') { w.push('spread=once'); if (st.over && st.over !== 'loop') w.push('over=' + st.over); }
  if (st.caller) { const n = (v) => String(v || '').replace(/[^\w.$-]/g, ''); if (n(st.callerFrom ?? 'from')) w.push('from=' + n(st.callerFrom ?? 'from')); if (n(st.callerTo ?? 'to')) w.push('to=' + n(st.callerTo ?? 'to')); }   // the caller's own query parameters set the range
  return w.join(' ');
}
/** A learned result -> editable settings. */
export function stateFromLearn(r, prev = {}) {
  const st = { ...prev, mode: 'any' };
  if (r.mode === 'day') Object.assign(st, { mode: 'day', day: Number(/day=(\d+)/.exec(r.opts)[1]) });
  else if (['lastwork', 'firstwork', 'lastday', 'firstday'].includes(r.mode)) Object.assign(st, { mode: 'rule', rule: r.mode });
  else if (r.mode === 'nthwork') { const k = Number(/workday=(-?\d+)/.exec(r.opts)[1]); Object.assign(st, { mode: 'rule', rule: 'nthwork', nth: Math.abs(k), fromEnd: k < 0 }); }
  else if (r.mode === 'period') Object.assign(st, { mode: 'period', period: Number(/period=(\d+)/.exec(r.opts)[1]) });
  else if (r.mode === 'permonth') Object.assign(st, { mode: 'permonth', table: r.table.map((t) => [t[0], t[1], t[2]]) });
  else if (r.mode === 'mix') Object.assign(st, { mode: 'mix', mix: r.mix.map((m) => [m[0], m[1]]) });
  return st;
}
/** The months a range covers, as table rows with a blank day: for a per-month table the person types into. */
export function monthRows(from, to) {
  const a = parse(from), b = parse(to); if (!a || !b) return MON.map((n, i) => [String(i + 1), '', n]);
  const rows = []; let y = a.y, m = a.m; while ((y < b.y || (y === b.y && m <= b.m)) && rows.length < 120) { rows.push([`${y}-${pad2(m)}`, '', MON[m - 1] + ' ' + y]); if (++m > 12) { m = 1; y++; } }
  return rows.length <= 12 ? rows.map((r) => [String(+r[0].slice(5)), '', r[2]]) : rows;
}

/** The settings the dates really use: with "follow the sample" on, the pattern learned from the sample (it changes when the sample does); From, To and Repeats stay the person's own. */
export function effectiveDate(st, values) {
  if (!st || !st.follow || !values.length) return st;
  const r = learnDates(values); return { ...stateFromLearn(r, st), follow: true };
}
