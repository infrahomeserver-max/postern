import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3341; const B = `http://127.0.0.1:${PORT}`;
let proc, dir, cookie = '', csrf = {};
const api = async (m, u, b) => { const r = await fetch(B + '/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'devhub', cookie }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.getSetCookie?.(); if (sc?.length) cookie = sc.map((c) => c.split(';')[0]).join('; '); return [r.status, await r.json().catch(() => null)]; };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-sc-'));
  proc = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DEVHUB_DATA: dir, PORT: String(PORT), HOST: '127.0.0.1', POSTERN_MOCK_PORT: '18341', NODE_ENV: 'production' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const [s] = await api('POST', '/auth/register', { username: 'scuser1', password: 'S3cure-passw0rd!' }); assert.equal(s, 200, 'register');
});
test.after(() => { proc?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const EMPTY = `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body><wd:Report_Data xmlns:wd="urn:com.workday.report/X"/></env:Body></env:Envelope>`;
let seq = 0;
const getDoc = async (id) => (await api('GET', '/docs/mock'))[1].find((x) => x.id === id);
const mk = async (routes) => { const id = (++seq).toString(16).padStart(32, 'a'); const [s, d] = await api('PUT', '/docs/mock/' + id, { name: 'M' + id, enabled: true, cors: true, requireKey: false, key: '', routes }); assert.equal(s, 200, JSON.stringify(d)); return id; };
const call = async (id, p, o = {}) => { const r = await fetch(`${B}/mock/${id}${p}`, o); return [r.status, await r.text()]; };

test('scenarios: default, per-call, condition, active, unknown name falls back', async () => {
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/lines', status: 200, headers: [], body: '{"data":1}', delay: 0,
    scenarios: [{ name: 'No data', empty: true, status: 200, body: '{"data":0}', when: [{ src: 'query', name: 'worker', op: 'equals', value: '999' }] }, { name: 'Busy', status: 429, body: '{"e":"slow"}' }] }]);
  assert.deepEqual(await call(id, '/lines'), [200, '{"data":1}']);
  assert.deepEqual(await call(id, '/lines?mockScenario=busy'), [429, '{"e":"slow"}']);
  assert.deepEqual(await call(id, '/lines', { headers: { 'x-mock-scenario': 'Busy' } }), [429, '{"e":"slow"}']);
  assert.deepEqual(await call(id, '/lines?worker=999'), [200, '{"data":0}']);
  assert.deepEqual(await call(id, '/lines?worker=999&mockScenario=default'), [200, '{"data":1}']);
  assert.deepEqual(await call(id, '/lines?mockScenario=nope'), [200, '{"data":1}']);
  const d = await getDoc(id); d.routes[0].activeScenario = 'Busy'; await api('PUT', '/docs/mock/' + id, d);
  assert.equal((await call(id, '/lines'))[0], 429);
});
test('empty SOAP report vs data: xml condition picks the empty report', async () => {
  const id = await mk([{ id: 'r', enabled: true, method: 'POST', path: '/', status: 200, headers: [{ key: 'Content-Type', value: 'text/xml' }], body: '<a><Report_Entry>x</Report_Entry></a>', delay: 0,
    scenarios: [{ name: 'No data', empty: true, status: 200, headers: [{ key: 'Content-Type', value: 'text/xml' }], body: EMPTY, when: [{ src: 'xml', name: 'Worker', op: 'equals', value: '0' }] }] }]);
  const post = (b) => call(id, '/', { method: 'POST', headers: { 'content-type': 'text/xml' }, body: b });
  assert.match((await post('<r><Worker>5</Worker></r>'))[1], /Report_Entry/);
  const [s, t] = await post('<r><Worker>0</Worker></r>'); assert.equal(s, 200); assert.match(t, /Report_Data/); assert.doesNotMatch(t, /Report_Entry/);
});
test('paging: offset/limit, page style, last partial page and empty after the end', async () => {
  const body = '{"total":{{page.total}},"count":{{page.count}},"more":{{page.hasMore}},"items":[{{#each records}}{"n":{{@n}}},{{/each}}0]}';
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/p', status: 200, headers: [], body, delay: 0, paging: { enabled: true, style: 'offset', total: 250, size: 100 },
    scenarios: [{ name: 'No data', empty: true, status: 200, body: '{"items":[]}' }] }]);
  const j = async (u) => JSON.parse((await call(id, u))[1]);
  let r = await j('/p'); assert.equal(r.count, 100); assert.equal(r.more, true); assert.equal(r.items.length, 101); assert.equal(r.items[0].n, 1);
  r = await j('/p?offset=200&limit=100'); assert.equal(r.count, 50); assert.equal(r.more, false); assert.equal(r.items[0].n, 201);
  assert.deepEqual(await j('/p?offset=300'), { items: [] });
  r = await j('/p?limit=10'); assert.equal(r.count, 10);
  const d = await getDoc(id); d.routes[0].paging.style = 'page'; await api('PUT', '/docs/mock/' + id, d);
  r = await j('/p?page=3&pageSize=100'); assert.equal(r.count, 50); assert.equal(r.items[0].n, 201);
});
test('per-call status and delay override, and validation', async () => {
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/x', status: 200, headers: [], body: 'ok', delay: 0 }]);
  assert.equal((await call(id, '/x?mockStatus=503'))[0], 503);
  assert.equal((await call(id, '/x', { headers: { 'x-mock-status': '404' } }))[0], 404);
  assert.equal((await call(id, '/x?mockStatus=abc'))[0], 200);
  const t = Date.now(); await call(id, '/x?mockDelay=300'); assert.ok(Date.now() - t >= 280);
  const [s] = await api('PUT', '/docs/mock/' + 'c'.repeat(32), { name: 'bad', routes: [{ id: 'r', method: 'GET', path: '/', scenarios: [{ name: 'A' }, { name: 'a' }] }] }); assert.equal(s, 400);
  const log = (await api('GET', `/mocks/${id}/logs`))[1]; assert.ok(Array.isArray(log) && log[0].scenario === null);
});
