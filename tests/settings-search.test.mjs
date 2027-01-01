// The search box in Settings, and the longer request log for mocks.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { start, client, tmpDir, sleep } from './lib/server.mjs'; import { INDEX, findSettings } from '../web/src/modules/settingsIndex.js';
const src = (f) => fs.readFileSync(new URL('../web/src/modules/' + f, import.meta.url), 'utf8'); const PAGES = { network: 'Network', sharing: 'Mock sharing' };
test('every setting the search offers is written like that on a page, and every labelled setting is offered', () => {
  const all = ['Settings.jsx', 'PublicServer.jsx', 'Backups.jsx', 'sftp/TxOptions.jsx', 'Usage.jsx'].map(src).join('\n'); for (const [, name] of INDEX) assert.ok(all.includes(name), name);
  const names = INDEX.map((x) => x[1]); for (const m of src('Settings.jsx').matchAll(/htmlFor="(?:net|mk|fd)-[^"]*"[^>]*>([^<{]+)</g)) if (!/^(Proxy URL|Username|No proxy for)$/.test(m[1])) assert.ok(names.includes(m[1]), 'not in the search: ' + m[1]);
});
test('finds by name, by other words and by page; the best comes first', () => {
  const f = (q) => findSettings(q, PAGES).map((x) => x.name); assert.equal(f('dark')[0], 'Mode'); assert.equal(f('proxy')[0], 'Use proxy'); assert.equal(f('SSL')[0], 'Verify SSL certificates'); assert.equal(f('timeout')[0], 'Timeout (ms)'); assert.ok(f('mock sharing').includes('Mock port')); assert.deepEqual(f('zzz'), []); assert.deepEqual(f('   '), []); assert.deepEqual(f('(.*'), []);
});
let S, A, B; before(async () => { S = await start(tmpDir('log')); A = client(S.base); await A.register('ann'); B = client(S.base); await B.register('bob'); }); after(() => S.stop());
test('the request log: 100 calls, or as many as chosen; asking for what is new', async () => {
  const id = 'mock-with-a-long-log-1'; await A('PUT', '/api/docs/mock/' + id, { id, name: 'm', enabled: true, routes: [{ id: 'r', method: 'GET', path: '/a', status: 200, body: '{}' }] }); const url = `${S.base}/mock/${id}/a`;
  const call = async (n) => { for (let i = 0; i < n; i++) { const r = await fetch(url + '?i=' + i); await r.arrayBuffer(); if (r.status === 429) { i--; await sleep(200); } } }; const log = async (q = '') => (await A('GET', `/api/mocks/${id}/logs${q}`)).json;
  await call(130); let l = await log(); assert.equal(l.length, 100); assert.ok(l[0].n > l[99].n); await A('PUT', '/api/docs/settings/mocks', { id: 'mocks', logMax: 250 }); await sleep(2100); await call(200); l = await log(); assert.equal(l.length, 250);
  const top = l[0].n; assert.deepEqual(await log('?after=' + top), { count: 250, max: 250, items: [] }); await call(2); const x = await log('?after=' + top); assert.equal(x.items.length, 2); assert.equal(x.count, 250);
  await A('PUT', '/api/docs/settings/mocks', { id: 'mocks', logMax: 1e9 }); await sleep(2100); await call(1); assert.equal((await log()).length, 100, 'an odd number falls back to 100'); assert.equal((await B('GET', `/api/mocks/${id}/logs?after=0`)).status, 404); await A('DELETE', `/api/mocks/${id}/logs`); assert.deepEqual((await log('?after=0')).items, []);
});
