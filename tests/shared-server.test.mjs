import { test } from 'node:test'; import assert from 'node:assert/strict';
import { start, client, tmpDir } from './lib/server.mjs';
const login = (base, password, headers = {}) => fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'devhub', ...headers }, body: JSON.stringify({ username: 'alice', password }) }).then((r) => r.status);
test('password guesses are limited, also when they are sent together; the right password clears the count', async () => {
  const S = await start(tmpDir('s1')); try {
    const A = client(S.base); await A.register('alice'); for (let i = 0; i < 4; i++) assert.equal(await login(S.base, 'bad' + i), 401); assert.equal(await login(S.base, 'passw0rd123'), 200); assert.equal(await login(S.base, 'bad'), 401); assert.equal(await login(S.base, 'passw0rd123'), 200);
    const r = await Promise.all(Array.from({ length: 40 }, (_, i) => login(S.base, 'guess' + i))); assert.equal(r.filter((x) => x === 401).length, 5); assert.equal(r.filter((x) => x === 429).length, 35);
  } finally { await S.stop(); }
});
test('behind one proxy only the address that proxy added counts', async () => {
  const S = await start(tmpDir('s2'), { DEVHUB_TRUST_PROXY: '1' }); try {
    await client(S.base).register('alice'); const r = []; for (let i = 0; i < 8; i++) r.push(await login(S.base, 'x' + i, { 'x-forwarded-for': `9.9.9.${i}, 203.0.113.7` })); assert.deepEqual(r.slice(5), [429, 429, 429]);
    assert.equal(await login(S.base, 'passw0rd123', { 'x-forwarded-for': '203.0.113.8' }), 200);   // someone else behind the same proxy is not locked out
  } finally { await S.stop(); }
});
test('a mock id of another account cannot be taken, and its log stays private', async () => {
  const S = await start(tmpDir('s3')); try {
    const A = client(S.base), B = client(S.base); await B.register('mallory'); await A.register('alice'); const id = 'mockmockmockmockmock77'; const doc = (b) => ({ name: 'm', enabled: true, routes: [{ id: 'r', method: 'GET', path: '/a', status: 200, enabled: true, body: b, headers: [] }] });
    await A('PUT', '/api/docs/mock/' + id, doc('mine')); await A('GET', `/mock/${id}/a?note=private`);
    assert.equal((await B('POST', '/api/docs/mock/bulk', { items: [{ id, ...doc('theirs') }, { id: 'short', ...doc('x') }] })).status, 200); const got = (await B('GET', '/api/docs/mock')).json.map((m) => m.id); assert.equal(got.length, 2); assert.ok(got.every((x) => x.length >= 20 && x !== id));
    assert.equal((await B('GET', `/api/mocks/${id}/logs`)).status, 404); assert.ok((await A('GET', `/api/mocks/${id}/logs`)).text.includes('private')); assert.equal((await A('GET', `/mock/${id}/a`)).text, 'mine');
  } finally { await S.stop(); }
});
