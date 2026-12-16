import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3342; const B = `http://127.0.0.1:${PORT}`;
let proc, dir, cookie = '';
const api = async (m, u, b) => { const r = await fetch(B + '/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'devhub', cookie }, body: b ? JSON.stringify(b) : undefined }); const sc = r.headers.getSetCookie?.(); if (sc?.length) cookie = sc.map((c) => c.split(';')[0]).join('; '); let d = null; try { d = await r.json(); } catch { /* none */ } return [r.status, d]; };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-echo-'));
  proc = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DEVHUB_DATA: dir, PORT: String(PORT), HOST: '127.0.0.1', POSTERN_MOCK_PORT: '18342', NODE_ENV: 'production' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const [s] = await api('POST', '/auth/register', { username: 'echouser1', password: 'S3cure-passw0rd!' }); assert.equal(s, 200, 'register');
});
test.after(() => { proc?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const id = 'e'.repeat(32);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims, header = { alg: 'RS256', typ: 'JWT' }) => `${b64(header)}.${b64(claims)}.c2lnbmF0dXJl`;
const now = () => Math.floor(Date.now() / 1000);
const call = async (p, o = {}) => { const r = await fetch(`${B}/mock/${id}${p}`, o); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ } return [r.status, j, t]; };
const logs = async () => (await api('GET', `/mocks/${id}/logs`))[1];

test('{{echo}} returns the request: method, path, query, headers incl. Authorization, JSON body and the decoded token', async () => {
  const [s] = await api('PUT', '/docs/mock/' + id, { name: 'Echo', enabled: true, cors: true, requireKey: false, key: '', routes: [
    { id: 'a', enabled: true, method: 'ANY', path: '/echo', status: 200, headers: [{ key: 'Content-Type', value: 'application/json' }], body: '{{echo}}', delay: 0 },
    { id: 'b', enabled: true, method: 'POST', path: '/who', status: 200, headers: [{ key: 'Content-Type', value: 'application/json' }], body: '{"sub":"{{jwt.claims.sub}}","alg":"{{jwt.header.alg}}","scope":"{{jwt.claims.scope}}"}', delay: 0 }] });
  assert.equal(s, 200);
  const token = jwt({ sub: 'cpi-client', scope: 'orders.write', iss: 'https://idp.example', exp: now() + 600 });
  const [st, j] = await call('/echo?x=1', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-token': 'abc', 'x-mock-key': 'should-not-show', cookie: 'sid=1' }, body: JSON.stringify({ orderId: '45', items: [1, 2] }) });
  assert.equal(st, 200); assert.equal(j.method, 'POST'); assert.equal(j.path, '/echo'); assert.deepEqual(j.query, { x: '1' });
  assert.equal(j.headers.authorization, `Bearer ${token}`, 'the caller sees its own Authorization header'); assert.equal(j.headers['x-token'], 'abc');
  assert.equal(j.headers['x-mock-key'], '••••'); assert.equal(j.headers.cookie, '••••');
  assert.deepEqual(j.body, { orderId: '45', items: [1, 2] });
  assert.equal(j.jwt.present, true); assert.equal(j.jwt.verified, false); assert.equal(j.jwt.header.alg, 'RS256'); assert.equal(j.jwt.claims.sub, 'cpi-client'); assert.equal(j.jwt.expired, false); assert.ok(j.jwt.expiresIn > 0);
  const [, w] = await call('/who', { method: 'POST', headers: { authorization: `Bearer ${token}` } }); assert.deepEqual(w, { sub: 'cpi-client', alg: 'RS256', scope: 'orders.write' });
});

test('expired, not-yet-valid, unreadable and missing tokens are described, never trusted', async () => {
  const get = async (auth) => (await call('/echo', { headers: auth ? { authorization: auth } : {} }))[1].jwt;
  const old = await get(`Bearer ${jwt({ sub: 'x', exp: now() - 60 })}`); assert.equal(old.expired, true); assert.ok(old.expiresIn < 0);
  const early = await get(`Bearer ${jwt({ sub: 'x', nbf: now() + 600 })}`); assert.equal(early.notYetValid, true);
  const bad = await get('Bearer aaa.bbb.ccc'); assert.equal(bad.present, true); assert.equal(bad.valid, false);
  assert.deepEqual(await get(''), { present: false }); assert.deepEqual(await get('Basic dXNlcjpwYXNz'), { present: false });
  assert.equal((await get(`Bearer ${jwt({ sub: 'x' }, { alg: 'none' })}`)).verified, false);
});

test('the request log shows the decoded token but still hides the Authorization header itself', async () => {
  await api('DELETE', `/mocks/${id}/logs`); const token = jwt({ sub: 'logged', exp: now() + 60 });
  await call('/echo', { headers: { authorization: `Bearer ${token}` } }); await call('/echo');
  const l = await logs(); assert.equal(l.length, 2);
  const withTok = l.find((e) => e.jwt); assert.equal(withTok.jwt.claims.sub, 'logged'); assert.equal(withTok.headers.authorization, '••••'); assert.ok(!JSON.stringify(l).includes(token), 'the raw token is never stored in the log');
  assert.equal(l.filter((e) => e.jwt).length, 1, 'no token, no jwt entry');
});

test('{{echo}} in an XML body is escaped, and a plain-text body still works', async () => {
  await api('PUT', '/docs/mock/' + id, { name: 'Echo', enabled: true, cors: true, requireKey: false, key: '', routes: [
    { id: 'x', enabled: true, method: 'ANY', path: '/x', status: 200, headers: [{ key: 'Content-Type', value: 'text/xml' }], body: '<echo>{{echo}}</echo>', delay: 0 }] });
  const [, , t] = await call('/x', { method: 'POST', body: '<a>&</a>', headers: { 'content-type': 'text/xml' } }); assert.match(t, /^<echo>/); assert.ok(!/<a>/.test(t), 'the request body is escaped, not inserted as markup'); assert.match(t, /&lt;a&gt;/);
});
