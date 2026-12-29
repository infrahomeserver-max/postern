import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dynamic, seeded, DATE_STOP } from '../server/fakedata.js';
import { learnDates, dateOptsOf, stateFromLearn, effectiveDate } from '../web/src/modules/mock/datelearn.js';

const gen = (tok, count, seed = 's') => { const r = seeded(seed); return Array.from({ length: count }, (_, n) => dynamic(tok, r, n)); };

test('a plain {{$date from to}} is unchanged: a random day inside the range', () => {
  for (const d of gen('$date 2026-01-01 2026-01-05', 30)) assert.match(d, /^2026-01-0[1-5]$/);
});

test('last working day of each month, no repeats', () => {
  const d = gen('$date 2026-01-01 2026-12-31 rule=lastwork spread=once', 12);
  assert.equal(new Set(d).size, 12);
  assert.ok(d.includes('2026-01-30') && d.includes('2026-05-29') && d.includes('2026-10-30'));
  for (const x of d) { const w = new Date(x + 'T00:00:00Z').getUTCDay(); assert.ok(w >= 1 && w <= 5); }
});

test('same day every month, and a short month uses its last day', () => {
  const d = gen('$date 2026-01-01 2026-03-31 day=30 spread=once', 3);
  assert.deepEqual([...d].sort(), ['2026-01-30', '2026-02-28', '2026-03-30']);
});

test('a different day per month', () => {
  const d = gen('$date 2026-01-01 2026-03-31 days=1:25,2:27,3:30 spread=once', 3);
  assert.deepEqual([...d].sort(), ['2026-01-25', '2026-02-27', '2026-03-30']);
  const e = gen('$date 2026-01-01 2026-03-31 days=1:25,3:30', 20);
  assert.ok(e.every((x) => x === '2026-01-25' || x === '2026-03-30'), 'a month with no day gets no date');
});

test('fixed-length periods count from the first date', () => {
  const d = gen('$date 2026-01-01 2026-12-31 period=28 spread=once', 13);
  assert.equal(new Set(d).size, 13);
  assert.ok(d.includes('2026-01-28') && d.includes('2026-12-30'));
});

test('no repeats: stop, start over, or continue past the range', () => {
  const stop = gen('$date 2026-01-01 2026-02-28 rule=lastday spread=once over=stop', 4);
  assert.equal(stop[2], DATE_STOP);
  const loop = gen('$date 2026-01-01 2026-02-28 rule=lastday spread=once over=loop', 4);
  assert.ok(loop.every((x) => x !== DATE_STOP) && loop[0] === loop[2]);
  const ext = gen('$date 2026-01-01 2026-03-31 day=27 spread=once over=extend', 8);
  assert.equal(new Set(ext).size, 8);
  assert.ok(ext.some((x) => x.startsWith('2027')));
});

test('a mix draws the kinds of day in proportion', () => {
  const d = gen('$date 2026-01-01 2026-12-31 mix=eom:50,d15:50', 400);
  const eom = d.filter((x) => { const t = new Date(x + 'T00:00:00Z'); return new Date(t.getTime() + 86400000).getUTCDate() === 1; }).length;
  assert.ok(eom > 140 && eom < 260, 'about half are month ends, got ' + eom);
  assert.ok(d.every((x) => x.endsWith('-15') || new Date(new Date(x + 'T00:00:00Z').getTime() + 86400000).getUTCDate() === 1));
});

test('the 2nd working day, and the 2nd from the end', () => {
  const a = gen('$date 2026-01-01 2026-03-31 workday=2 spread=once', 3).sort();
  assert.deepEqual(a, ['2026-01-02', '2026-02-03', '2026-03-03']);
  const b = gen('$date 2026-01-01 2026-02-28 workday=-2 spread=once', 2).sort();
  assert.deepEqual(b, ['2026-01-29', '2026-02-26']);
});

test('learning from a sample', () => {
  assert.equal(learnDates(['2026-01-27', '2026-02-27', '2026-03-27', '2026-05-27']).opts, 'day=27');
  assert.equal(learnDates(['2026-01-30', '2026-02-27', '2026-03-31', '2026-04-30']).opts, 'rule=lastwork');
  assert.equal(learnDates(['2026-01-31', '2026-02-28', '2026-03-31']).opts, 'rule=lastday');
  const pm = learnDates(['2026-01-25', '2026-02-27', '2026-03-30', '2026-01-25', '2026-03-30']);
  assert.equal(pm.mode, 'permonth'); assert.equal(pm.opts, 'days=1:25,2:27,3:30');
  assert.equal(learnDates(['2026-01-01', '2026-01-29', '2026-02-26', '2026-03-26']).opts, 'period=28');
  assert.equal(learnDates(['2026-01-31', '2026-02-28', '2026-03-15', '2026-04-30', '2026-05-15', '2026-06-27', '2026-07-31', '2026-08-15', '2026-09-27', '2026-10-31']).mode, 'mix');
  assert.equal(learnDates(['2026-01-03']).mode, 'any');
  assert.equal(learnDates(['2026-01-02', '2026-02-03', '2026-03-03', '2026-04-02']).opts, 'workday=2');
  assert.equal(learnDates(['2026-01-29', '2026-02-26', '2026-03-30']).opts, 'workday=-2');
});

test('settings turn into the words after the range, and back', () => {
  assert.equal(dateOptsOf({ mode: 'any', spread: 'any' }), '');
  assert.equal(dateOptsOf({ mode: 'rule', rule: 'lastwork', spread: 'once', over: 'stop' }), 'rule=lastwork spread=once over=stop');
  const st = stateFromLearn(learnDates(['2026-01-27', '2026-02-27', '2026-03-27']));
  assert.equal(dateOptsOf(st), 'day=27');
  assert.equal(dateOptsOf({ mode: 'rule', rule: 'nthwork', nth: 7, fromEnd: false, spread: 'any' }), 'workday=7');
  assert.equal(dateOptsOf(stateFromLearn(learnDates(['2026-01-29', '2026-02-26', '2026-03-30']))), 'workday=-2');
  assert.equal(dateOptsOf(effectiveDate({ follow: true, mode: 'any', spread: 'once', over: 'stop' }, ['2026-01-27', '2026-02-27', '2026-03-27'])), 'day=27 spread=once over=stop');
});
