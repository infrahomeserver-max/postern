// Saving: two windows on one item, edits made while the server is away, and the merge rules behind it.
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { merge3, same } from '../web/src/merge.js'; import { createSync, isTemporary } from '../web/src/docsync.js';
import { start, client, tmpDir, sleep } from './lib/server.mjs';
const R = (id, x = {}) => ({ id, method: 'GET', path: '/' + id, body: 'b-' + id, ...x });
const names = (d) => d.routes.map((r) => r.id).join('');

test('merge: different changes are both kept, the same thing changed twice is a conflict', () => {
  const base = { id: 'm', name: 'A', routes: [R('a'), R('b'), R('c')] };
  let m = merge3(base, { ...base, name: 'B' }, { ...base, routes: [...base.routes, R('d')] }); assert.equal(m.doc.name, 'B'); assert.equal(names(m.doc), 'abcd'); assert.deepEqual(m.conflicts, []);
  const edit = (id, x) => ({ ...base, routes: base.routes.map((r) => (r.id === id ? { ...r, ...x } : r)) });
  m = merge3(base, edit('a', { body: '1' }), edit('b', { body: '2' })); assert.deepEqual(m.doc.routes.map((r) => r.body), ['1', '2', 'b-c']); assert.equal(m.conflicts.length, 0);
  m = merge3(base, edit('a', { body: '1' }), edit('a', { path: '/x' })); assert.equal(m.doc.routes[0].body + m.doc.routes[0].path, '1/x'); assert.equal(m.conflicts.length, 0);
  m = merge3(base, edit('a', { body: '1' }), edit('a', { body: '2', path: '/x' })); assert.deepEqual(m.conflicts, ['routes › /a › body']); assert.equal(m.doc.routes[0].body, '1'); assert.equal(m.doc.routes[0].path, '/x');
  assert.equal(merge3(base, edit('a', { body: '1' }), edit('a', { body: '2' }), 'theirs').doc.routes[0].body, '2');
});
test('merge: deleting, adding and moving entries', () => {
  const base = { routes: [R('a'), R('b'), R('c')] }; const pick = (s) => ({ routes: [...s].map((id) => R(id)) });
  assert.equal(names(merge3(base, pick('ac'), pick('abcd')).doc), 'acd');
  assert.equal(names(merge3(base, pick('cab'), pick('abc')).doc), 'cab'); assert.equal(names(merge3(base, pick('abc'), pick('cab')).doc), 'cab');
  assert.equal(names(merge3(base, pick('axbc'), pick('abyc')).doc), 'axbyc'); assert.equal(names(merge3(base, pick('xabc'), pick('abc')).doc), 'xabc');
  assert.equal(names(merge3(base, pick('cab'), pick('abcd')).doc), 'cdab', 'my order, and the new one behind the entry it followed');
  const m = merge3(base, pick('bc'), { routes: [R('a', { body: 'new' }), R('b'), R('c')] }); assert.equal(m.conflicts.length, 1); assert.equal(names(m.doc), 'bc'); assert.equal(names(merge3(base, pick('bc'), { routes: [R('a', { body: 'new' }), R('b'), R('c')] }, 'theirs').doc), 'abc');
  assert.ok(same({ a: 1, b: undefined }, { a: 1 })); assert.ok(!same([1, 2], [2, 1])); assert.ok(isTemporary(new TypeError('x')) && isTemporary({ status: 503 }) && !isTemporary({ status: 400 }));
});
test('no connection: the edit is kept, sent again by itself, and the newest text wins', async () => {
  let up = false; const sent = []; const states = [];
  const s = createSync({ put: async (id, d, base) => { if (!up) throw new TypeError('fetch failed'); sent.push([d.n, base]); return { _updated: 10 + sent.length }; }, onState: (x) => states.push(x), delay: 5, waits: [30] });
  s.loaded([{ id: 'a', n: 0, _updated: 7 }]); s.save({ id: 'a', n: 1 }); await sleep(20); s.save({ id: 'a', n: 2 }); await sleep(20); assert.ok(states.includes('offline')); assert.equal(sent.length, 0); assert.equal(s.unsaved().length, 1);
  assert.equal(s.loaded([{ id: 'a', n: 0, _updated: 7 }])[0].n, 2, 'a reload does not hide the unsaved edit');
  up = true; await sleep(60); assert.deepEqual(sent, [[2, 7]]); assert.equal(states.at(-1), 'saved'); assert.equal(s.unsaved().length, 0);
});
test('a refused save is not repeated; edits made during a save go out after it; a removed item is not saved again', async () => {
  let n = 0; const s = createSync({ put: async () => { n++; throw Object.assign(new Error('That public path is already used'), { status: 409 }); }, delay: 2, waits: [5] });
  s.save({ id: 'a', n: 1 }); await sleep(40); assert.equal(n, 1); await assert.rejects(s.patch('a', { x: 1 }), /already used/); s.drop('a');
  const sent = []; const q = createSync({ put: async (id, d, base) => { sent.push([d.n, base]); await sleep(20); return { _updated: 100 + sent.length }; }, delay: 2 });
  q.save({ id: 'b', n: 1 }); await sleep(8); q.save({ id: 'b', n: 2 }); await sleep(80); assert.deepEqual(sent, [[1, 0], [2, 101]]);
  q.save({ id: 'b', n: 3 }); q.drop('b'); await sleep(30); assert.equal(sent.length, 2); assert.equal(q.loaded([{ id: 'b', n: 2, _updated: 102 }], 0).length, 0, 'an answer asked for before the delete does not bring it back');
});
test('after signing out nothing waiting is sent any more', async () => { let n = 0; const s = createSync({ put: async () => { n++; throw new TypeError('x'); }, delay: 2, waits: [5] }); s.save({ id: 'a' }); await sleep(12); await s.close(); const k = n; await sleep(40); assert.equal(n, k); });

const wire = (c, ask) => createSync({ delay: 1, ask, put: async (id, doc, base) => { const r = await c('PUT', `/api/docs/mock/${id}`, doc, { 'x-base-version': String(base) }); if (r.status !== 200) throw Object.assign(new Error(r.json?.error), { status: r.status, code: r.json?.code, data: r.json }); return r.json; } });
test('real server: two windows edit one mock, nothing is lost', async () => {
  const dir = tmpDir('sync'); const srv = await start(dir);
  try {
    const c = client(srv.base); await c.register('ann'); const id = 'm'.repeat(24); const list = async () => (await c('GET', '/api/docs/mock')).json;
    const asked = []; const one = wire(c, async (q) => { asked.push(q); return 'theirs'; }), two = wire(c, async (q) => { asked.push(q); return 'mine'; });
    await one.save({ id, name: 'M', enabled: true, routes: [R('a'), R('b')] }, { immediate: true }); one.loaded(await list()); const d2 = two.loaded(await list())[0];
    await one.save({ ...(await list())[0], routes: [R('a'), R('b'), R('c')] }, { immediate: true });                       // window 1 adds a route
    await two.save({ ...d2, routes: [R('a', { body: 'edited' }), R('b')] }, { immediate: true });                          // window 2 still has the old copy
    let now = (await list())[0]; assert.equal(names(now), 'abc'); assert.equal(now.routes[0].body, 'edited'); assert.equal(asked.length, 0);
    await one.save({ ...now, _updated: 0, routes: [R('a', { body: 'one' }), R('b'), R('c')] }, { immediate: true }); await two.save({ ...now, routes: [R('a', { body: 'two' }), R('b'), R('c')] }, { immediate: true });
    now = (await list())[0]; assert.equal(asked.length >= 1, true); assert.equal(now.routes[0].body, 'two');
    // a new key made by the server while an edit waits: both stay
    one.loaded(await list()); one.save({ ...now, name: 'Renamed' }); await one.server(id, async () => (await c('POST', `/api/mocks/${id}/rotate-key`)).json, (m, r) => ({ ...m, key: r.key }));
    now = (await list())[0]; assert.equal(now.name, 'Renamed'); assert.ok(now.key); await one.save({ ...now, name: 'Again' }, { immediate: true }); assert.equal((await list())[0].key, now.key);
    // versions
    const v = (await c('GET', '/api/docs/mock/versions')).json; assert.equal(v[id], (await list())[0]._updated); assert.equal(one.isStale(v), false); assert.equal(two.isStale(v), true);
    await c('DELETE', `/api/docs/mock/${id}`); const r = await c('PUT', `/api/docs/mock/${id}`, { name: 'x' }, { 'x-base-version': String(v[id]) }); assert.equal(r.status, 409); assert.equal(r.json.code, 'gone');
    assert.equal((await c('PUT', `/api/docs/mock/${id}`, { name: 'x' })).status, 200, 'a client that sends no version saves as before');
  } finally { await srv.stop(); }
});
test('real server: an edit does not move an item in the list', async () => {
  const srv = await start(tmpDir('order')); try { const c = client(srv.base); await c.register('ann'); for (const id of ['a', 'b', 'c']) await c('PUT', '/api/docs/collection/' + id, { name: id }); await c('PUT', '/api/docs/collection/a', { name: 'a2' });
    assert.deepEqual((await c('GET', '/api/docs/collection')).json.map((x) => x.id), ['c', 'b', 'a']); for (const id of ['h1', 'h2']) await c('PUT', '/api/docs/history/' + id, { n: 1 }); await sleep(3); await c('PUT', '/api/docs/history/h1', { n: 2 }); assert.equal((await c('GET', '/api/docs/history')).json[0].id, 'h1'); } finally { await srv.stop(); }
});
