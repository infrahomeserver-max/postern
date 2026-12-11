import test from 'node:test';
import { analyse, build } from '../web/src/modules/mock/samplegen.js';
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

const get = async (id, p) => { const [s, b] = await call(id, p); return [s, b]; };
test('fake data helpers: regions, ranges, picks, patterns and padded record numbers', async () => {
  const body = '{"n":"{{$name indian}}","f":"{{$firstName english}}","e":"{{$email}}","a":{{$amount 100 200}},"i":{{$int 5 9}},"d":"{{$date 2025-03-01 2025-03-31}}","p":"{{$pick Posted|Draft|Reversed}}","c":"{{$company}}","g":"{{$guid}}","m":"{{$phone}}","y":"{{$city}}"}';
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/h', status: 200, headers: [], body, delay: 0 }]);
  for (let k = 0; k < 40; k++) {
    const j = JSON.parse((await get(id, '/h'))[1]);
    assert.match(j.n, /^[A-Za-z]+ [A-Za-z]+$/); assert.ok(j.a >= 100 && j.a <= 200); assert.ok(Number.isInteger(j.i) && j.i >= 5 && j.i <= 9);
    assert.match(j.d, /^2025-03-\d\d$/); assert.ok(['Posted', 'Draft', 'Reversed'].includes(j.p));
    assert.match(j.g, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); assert.match(j.e, /^[a-z]+\.[a-z]+\d*@example\.com$/);
  }
});
test('names do not repeat much over 250 records and regions differ', async () => {
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/n', status: 200, headers: [], body: '[{{#each records}}"{{$name indian}}"{{@comma}}{{/each}}]', delay: 0, paging: { enabled: true, style: 'offset', total: 250, size: 250 } }]);
  const names = JSON.parse((await get(id, '/n'))[1]); assert.equal(names.length, 250); assert.ok(new Set(names).size > 200, 'distinct ' + new Set(names).size);
});
test('JSON lists are valid: commas only between records, on every page', async () => {
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/l', status: 200, headers: [{ key: 'Content-Type', value: 'application/json' }], body: '{"total":{{page.total}},"data":[{{#each records}}{"no":"JE-{{@n:6}}","w":"{{$name}}"}{{@comma}}{{/each}}]}', delay: 0, paging: { enabled: true, style: 'offset', total: 7, size: 3 } }]);
  const p1 = JSON.parse((await get(id, '/l?offset=0&limit=3'))[1]); assert.equal(p1.data.length, 3); assert.equal(p1.data[0].no, 'JE-000001');
  const p3 = JSON.parse((await get(id, '/l?offset=6&limit=3'))[1]); assert.equal(p3.data.length, 1); assert.equal(p3.data[0].no, 'JE-000007');
  const p4 = JSON.parse((await get(id, '/l?offset=9&limit=3'))[1]); assert.deepEqual(p4.data, []);
});
test('repeatable routes give identical data for the same record, across calls and page sizes', async () => {
  const mkr = (rep) => mk([{ id: 'r', enabled: true, method: 'GET', path: '/r', status: 200, headers: [], repeatable: rep, body: '[{{#each records}}"{{@n}}={{$name}}/{{$amount 1 99}}"{{@comma}}{{/each}}]', delay: 0, paging: { enabled: true, style: 'offset', total: 20, size: 10 } }]);
  const id = await mkr(true);
  const a = JSON.parse((await get(id, '/r?offset=0&limit=10'))[1]), b = JSON.parse((await get(id, '/r?offset=0&limit=10'))[1]), c = JSON.parse((await get(id, '/r?offset=5&limit=5'))[1]);
  assert.deepEqual(a, b); assert.deepEqual(c, a.slice(5), 'record 6 is the same whichever page it arrives on');
  const id2 = await mkr(false); const x = (await get(id2, '/r'))[1], y = (await get(id2, '/r'))[1]; assert.notEqual(x, y, 'random when not repeatable');
});
test('templates cannot reach internals, and request text is not evaluated as a template', async () => {
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/e', status: 200, headers: [], body: '[{{#each records}}"{{__rnd}}|{{query.q}}"{{@comma}}{{/each}}]', delay: 0, paging: { enabled: true, style: 'offset', total: 2, size: 2 } }]);
  const out = JSON.parse((await get(id, '/e?q=%7B%7B%24guid%7D%7D'))[1]); assert.deepEqual(out, ['|{{$guid}}', '|{{$guid}}']);
});

test('a generated mock works end to end: XML report pages and JSON list pages', async () => {
  const xml = `<env:Envelope xmlns:env="e"><env:Body><wd:Report_Data xmlns:wd="urn:w"><wd:Report_Entry><wd:No>JE-004871</wd:No><wd:Worker>Rina Das (10482)</wd:Worker><wd:Amount>184250.75</wd:Amount></wd:Report_Entry><wd:Report_Entry><wd:No>JE-004872</wd:No><wd:Worker>Amit Rao (10483)</wd:Worker><wd:Amount>12.5</wd:Amount></wd:Report_Entry></wd:Report_Data></env:Body></env:Envelope>`;
  const bx = build(analyse(xml), {});
  const id = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/x', status: 200, headers: [{ key: 'Content-Type', value: 'text/xml' }], body: bx.body, delay: 0, repeatable: true, paging: { enabled: true, style: 'offset', total: 250, size: 100 },
    scenarios: [{ name: 'No data', empty: true, status: 200, headers: [{ key: 'Content-Type', value: 'text/xml' }], body: '<env:Envelope xmlns:env="e"><env:Body><wd:Report_Data xmlns:wd="urn:w"/></env:Body></env:Envelope>' }] }]);
  const page = async (u) => (await get(id, u))[1];
  assert.equal(((await page('/x')).match(/<wd:Report_Entry>/g) || []).length, 100);
  const last = await page('/x?offset=200&limit=100'); assert.equal((last.match(/<wd:Report_Entry>/g) || []).length, 50); assert.match(last, /<wd:No>JE-\d+<\/wd:No>/); assert.equal(last, await page('/x?offset=200&limit=100'), 'repeatable');
  assert.doesNotMatch(await page('/x?offset=300'), /Report_Entry/);
  assert.ok(!/Rina|Amit|184250/.test(await page('/x')));
  const bj = build(analyse(JSON.stringify({ total: 2, data: [{ id: 'A-1001', name: 'Rina Das', amount: 12.5, status: 'Open' }, { id: 'A-1002', name: 'Amit Rao', amount: 99.99, status: 'Open' }] })), {});
  const id2 = await mk([{ id: 'r', enabled: true, method: 'GET', path: '/j', status: 200, headers: [{ key: 'Content-Type', value: 'application/json' }], body: bj.body, delay: 0, paging: { enabled: true, style: 'page', total: 250, size: 100 } }]);
  for (const [pgn, n] of [[1, 100], [2, 100], [3, 50]]) { const j = JSON.parse((await get(id2, `/j?page=${pgn}`))[1]); assert.equal(j.data.length, n); assert.equal(j.total, 250); assert.equal(typeof j.data[0].amount, 'number'); assert.equal(j.data[0].status, 'Open'); }
});

test('name regions: first and last name belong together, emails are plain ASCII, phone and city follow the language', async () => {
  const { dynamic, seeded, POOL } = await import('../server/fakedata.js');
  const r = seeded('regions');
  for (const [reg, re] of [['english', /^\+1-555/], ['spanish', /^\+34 6/], ['french', /^\+33 6/], ['japanese', /^\+81 90-/], ['indian', /^\+91 9/]]) {
    for (let i = 0; i < 40; i++) {
      const [f, ...l] = dynamic(`$name ${reg}`, r).split(' '); assert.ok(POOL[reg].first.includes(f) && POOL[reg].last.includes(l.join(' ')), `${reg}: ${f} ${l}`);
      assert.match(dynamic(`$email ${reg}`, r), /^[a-z]+\.[a-z]+\d*@example\.com$/); assert.match(dynamic(`$phone ${reg}`, r), re); assert.ok(POOL[reg].cities.includes(dynamic(`$city ${reg}`, r)));
    }
  }
  for (let i = 0; i < 200; i++) { const [f, ...l] = dynamic('$name', r).split(' '); assert.ok(Object.values(POOL).some((q) => q.first.includes(f) && q.last.includes(l.join(' '))), `mixed pairs a first and last name of one language: ${f} ${l}`); }
  assert.equal(dynamic('$name us', seeded('a')), dynamic('$name english', seeded('a')), 'old names still work');
  assert.ok(['spanish', 'french'].some((g) => POOL[g].first.includes(dynamic('$firstName european', r))));
});
