// Mocks: routes that never answer, the Insert menu, dates from the caller, the list of mocks shared by others.
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { clashes, coversPath } from '../web/src/modules/mock/clash.js'; import { PLACEHOLDERS, exampleOf, findPlaceholders } from '../web/src/modules/mock/placeholders.js';
import { callerDates, dynamic, seeded } from '../server/fakedata.js'; import { dateOptsOf } from '../web/src/modules/mock/datelearn.js';
import { start, client, tmpDir } from './lib/server.mjs';

test('a route is reported only when one above it takes all its calls', () => {
  const r = (id, method, path, x = {}) => ({ id, method, path, ...x }); const hit = (...rs) => Object.fromEntries(Object.entries(clashes(rs)).map(([k, v]) => [k, v.id]));
  assert.deepEqual(hit(r('a', 'GET', '/users'), r('b', 'GET', '/users/')), { b: 'a' }); assert.deepEqual(hit(r('a', 'GET', '/users'), r('b', 'POST', '/users')), {}); assert.deepEqual(hit(r('a', 'ANY', '/users'), r('b', 'POST', '/users')), { b: 'a' }); assert.deepEqual(hit(r('a', 'POST', '/users'), r('b', 'ANY', '/users')), {});
  assert.deepEqual(hit(r('a', 'GET', '/u/:id'), r('b', 'GET', '/u/me')), { b: 'a' }); assert.deepEqual(hit(r('a', 'GET', '/u/me'), r('b', 'GET', '/u/:id')), {}); assert.deepEqual(hit(r('a', 'GET', '/u/:id'), r('b', 'GET', '/u/:name')), { b: 'a' });
  assert.deepEqual(hit(r('a', 'GET', '/x', { enabled: false }), r('b', 'GET', '/x')), {}); assert.deepEqual(hit(r('a', 'GET', '/x'), r('b', 'GET', '/x', { enabled: false })), {});
  assert.deepEqual(hit(r('a', 'POST', '/', { soapOperation: 'Get' }), r('b', 'POST', '/', { soapOperation: 'Put' })), {}); assert.deepEqual(hit(r('a', 'POST', '/', { soapOperation: 'Get' }), r('b', 'POST', '/', { soapOperation: 'Get' })), { b: 'a' });
  assert.ok(coversPath('/f/*', '/f/a/b') && coversPath('/f/*', '/f') && !coversPath('/f/a', '/f/*') && !coversPath('/f/:x', '/f/*'));
});
test('the Insert menu: every entry is unique and has an example', () => {
  const all = PLACEHOLDERS.flatMap((g) => g.items); assert.ok(all.length > 30); assert.equal(new Set(all.map((p) => p.token)).size, all.length);
  for (const p of all) { const e = exampleOf(p); assert.ok(e && !e.includes('{{'), p.token); } assert.equal(findPlaceholders('zzz').length, 0); assert.ok(findPlaceholders('lastwork')[0].items.length === 1);
});
test('from= and to= in a date take the range from the request', () => {
  const T = '$date 2026-01-01 2026-12-31 rule=lastwork from=start to=end ~null=5';
  assert.equal(callerDates(T, { start: '2026-03-01', end: '2026-03-31T10:00:00Z' }), '$date 2026-03-01 2026-03-31 rule=lastwork ~null=5'); assert.equal(callerDates(T, {}), '$date 2026-01-01 2026-12-31 rule=lastwork ~null=5');
  assert.equal(callerDates('$date 2026-01-01 2026-12-31 from=a to=b', { a: '2027-05-05' }), '$date 2027-05-05 2027-05-05'); assert.equal(callerDates('$date 2026-01-01 2026-12-31 from=a to=b', { b: '2026-02-01' }), '$date 2026-01-01 2026-02-01');
  assert.equal(callerDates('$date 2026-01-01 2026-12-31 from=a to=b', { a: '1900-01-01', b: '9999-12-31' }), '$date 2026-01-01 2026-12-31'); assert.throws(() => callerDates(T, { start: '2026-02-30' }), (e) => e.badDate); assert.throws(() => callerDates(T, { start: '2026-04-01', end: '2026-03-01' }), /end is before start/);
  assert.equal(callerDates('$name from=x', { x: '1' }), '$name from=x'); assert.equal(dateOptsOf({ mode: 'rule', rule: 'lastwork', caller: true, callerFrom: 'a }}b', callerTo: 'z' }), 'rule=lastwork from=ab to=z'); assert.equal(dateOptsOf({ mode: 'any' }), '');
  const a = dynamic('$date 2026-01-01 2026-12-31 rule=lastwork spread=once', seeded('x'), 3); assert.equal(a, dynamic('$date 2026-01-01 2026-12-31 rule=lastwork spread=once', seeded('y'), 3), 'the kept order gives the same date again');
});
test('real server: the caller gets dates by the rule, inside the range that was asked for', async () => {
  const s = await start(tmpDir('dates')); try { const c = client(s.base); await c.register('ann'); const id = 'd'.repeat(24);
    await c('PUT', '/api/docs/mock/' + id, { name: 'D', enabled: true, routes: [{ id: 'r', method: 'GET', path: '/x', enabled: true, status: 200, headers: [], paging: { enabled: true, style: 'offset', total: 200, size: 50 }, body: '{"rows":[\n{{#each records}}\n{"d":"{{$date 2026-01-01 2026-12-31 rule=lastwork from=from to=to}}"}{{@comma}}\n{{/each}}\n]}' }] });
    const get = async (q) => c('GET', `/mock/${id}/x${q}`); let r = await get('?from=2027-03-01&to=2027-04-30'); const ds = new Set(r.json.rows.map((x) => x.d)); assert.deepEqual([...ds].sort(), ['2027-03-31', '2027-04-30']); r = await get(''); assert.ok(r.json.rows.every((x) => x.d.startsWith('2026-')));
    r = await get('?from=soon'); assert.equal(r.status, 400); assert.match(r.json.error, /from must be a date/); const t = Date.now(); r = await get('?from=0001-01-01&to=9999-12-31&limit=10000'); assert.equal(r.status, 200); assert.ok(Date.now() - t < 1500, 'an endless range stays quick'); } finally { await s.stop(); }
});
