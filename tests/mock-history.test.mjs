import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { start, client, tmpDir } from './lib/server.mjs';
test('mock history: one version per round of editing, deletions always, keys never, and going back can be undone', async () => {
  const dir = tmpDir('hist'); const s = await start(dir); try {
    const c = client(s.base), b = client(s.base); await c.register('ann'); await b.register('bob'); const id = 'history-mock-000000001', url = '/api/docs/mock/' + id; const rt = (i, body = '1') => ({ id: i, method: 'GET', path: '/' + i, status: 200, enabled: true, headers: [], body });
    const put = (routes, x = {}) => c('PUT', url, { id, name: 'M', enabled: true, key: 'secret-key-1', requireKey: true, routes, ...x }); const list = async () => (await c('GET', url + '/history')).json;
    await put([rt('a')]); assert.deepEqual(await list(), []); await put([rt('a', '2')]); assert.equal((await list()).length, 1); await put([rt('a', '3')]); await put([rt('a', '4'), rt('b')]); assert.equal((await list()).length, 1);   // still the same round
    await put([rt('a', '4')]); let l = await list(); assert.equal(l.length, 2); assert.deepEqual(l[0].then.removed, ['GET /b']); assert.equal(l[0].routes, 2);
    const old = (await c('GET', `${url}/history/${l[0].at}`)); assert.equal(old.json.routes.length, 2); assert.ok(!/secret-key|requireKey|"key"/.test(old.text)); assert.equal((await b('GET', `${url}/history`)).json.length, 0); assert.equal((await b('GET', `${url}/history/${l[0].at}`)).status, 404);
    assert.equal((await c('POST', url + '/history')).status, 200); await put(old.json.routes); l = await list(); assert.equal(l.length, 3); assert.deepEqual(l[0].then.added, ['GET /b']); assert.equal((await c('GET', `${url}/history/1`)).status, 404);
    for (let i = 0; i < 25; i++) { await put([rt('a', String(i)), rt('x' + i)]); await put([rt('a', String(i))]); } assert.equal((await list()).length, 20);
    await c('DELETE', url); await put([rt('a')]); assert.deepEqual(await list(), []);
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a site is copied with its saved sign-in, which never reaches the browser', async () => {
  const dir = tmpDir('copy'); const s = await start(dir); try {
    const c = client(s.base), b = client(s.base); await c.register('ann'); await b.register('bob'); await c('PUT', '/api/sites/s1', { id: 's1', name: 'One', host: 'h.example.com', username: 'u', password: 'pw-123', hostKey: 'SHA256:x', folder: 'Dev' });
    const r = await c('POST', '/api/sites/s1/copy', { id: 's2', name: 'One copy' }); assert.equal(r.status, 200); const l = await c('GET', '/api/sites'); const two = l.json.find((x) => x.id === 's2'); assert.deepEqual([two.name, two.hasPassword, two.folder, two.host], ['One copy', true, 'Dev', 'h.example.com']); assert.ok(!l.text.includes('pw-123'));
    await c('PUT', '/api/sites/s2', { ...two, folder: 'Moved' }); const moved = (await c('GET', '/api/sites')).json.find((x) => x.id === 's2'); assert.deepEqual([moved.keepaliveSec, moved.retries, moved.timeoutSec, moved.hasPassword], [-1, -1, 0, true]);   // "default" stays default when a site is moved or renamed
    assert.equal((await c('POST', '/api/sites/s1/copy', { id: 's2' })).status, 400); assert.equal((await b('POST', '/api/sites/s1/copy', { id: 's9' })).status, 404);
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
