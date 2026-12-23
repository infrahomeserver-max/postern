// Request filters: dates and timestamps, echo, allowed values, date ranges. Generic: no parameter or field name is built in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFilters, checkFilters, applyFilters, parseTs, formatLike } from '../server/mockfilters.js';

test('parseTs: dates, timestamps, milliseconds, microseconds, offsets, and a "+" that arrived as a space', () => {
  assert.equal(parseTs('2026-12-15', 'start').ms, Date.UTC(2026, 11, 15));
  assert.equal(parseTs('2026-12-15', 'end').ms, Date.UTC(2026, 11, 15, 23, 59, 59, 999));
  assert.equal(parseTs('2026-12-15T00:00:00.000-06:00').ms, Date.UTC(2026, 11, 15, 6));
  assert.equal(parseTs('2026-12-15T23:59:59.999999-06:00').ms, Date.UTC(2026, 11, 16, 5, 59, 59, 999));
  assert.equal(parseTs('2026-12-15T10:30:00Z').ms, Date.UTC(2026, 11, 15, 10, 30));
  assert.equal(parseTs('2026-12-15T10:30:00 05:30').ms, Date.UTC(2026, 11, 15, 5), 'a space before the offset is a "+"');
  assert.equal(parseTs('2026-12-15 10:30').ms, Date.UTC(2026, 11, 15, 10, 30), 'a space-separated time is not an offset');
  for (const bad of ['', 'abc', '2026-02-30', '2026-13-01', '2026-12-15T25:00:00Z', '15/12/2026']) assert.equal(parseTs(bad), null, bad);
});
test('formatLike keeps the shape of the old value: separator, seconds, decimals, time zone', () => {
  const rnd = () => 0.5; const ms = Date.UTC(2026, 11, 15, 15, 39, 10, 211);
  assert.equal(formatLike('2026-12-15T09:39:10.211-08:00', ms, 0, rnd), '2026-12-15T07:39:10.211-08:00');
  assert.equal(formatLike('2020-01-01T00:00:00.211000+00:00', ms, 0, rnd), '2026-12-15T15:39:10.211555+00:00');
  assert.equal(formatLike('2020-01-01T00:00:00Z', ms, 0, rnd), '2026-12-15T15:39:10Z');
  assert.equal(formatLike('2020-01-01', ms, 0, rnd), '2026-12-15');
  assert.equal(formatLike('2020-01-01 00:00:00', ms, -360, rnd), '2026-12-15 09:39:10');
});
test('cleanFilters keeps only known shapes and caps lists', () => {
  const f = cleanFilters([{ kind: 'param', param: ' A ', only: ['x', '', 'y'], required: 1, echo: ['f'], junk: 1 }, { kind: 'range', start: 'S', end: '', fields: ['d'] }, { kind: 'param', param: '' }, { kind: 'range' }, null, 5]);
  assert.equal(f.length, 2); assert.deepEqual(f[0], { id: '1', kind: 'param', param: 'A', only: ['x', 'y'], required: false, otherwise: '', echo: ['f'] });
  assert.deepEqual(f[1], { id: '2', kind: 'range', start: 'S', end: '', fields: ['d'] });
  assert.equal(cleanFilters(Array.from({ length: 80 }, (_, i) => ({ param: 'p' + i }))).length, 30);
  assert.equal(cleanFilters({}).length, 0);
});
test('checkFilters: allowed values, required, bad dates, end before start', () => {
  const rows = cleanFilters([{ param: 'Co!Id', only: ['RB', 'FQ'], otherwise: 'No data' }, { param: 'Must', required: true }, { kind: 'range', start: 'From', end: 'To' }]);
  assert.equal(checkFilters(rows, { 'Co!Id': 'RB', Must: '1' }), null);
  assert.equal(checkFilters(rows, { Must: '1' }), null, 'a missing optional parameter is fine');
  const bad = checkFilters(rows, { 'Co!Id': 'ZZ', Must: '1' }); assert.match(bad.message, /"ZZ" is not an allowed value for Co!Id\. Allowed: RB, FQ/); assert.equal(bad.otherwise, 'No data');
  assert.match(checkFilters(rows, { 'Co!Id': 'RB' }).message, /Must is required/);
  assert.match(checkFilters(rows, { Must: '1', From: 'yesterday' }).message, /From must be a date/);
  assert.match(checkFilters(rows, { Must: '1', From: '2026-12-16', To: '2026-12-15' }).message, /To is before From/);
  assert.match(checkFilters(rows, { 'Co!Id': '{{echo}}', Must: '1' }).message, /"echo" is not/, 'braces are removed so a value cannot be read as a template');
});
test('applyFilters: echo into XML and JSON fields, numbers stay numbers', () => {
  const rows = cleanFilters([{ param: 'Company', echo: ['wd:companycode', 'code', 'n'] }]);
  assert.equal(applyFilters('<r><wd:companycode>AA</wd:companycode><x:companycode a="1">BB</x:companycode><b>AA</b></r>', rows, { Company: 'FQ&Co' }, 'xml', 's'), '<r><wd:companycode>FQ&amp;Co</wd:companycode><x:companycode a="1">FQ&amp;Co</x:companycode><b>AA</b></r>');
  assert.deepEqual(JSON.parse(applyFilters('{"a":[{"code":"AA","n":5,"other":"AA"}]}', rows, { Company: '77' }, 'json', 's')), { a: [{ code: '77', n: 77, other: 'AA' }] });
  assert.equal(applyFilters('<r><c>AA</c></r>', rows, {}, 'xml', 's'), '<r><c>AA</c></r>', 'without the parameter nothing changes');
});
test('applyFilters: dates land inside the requested range, in the shape of the sample (decimals) and the time zone of the request, and the same request gives the same dates', () => {
  const rows = cleanFilters([{ kind: 'range', start: 'Last_Updated_Moment_Start', end: 'Last_Updated_Moment_End', fields: ['wd:updatedmoment'] }]);
  const body = Array.from({ length: 40 }, () => '<wd:updatedmoment>2026-12-15T09:39:10.211-08:00</wd:updatedmoment>').join('\n');
  const q = { Last_Updated_Moment_Start: '2026-12-15T00:00:00.000-06:00', Last_Updated_Moment_End: '2026-12-15T23:59:59.999-06:00' };
  const a = applyFilters(body, rows, q, 'xml', 'seed'); const times = [...a.matchAll(/<wd:updatedmoment>([^<]+)</g)].map((m) => m[1]);
  assert.equal(times.length, 40);
  for (const t of times) { assert.match(t, /^2026-12-15T\d\d:\d\d:\d\d\.\d{3}-06:00$/, t); const ms = parseTs(t).ms; assert.ok(ms >= Date.UTC(2026, 11, 15, 6) && ms <= Date.UTC(2026, 11, 16, 5, 59, 59, 999), t); }
  assert.ok(new Set(times).size > 30, 'they are not all the same moment');
  assert.equal(applyFilters(body, rows, q, 'xml', 'seed'), a, 'repeatable');
  assert.notEqual(applyFilters(body, rows, { ...q, Last_Updated_Moment_End: '2026-12-16' }, 'xml', 'seed'), a, 'another range, other dates');
  const micro = applyFilters('{"t":"2020-01-01T00:00:00.123456Z"}', cleanFilters([{ kind: 'range', start: 'a', end: 'b', fields: ['t'] }]), { a: '2026-12-15', b: '2026-12-15' }, 'json', 's');
  assert.match(JSON.parse(micro).t, /^2026-12-15T\d\d:\d\d:\d\d\.\d{6}Z$/, 'microseconds stay microseconds; a date alone as the end means the whole day');
});
test('a range with only one end uses one day from it; a "+" offset typed in a URL still works', () => {
  const rows = cleanFilters([{ kind: 'range', start: 'a', end: 'b', fields: ['t'] }]);
  const r = applyFilters('{"t":"2020-01-01T00:00:00+00:00"}', rows, { a: '2026-12-15T10:00:00 05:30' }, 'json', 's'); const t = parseTs(JSON.parse(r).t).ms;
  assert.ok(t >= Date.UTC(2026, 11, 15, 4, 30) && t < Date.UTC(2026, 11, 16, 4, 30));
});
