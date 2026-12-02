import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

process.env.DEVHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));
const usage = await import('../server/usage.js');
const { docs } = await import('../server/db.js');
const today = () => new Date().toISOString().slice(0, 10);

test('incoming and outgoing calls are counted with sizes and error classes', () => {
  usage.recordIn(1, { mockId: 'm1', caller: 'carol', bytesIn: 100, bytesOut: 1000, status: 200 });
  usage.recordIn(1, { mockId: 'm1', caller: 'carol', bytesIn: 50, bytesOut: 500, status: 404 });
  usage.recordIn(1, { mockId: 'm2', caller: '192.168.1.7', bytesIn: 0, bytesOut: 10, status: 200 });
  usage.recordOut(1, { host: 'API.Acme.com:8443', bytesSent: 20, bytesRecv: 300, ok: true });
  usage.recordOut(1, { host: 'api.acme.com:8443', bytesSent: 5, bytesRecv: 0, ok: false });
  usage.recordBlocked(1);
  const s = usage.summary(1, 1);
  assert.deepEqual(s.totals.in, { calls: 3, errors: 1, bytesIn: 150, bytesOut: 1510 });
  assert.deepEqual(s.totals.out, { calls: 2, errors: 1, bytesSent: 25, bytesRecv: 300 });
  assert.equal(s.totals.blocked, 1);
  assert.deepEqual(s.byMock.map(r => [r.key, r.calls]), [['m1', 2], ['m2', 1]]);
  assert.deepEqual(s.byCaller.map(r => [r.key, r.calls]), [['carol', 2], ['192.168.1.7', 1]]);
  assert.deepEqual(s.byHost.map(r => [r.key, r.calls, r.errors]), [['api.acme.com:8443', 2, 1]]);   // host names are folded to lower case
  assert.equal(s.series.length, 1); assert.equal(s.series[0].callsIn, 3);
});
test('users never see each other\'s numbers', () => {
  usage.recordIn(2, { mockId: 'x', caller: 'z', bytesIn: 1, bytesOut: 1, status: 200 });
  assert.equal(usage.summary(2, 1).totals.in.calls, 1);
  assert.equal(usage.summary(3, 1).totals.in.calls, 0);
});
test('tables are capped so a flood of different callers or hosts cannot grow the store without bound', () => {
  for (let i = 0; i < 400; i++) usage.recordIn(4, { mockId: 'm', caller: 'c' + i, bytesIn: 1, bytesOut: 1, status: 200 });
  for (let i = 0; i < 400; i++) usage.recordOut(4, { host: 'h' + i + '.example', bytesSent: 1, bytesRecv: 1, ok: true });
  for (let i = 0; i < 400; i++) usage.recordIn(4, { mockId: 'id' + i, caller: 'c', bytesIn: 1, bytesOut: 1, status: 200 });
  const s = usage.summary(4, 1);
  const all = usage.summary(4, 1);
  assert.ok(Object.keys(usage._test.cache.get('4|' + today()).data.in.byCaller).length <= 101);
  assert.ok(Object.keys(usage._test.cache.get('4|' + today()).data.out.byHost).length <= 201);
  assert.ok(Object.keys(usage._test.cache.get('4|' + today()).data.in.byMock).length <= 201);
  assert.equal(s.totals.in.calls, 800); assert.equal(s.totals.out.calls, 400);                   // totals stay exact
  const sum = (rows) => rows.reduce((a, r) => a + r.calls, 0); assert.ok(all.byCaller.some(r => r.key === 'other'));
  assert.ok(sum(all.byCaller) <= 800);
});
test('hostile names are just keys: no prototype pollution, control characters stripped', () => {
  usage.recordIn(5, { mockId: 'm', caller: '__proto__', bytesIn: 1, bytesOut: 1, status: 200 });
  usage.recordIn(5, { mockId: 'm', caller: 'constructor', bytesIn: 1, bytesOut: 1, status: 200 });
  usage.recordOut(5, { host: 'evil\r\nhost\u0000', bytesSent: 0, bytesRecv: 0, ok: true });
  assert.equal({}.calls, undefined); assert.equal(Object.prototype.calls, undefined);
  const s = usage.summary(5, 1);
  assert.ok(s.byCaller.some(r => r.key === '__proto__' && r.calls === 1) && s.byCaller.some(r => r.key === 'constructor'));
  assert.ok(s.byHost.every(r => !/[\r\n\u0000]/.test(r.key)));
});
test('numbers are sanitised: negatives, NaN, Infinity and absurd values cannot corrupt totals', () => {
  usage.recordIn(6, { mockId: 'm', caller: 'a', bytesIn: -5, bytesOut: NaN, status: 200 });
  usage.recordIn(6, { mockId: 'm', caller: 'a', bytesIn: Infinity, bytesOut: '12abc', status: 'x' });
  usage.recordOut(6, { host: 'h', bytesSent: 1e300, bytesRecv: -1, ok: true });
  const t = usage.summary(6, 1).totals;
  assert.ok(Number.isFinite(t.in.bytesIn) && t.in.bytesIn >= 0 && Number.isFinite(t.in.bytesOut) && t.in.bytesOut === 0);
  assert.ok(t.out.bytesSent <= 2 ** 40 && t.out.bytesRecv === 0); assert.equal(t.in.calls, 2);
});
test('data survives a restart (flush to the encrypted store, reload from it)', () => {
  usage.recordIn(7, { mockId: 'persist', caller: 'p', bytesIn: 7, bytesOut: 70, status: 200 }); usage.flush();
  assert.equal(docs.get(7, 'usage', today()).in.calls, 1);
  usage._test.cache.clear();                                                                         // simulate a new process
  assert.equal(usage.summary(7, 1).totals.in.bytesOut, 70);
});
test('keep=false stops recording, and the choice persists; clear wipes data but keeps the choice', () => {
  usage.setKeep(8, false); usage.recordIn(8, { mockId: 'm', caller: 'a', bytesIn: 1, bytesOut: 1, status: 200 }); usage.recordOut(8, { host: 'h', ok: true });
  assert.equal(usage.summary(8, 1).totals.in.calls, 0); assert.equal(usage.summary(8, 1).keep, false);
  usage.setKeep(8, true); usage.recordIn(8, { mockId: 'm', caller: 'a', bytesIn: 1, bytesOut: 1, status: 200 });
  assert.equal(usage.summary(8, 1).totals.in.calls, 1);
  usage.setKeep(8, false); usage.clear(8); assert.equal(usage.summary(8, 1).totals.in.calls, 0); assert.equal(usage.keepsUsage(8), false);
  assert.equal(docs.get(8, 'usage', 'meta').keep, false);
});
test('old days are pruned after 90 days and a corrupt stored day cannot break the summary', () => {
  const old = new Date(Date.now() - 100 * 86400_000).toISOString().slice(0, 10); const recent = new Date(Date.now() - 10 * 86400_000).toISOString().slice(0, 10);
  docs.put(9, 'usage', old, { in: { calls: 5 } }); docs.put(9, 'usage', recent, { in: { calls: 'lots', byMock: 'x', byCaller: null }, out: 7, blocked: -3 });
  const s = usage.summary(9, 30);
  assert.equal(docs.get(9, 'usage', old), null); assert.ok(docs.get(9, 'usage', recent));
  assert.equal(s.totals.in.calls, 0); assert.equal(s.totals.blocked, 0); assert.equal(s.series.length, 30);
  assert.equal(usage.summary(9, 9999).days, 90); assert.equal(usage.summary(9, -4).days, 1); assert.equal(usage.summary(9, 'abc').days, 7);
});
