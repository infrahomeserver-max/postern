// Recording a real API: calls pass through, secrets are left out, and the saved mock gives the same answers as the real one.
import { test, before, after } from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import zlib from 'node:zlib';
import { start, client, tmpDir } from './lib/server.mjs';
import { routesFromRecording, patternOf, addToMock, isId } from '../web/src/modules/mock/recroutes.js';
import { clashes } from '../web/src/modules/mock/clash.js';

let S, A, B, api, seen; const J = { 'content-type': 'application/json' };
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhbm4ifQ.c2lnbmF0dXJl';
const orders = { 17: { id: 17, customer: 'Mia Lind', email: 'mia@corp.example', total: 120.5, status: 'open' }, 18: { id: 18, customer: 'Tom Berg', email: 'tom@corp.example', total: 99.25, status: 'closed' } };
let jobs = 0, count = 0;
before(async () => {
  seen = [];
  const s = http.createServer((q, r) => { const c = []; q.on('data', (d) => c.push(d)).on('end', () => {
    const body = Buffer.concat(c).toString(); const u = new URL(q.url, 'http://x'); const p = u.pathname; const me = `http://${q.headers.host}/v1`; seen.push({ m: q.method, url: q.url, h: q.headers, body });
    const js = (code, o, h = {}) => { r.writeHead(code, { ...J, ...h }); r.end(JSON.stringify(o)); };
    if (p === '/v1/login') return js(200, { access_token: JWT, refresh_token: 'r3fr3sh-value', token_type: 'Bearer', expires_in: 3600, key: 'EUR' }, { 'set-cookie': ['sid=topsecret1; Path=/; Secure; HttpOnly', 'dh_session=evil; Path=/'] });
    if (p === '/v1/orders' && q.method === 'POST') { const b = JSON.parse(body); return js(201, { id: 19, kind: b.kind, for: b.customer?.name }, { location: me + '/orders/19' }); }
    if (p === '/v1/orders') { const page = Number(u.searchParams.get('page') || 1); return js(200, { page, items: Object.values(orders).slice(page - 1, page), next: page < 2 ? `${me}/orders?page=2` : null, nextPageToken: 'abc' }, { 'x-total-count': '2', 'x-trace': 'abc', 'x-api-key': 'leak-me' }); }
    if (p === '/v1/orders/latest') return js(200, orders[18]);
    const m = /^\/v1\/orders\/(\d+)$/.exec(p); if (m) return orders[m[1]] ? js(200, orders[m[1]]) : js(404, { error: 'No order ' + m[1] });
    if (p === '/v1/job') return js(200, { state: jobs++ ? 'done' : 'pending' });
    if (p === '/v1/tpl') return js(200, { text: 'Hello {{name}} {{$guid}} {{#each records}}x{{/each}}' });
    if (p === '/v1/zip') { r.writeHead(200, { ...J, 'content-encoding': 'gzip' }); return r.end(zlib.gzipSync('{"zip":true}')); }
    if (p === '/v1/pic') { r.writeHead(200, { 'content-type': 'image/png' }); return r.end(Buffer.from([0x89, 0x50, 0, 1])); }
    if (p === '/v1/page') { r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': 'default-src *' }); return r.end('<html><script>alert(1)</script></html>'); }
    if (p === '/v1/go') { r.writeHead(302, { location: '/v1/orders/17' }); return r.end(); }
    if (p === '/v1/echo') return js(200, { got: q.headers.authorization, url: q.url });
    if (p === '/v1/soap') { const op = /<(?:\w+:)?(Get\w+)/.exec(body)?.[1]; const id = /<Id>(\w+)</.exec(body)?.[1]; r.writeHead(200, { 'content-type': 'text/xml' }); return r.end(`<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><${op}Response><Id>${id}</Id><Password>hunter22</Password></${op}Response></s:Body></s:Envelope>`); }
    js(404, { error: 'nothing here' }); }); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); api = { url: `http://127.0.0.1:${s.address().port}/v1`, port: s.address().port, close: () => { s.closeAllConnections(); s.close(); } };
  S = await start(tmpDir('rec')); A = client(S.base); B = client(S.base); await A.register('ann'); await B.register('bob');
});
after(async () => { api.close(); await S.stop(); });
const begin = async (who = A) => { await who('DELETE', '/api/record'); const r = await who('POST', '/api/record/start', { url: api.url }); assert.equal(r.status, 200, r.text); return S.base + r.json.path; };
const full = async () => (await A('GET', '/api/record?full=1')).json;
const saveMock = async (routes, id = 'recorded-mock-for-tests-' + ++count) => { const r = await A('PUT', '/api/docs/mock/' + id, { id, name: 'rec', enabled: true, routes }); assert.equal(r.status, 200, r.text); return `${S.base}/mock/${id}`; };
const get = async (u, o) => { const r = await fetch(u, { redirect: 'manual', ...o }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { /* text */ } return { s: r.status, t, j, h: r.headers }; };
const post = (u, o, h = {}) => get(u, { method: 'POST', headers: { ...J, ...h }, body: typeof o === 'string' ? o : JSON.stringify(o) });

test('the whole way: record, save, and the mock answers like the real API', async () => {
  const at = await begin(); jobs = 0; const calls = ['/orders', '/orders?page=2', '/orders/17', '/orders/18', '/orders/99', '/orders/latest', '/tpl', '/zip', '/job', '/job'];
  const real = []; for (const c of calls) real.push(await get(at + c)); await get(at + '/orders/17');
  real.push(await post(at + '/orders', { kind: 'gift', customer: { name: 'Zoe' }, sentAt: '2026-01-01T10:00:00Z' }), await post(at + '/orders', { kind: 'plain', customer: { name: 'Zoe' }, sentAt: '2026-01-01T10:00:01Z' }));
  assert.equal(real[2].j.customer, 'Mia Lind'); assert.equal(real[7].t, '{"zip":true}'); assert.equal(real[10].h.get('location'), at + '/orders/19');
  await A('POST', '/api/record/stop'); const rec = await full(); assert.equal(rec.calls, 13); assert.equal(rec.entries.length, 12); assert.equal(rec.entries.find((e) => e.path === '/orders/17').times, 2);
  const { items } = routesFromRecording(rec.entries, { target: rec.target, swap: false }); const by = Object.fromEntries(items.map((i) => [i.route.method + ' ' + i.route.path, i]));
  assert.deepEqual(Object.keys(by).sort(), ['GET /job', 'GET /orders', 'GET /orders/:orderId', 'GET /orders/latest', 'GET /tpl', 'GET /zip', 'POST /orders']); assert.deepEqual(clashes(items.map((i) => i.route)), {});
  assert.deepEqual(by['GET /orders/:orderId'].route.scenarios.map((s) => [s.name, s.status, s.when]), [['orderId 18', 200, [{ src: 'param', name: 'orderId', op: 'equals', value: '18' }]], ['orderId 99 · 404', 404, [{ src: 'param', name: 'orderId', op: 'equals', value: '99' }]]]);
  assert.deepEqual(by['POST /orders'].route.scenarios[0].when, [{ src: 'body', name: 'kind', op: 'equals', value: 'plain' }]); assert.equal(by['GET /job'].route.scenarios[0].when.length, 0);
  const mock = await saveMock(items.map((i) => i.route)); const unlink = (t) => t.replaceAll(api.url, mock);
  for (const [i, c] of calls.entries()) { if (i === 9) continue; const r = await get(mock + c); assert.equal(r.s, real[i].s, c); assert.equal(r.t, unlink(real[i].t), c); }
  assert.equal((await get(mock + '/job?mockExample=Later%20answer')).j.state, 'done'); assert.equal((await get(mock + '/orders')).h.get('x-total-count'), '2');
  const list = await get(mock + '/orders'); assert.equal((await get(list.j.next)).j.page, 2, 'a link in the answer leads to the mock');
  let r = await post(mock + '/orders', { kind: 'plain', customer: { name: 'Zoe' } }); assert.equal(r.j.kind, 'plain'); assert.equal(r.s, 201); assert.equal(r.h.get('location'), mock + '/orders/19'); r = await post(mock + '/orders', { kind: 'gift' }); assert.equal(r.j.kind, 'gift');
});
test('made-up values: nothing real is left, and an id in the list still finds its record', async () => {
  const at = await begin(); for (const c of ['/orders', '/orders?page=2', '/orders/17', '/orders/18']) await get(at + c); await A('POST', '/api/record/stop'); const rec = await full();
  const { items } = routesFromRecording(rec.entries, { target: rec.target, swap: true, keep: ['status'] }); const text = JSON.stringify(items.map((i) => i.route));
  for (const x of ['Mia', 'Lind', 'corp.example', '120.5', 'Tom Berg', '99.25', '"18"', '127.0.0.1']) assert.ok(!text.includes(x), x + ' is still there'); assert.deepEqual(items.flatMap((i) => i.real), []); assert.ok(text.includes('open') && text.includes('closed'));
  const mock = await saveMock(items.map((i) => i.route)); const one = (await get(mock + '/orders')).j, two = (await get(one.next)).j; assert.equal(typeof one.items[0].id, 'number');
  for (const row of [one.items[0], two.items[0]]) { const d = (await get(`${mock}/orders/${row.id}`)).j; assert.deepEqual(d, row); }
});
test('secrets: not in the recording, from the headers, the address, the answer or an echo of the call', async () => {
  const at = await begin(); const h = { authorization: 'Bearer my-own-token-1', cookie: 'dh_session=abc.def; other=cookievalue1' };
  const login = await get(at + '/login?api_key=qwertz12345&x=1', { headers: h }); assert.equal(login.j.access_token, JWT, 'the caller gets the real answer'); await get(at + '/echo', { headers: h });
  const got = seen.filter((x) => x.url.includes('/login')).pop(); assert.equal(got.h.authorization, 'Bearer my-own-token-1'); assert.equal(got.h.cookie, 'other=cookievalue1', 'the sign-in to Postern stays here'); assert.ok(got.url.includes('api_key=qwertz12345'));
  const set = login.h.getSetCookie(); assert.equal(set.length, 1); assert.match(set[0], /^sid=topsecret1/); assert.doesNotMatch(set[0], /Secure/i); assert.match(set[0], /Path=\/mock\/rec\//);
  await post(at + '/soap', '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><GetOrder><Id>A1</Id><Password>callerpass</Password></GetOrder></s:Body></s:Envelope>', { 'content-type': 'text/xml' });
  await get(at + '/orders'); const rec = await full(); const t = JSON.stringify(rec); for (const x of ['my-own-token-1', 'qwertz12345', JWT, 'r3fr3sh-value', 'topsecret1', 'cookievalue1', 'abc.def', 'hunter22', 'callerpass', 'leak-me', 'x-trace']) assert.ok(!t.includes(x), x + ' was recorded');
  const l = JSON.parse(rec.entries.find((e) => e.path === '/login').body); assert.equal(l.token_type, 'Bearer'); assert.equal(l.key, 'EUR', 'a plain field called key is data'); assert.equal(l.expires_in, 3600); assert.ok(rec.entries.find((e) => e.path === '/orders').body.includes('"nextPageToken":"abc"'));
  assert.ok(rec.entries.find((e) => e.path === '/login').hidden >= 2); assert.ok(!('body' in (await A('GET', '/api/record')).json.entries[0]), 'the live list holds no bodies');
});
test('calls from Requests are recorded too, only those to the chosen address', async () => {
  await begin(); const send = (url, x = {}) => A('POST', '/api/http/send', { url, ...x });
  await send(api.url + '/orders/17', { headers: [['X-API-Key', 'requestkey99']] }); await send(api.url + '/go'); await send(`http://127.0.0.1:${api.port}/v10/other`); await send(`http://localhost:${api.port}/v1/orders/18`); await B('POST', '/api/http/send', { url: api.url + '/orders/18' });
  const r = await full(); assert.deepEqual(r.entries.map((e) => [e.via, e.path, e.status]), [['requests', '/orders/17', 200], ['requests', '/go', 200]]); assert.ok(!JSON.stringify(r).includes('requestkey99'));
});
test('SOAP: one route for each operation, examples by the values inside', async () => {
  const at = await begin(); const env = (op, id) => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><${op}><Id>${id}</Id></${op}></s:Body></s:Envelope>`; const x = { 'content-type': 'text/xml', soapaction: '"urn:x"' };
  for (const [o, i] of [['GetOrder', 'A1'], ['GetOrder', 'B2'], ['GetInvoice', 'A1']]) await post(at + '/soap', env(o, i), x); const rec = await full(); const { items } = routesFromRecording(rec.entries, { target: rec.target, swap: false });
  assert.deepEqual(items.map((i) => [i.route.soapOperation, i.answers]), [['GetOrder', 2], ['GetInvoice', 1]]); const mock = await saveMock(items.map((i) => i.route));
  assert.match((await post(mock + '/soap', env('GetOrder', 'B2'), x)).t, /<Id>B2</); assert.match((await post(mock + '/soap', env('GetOrder', 'A1'), x)).t, /<Id>A1</); assert.match((await post(mock + '/soap', env('GetInvoice', 'A1'), x)).t, /GetInvoiceResponse/);
});
test('the pass-through address is safe and leads nowhere else', async () => {
  const at = await begin(); let r = await get(at + '/page'); assert.equal(r.h.get('content-security-policy'), "sandbox; default-src 'none'"); assert.equal(r.h.get('x-content-type-options'), 'nosniff');
  r = await get(at + '/go'); assert.equal(r.s, 302); assert.equal(r.h.get('location'), at + '/orders/17'); r = await get(at, { method: 'OPTIONS', headers: { 'access-control-request-method': 'PUT', 'access-control-request-headers': 'x-a' } }); assert.equal(r.s, 204); assert.equal(r.h.get('access-control-allow-headers'), 'x-a');
  const raw = (p) => new Promise((res, rej) => { const u = new URL(at); http.get({ host: u.hostname, port: u.port, path: u.pathname + p }, (x) => { x.resume(); res(x.statusCode); }).on('error', rej); });
  const n = seen.length; for (const p of ['/../admin', '/%2e%2e/admin', '/..%5cadmin/../../x', '@evil.example/', '.evil.example/x']) assert.ok([400, 404].includes(await raw(p)), p); assert.equal(seen.length, n, 'nothing outside the address was called');
  await get(at + '/pic'); r = (await full()).entries.pop(); assert.match(r.skip, /Not text/); assert.equal(r.body, undefined);
  await A('POST', '/api/record/stop'); assert.equal((await get(at + '/orders')).s, 503); await A('POST', '/api/record/resume'); assert.equal((await get(at + '/orders')).s, 200); await A('DELETE', '/api/record'); assert.equal((await get(at + '/orders')).s, 404); assert.equal((await get(S.base + '/mock/rec')).s, 404);
});
test('starting: addresses are checked, one recording each, nobody sees another person’s', async () => {
  const S1 = (url) => A('POST', '/api/record/start', { url }); for (const [u, re] of [['', /address/], ['ftp://x', /http/], ['http://a:b@x/', /password/], ['{{baseUrl}}/x', /\{\{/], [S.base + '/mock/rec/abc', /recording/], ['http://', /valid/]]) { const r = await S1(u); assert.equal(r.status, 400, u); assert.match(r.json.error, re); }
  let r = await S1(api.url + '/?a=1#x'); assert.equal(r.json.target, api.url); assert.equal((await S1(api.url)).status, 409); assert.equal((await B('GET', '/api/record')).json.active, false); assert.equal((await fetch(S.base + '/api/record')).status, 401);
  assert.deepEqual((await A('GET', '/api/public/activity')).json.recording, { on: true, host: '127.0.0.1:' + api.port, calls: 0 }); assert.equal((await B('GET', '/api/public/activity')).json.recording, null);
  const free = http.createServer(); await new Promise((r1) => free.listen(0, '127.0.0.1', r1)); const dead = `http://127.0.0.1:${free.address().port}`; await new Promise((r1) => free.close(r1)); await A('DELETE', '/api/record'); r = await S1(dead); const x = await get(S.base + r.json.path + '/a'); assert.equal(x.s, 502); assert.match(x.j.error, /refused/); assert.match((await full()).entries[0].skip, /refused/); await A('DELETE', '/api/record');
});
test('addresses: what counts as an id and how it is named', () => {
  for (const x of ['17', 'ORD-1001', 'INV2024', '2f1c9d1e-7a3b-4c4d-8e5f-0123456789ab', '2026-01-31', 'mia@corp.example', '5f2b8c1e9a7d4c3b2a1f0e9d']) assert.ok(isId(x), x); for (const x of ['orders', 'v1', 'v2', 'latest', 'oauth2', 'open-items', 'health']) assert.ok(!isId(x), x);
  assert.deepEqual(patternOf('/companies/7/addresses/3'), { path: '/companies/:companyId/addresses/:addressId', params: { companyId: '7', addressId: '3' } }); assert.equal(patternOf('/sales-orders/12').path, '/sales-orders/:salesOrderId'); assert.equal(patternOf('/12/34').path, '/:id/:id2'); assert.equal(patternOf('/orders/17', false).path, '/orders/17'); assert.equal(patternOf('/').path, '/'); assert.equal(patternOf('/a%20b/c').path, '/a b/c');
});
test('many answers: at most 20 examples, the rest is counted; noise in the query makes none', () => {
  const e = (id, query, body, status = 200) => ({ id, method: 'GET', path: '/x', query, status, headers: [], body, fields: { src: '', fields: {} }, times: 1, hidden: 0, skip: '' });
  let i = routesFromRecording(Array.from({ length: 30 }, (_, n) => e(n, [['page', String(n)]], `{"n":${n}}`)), { swap: false }).items[0]; assert.equal(i.route.scenarios.length, 20); assert.equal(i.left, 9);
  i = routesFromRecording([e(1, [['_', '1']], '{}'), e(2, [['_', '2']], '{}')], { swap: false }).items[0]; assert.equal(i.route.scenarios, undefined);
  i = routesFromRecording([e(1, [], '{"error":1}', 500), e(2, [], '{"ok":1}')], { swap: false }).items[0]; assert.equal(i.route.status, 200, 'a good answer is the default'); assert.equal(i.route.scenarios[0].status, 500);
  i = routesFromRecording([e(1, [], 'just text')], { swap: true }).items[0]; assert.match(i.problem, /could not be replaced/);
});
test('adding to a mock: the same address is replaced, fixed names stay in front of ids', () => {
  const r = (path, id, x = {}) => ({ id, method: 'GET', path, ...x }); const out = addToMock([r('/a/:id', '1', { name: 'mine' }), r('/b', '2'), r('/*', '3')], [r('/a/:id', 'n1', { body: 'new' }), r('/a/latest', 'n2'), r('/c', 'n3')]);
  assert.equal(out.replaced, 1); assert.deepEqual(out.routes.map((x) => [x.path, x.id]), [['/a/latest', 'n2'], ['/a/:id', '1'], ['/b', '2'], ['/c', 'n3'], ['/*', '3']]); assert.equal(out.routes[1].name, 'mine'); assert.equal(out.routes[1].body, 'new');
});
test('made-up ids: a hundred short ids stay a hundred different ids, in lists, records and conditions', () => {
  const ids = Array.from({ length: 90 }, (_, i) => i + 10); const e = (id, path, o) => ({ id, method: 'GET', path, query: [], status: 200, headers: [], body: JSON.stringify(o), fields: { src: '', fields: {} }, times: 1, hidden: 0, skip: '' });
  const { items } = routesFromRecording([e(1, '/orders', ids.map((id) => ({ id, ref: 'AB-' + id }))), ...ids.slice(0, 15).map((id, i) => e(i + 2, '/orders/' + id, { id, ref: 'AB-' + id }))], { swap: true }); const list = JSON.parse(items[0].route.body);
  assert.equal(new Set(list.map((x) => x.id)).size, 90); assert.equal(new Set(list.map((x) => x.ref)).size, 90); const r = items[1].route; assert.equal(r.scenarios.length, 14); r.scenarios.forEach((s, i) => { const b = JSON.parse(s.body); assert.equal(String(b.id), s.when[0].value); assert.deepEqual(b, list[i + 1]); });
});
