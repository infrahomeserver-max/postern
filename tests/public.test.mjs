// Integration + security tests for the public mock listener, keys, usage and peers. Spawns real servers.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const servers = []; const cleanups = [];
after(async () => { for (const s of servers) s.child.kill('SIGKILL'); for (const c of cleanups) await c(); });

const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function start({ data, app, mock, env = {} } = {}) {
  app ||= await freePort(); mock ||= await freePort(); data ||= fs.mkdtempSync(path.join(os.tmpdir(), 'pub-test-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env: { ...process.env, POSTERN_MOCK_REMEMBER: '1', DEVHUB_DATA: data, PORT: String(app), POSTERN_MOCK_PORT: String(mock), HOST: '127.0.0.1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !(/Postern listening/.test(out) && /Mock listener|Mock server is switched off/.test(out)); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(/Mock listener on|Mock server is switched off/.test(out), 'listener did not start: ' + out);
  const s = { child, app, mock, data, base: `http://127.0.0.1:${app}`, mbase: `http://127.0.0.1:${mock}`, log: () => out,
    stop: () => new Promise((r) => { child.once('exit', r); child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 4000).unref(); }) };
  servers.push(s); return s;
}
class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async req(method, p, body, headers = {}) {
    const r = await fetch(this.base + '/api' + p, { method, headers: { 'x-requested-with': 'devhub', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie?.()[0]; if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, text, headers: r.headers };
  }
  async login(u) { const r = await this.req('POST', '/auth/login', { username: u, password: 'S3cure-passw0rd!' }); assert.equal(r.status, 200, r.text); return this; }
  async register(u) { const r = await this.req('POST', '/auth/register', { username: u, password: 'S3cure-passw0rd!' }); assert.equal(r.status, 200, r.text); return this; }
}
const rid = () => crypto.randomBytes(16).toString('hex');
const mockDoc = (o = {}) => ({ name: 'Orders', enabled: true, cors: true, requireKey: false, key: '', routes: [{ id: 'r1', enabled: true, method: 'GET', path: '/journals', status: 200, headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], body: '{"ok":true}', delay: 0 }, { id: 'r2', enabled: true, method: 'ANY', path: '/echo', status: 200, headers: [], body: 'echo' }], ...o });
const get = (url, headers = {}) => fetch(url, { headers, redirect: 'manual' });
const raw = (port, payload, ms = 3000) => new Promise((resolve) => { const s = net.connect(port, '127.0.0.1'); let buf = ''; s.on('data', (d) => { buf += d; }); s.on('close', () => resolve(buf)); s.on('error', () => resolve(buf)); s.write(payload); setTimeout(() => { s.destroy(); resolve(buf); }, ms); });
const status = (resp) => Number((/^HTTP\/1\.\d (\d+)/.exec(resp) || [])[1] || 0);
const nonLoopbackIp = () => { for (const l of Object.values(os.networkInterfaces())) for (const i of l || []) if ((i.family === 'IPv4' || i.family === 4) && !i.internal) return i.address; return null; };

const S = await start();
const alice = await new Client(S.base).register('alice');
const bob = await new Client(S.base).register('bob');

test('listener starts on loopback only, sharing is off by default', async () => {
  const r = await alice.req('GET', '/public/settings');
  assert.equal(r.json.status.listening, true); assert.equal(r.json.status.host, '127.0.0.1'); assert.equal(r.json.settings.shareOnLan, false); assert.equal(r.json.settings.internetExposure, false); assert.equal(r.json.isAdmin, true);
  assert.equal((await bob.req('GET', '/public/settings')).json.isAdmin, false);
  const ip = nonLoopbackIp();
  if (ip) await assert.rejects(get(`http://${ip}:${S.mock}/.well-known/postern`), undefined, 'must not be reachable on the LAN address while sharing is off');
});

test('public paths and sharing fields are validated and normalised', async () => {
  const put = (id, extra) => alice.req('PUT', '/docs/mock/' + id, mockDoc(extra));
  for (const bad of ['mock/x', 'api/x', '../x', 'a b', 'a/%2e%2e/b', '<script>', 'x'.repeat(130), 'a/b/c/d/e/f/g']) assert.equal((await put(rid(), { publicPath: bad })).status, 400, bad);
  assert.equal((await put(rid(), { keys: [{ label: '<b>', key: 'a'.repeat(20) }] })).status, 400);
  assert.equal((await put(rid(), { keys: [{ label: 'a', key: 'short' }] })).status, 400);
  assert.equal((await put(rid(), { keys: [{ label: 'a', key: 'k'.repeat(20) }, { label: 'A', key: 'j'.repeat(20) }] })).status, 400, 'labels unique, case-insensitive');
  assert.equal((await put(rid(), { keys: new Array(21).fill(0).map((_, i) => ({ label: 'k' + i, key: 'k'.repeat(20) })) })).status, 400);
  const id = rid(); assert.equal((await put(id, { publicPath: '  /GlTran/Mock/Orders/  ', system: 'Work<day>' })).status, 200);
  const list = (await alice.req('GET', '/docs/mock')).json; const m = list.find((x) => x.id === id);
  assert.equal(m.publicPath, 'gltran/mock/orders'); assert.equal(m.system, 'Workday'); assert.equal(m.shared, false);
  assert.equal((await put(id, { publicPath: 'gltran/mock/orders' })).status, 200, 'same mock may re-save its own path');
  assert.equal((await put(rid(), { publicPath: 'GLTRAN/mock/orders' })).status, 409, 'path already used, case-insensitively');
  assert.equal((await bob.req('PUT', '/docs/mock/' + rid(), mockDoc({ publicPath: 'gltran/mock/orders' }))).status, 409, 'and across accounts');
  assert.equal((await alice.req('DELETE', '/docs/mock/' + id)).status, 200);
  assert.equal((await put(rid(), { publicPath: 'gltran/mock/orders' })).status, 200, 'a deleted mock frees its path');
});

const M1 = rid(), M2 = rid(), M3 = rid();
test('friendly address serves shared mocks; unshared ones are indistinguishable from unknown', async () => {
  assert.equal((await alice.req('DELETE', '/docs/mock')).status, 200);
  assert.equal((await alice.req('PUT', '/docs/mock/' + M1, mockDoc({ name: 'Orders', publicPath: 'GlTran/mock/Orders', shared: true, system: 'Workday' }))).status, 200);
  assert.equal((await alice.req('PUT', '/docs/mock/' + M2, mockDoc({ name: 'Private', publicPath: 'private/thing', shared: false, routes: [{ id: 'x', enabled: true, method: 'GET', path: '/x', status: 200, headers: [], body: 'secret' }] }))).status, 200);
  const ok = await get(`${S.mbase}/gltran/mock/orders/journals`); assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { ok: true });
  assert.equal((await get(`${S.mbase}/GLTRAN/Mock/ORDERS/journals`)).status, 200, 'case-insensitive');
  assert.equal((await get(`${S.mbase}/gltran/mock/orders/journals?x=1&y=2`)).status, 200);
  const hidden = await get(`${S.mbase}/private/thing/x`), unknown = await get(`${S.mbase}/nope/nope/x`);
  assert.equal(hidden.status, 404); assert.equal(unknown.status, 404); assert.equal(await hidden.text(), await unknown.text(), 'same body: no existence oracle');
  const byId = await get(`${S.mbase}/mock/${M2}/x`); assert.equal(byId.status, 200); assert.equal(await byId.text(), 'secret', 'the local machine can still use the classic address');
  assert.equal((await get(`${S.base}/mock/${M2}/x`)).status, 200, 'app-port address unchanged');
});

test('keys: labelled, constant-time checked, masked in logs; caller names are sanitised', async () => {
  assert.equal((await alice.req('PUT', '/docs/mock/' + M3, mockDoc({ name: 'Keyed', publicPath: 'keyed/mock/one', shared: true, requireKey: true }))).status, 200);
  assert.equal((await get(`${S.mbase}/keyed/mock/one/journals`)).status, 401, 'requireKey with no key configured fails closed');
  const k1 = (await alice.req('POST', `/mocks/${M3}/keys`, { label: 'carol' })).json; assert.equal(k1.label, 'carol'); assert.match(k1.key, /^[\w-]{20,}$/);
  const k2 = (await alice.req('POST', `/mocks/${M3}/keys`, { label: 'qa team' })).json;
  assert.equal((await alice.req('POST', `/mocks/${M3}/keys`, { label: 'CAROL' })).status, 409);
  assert.equal((await alice.req('POST', `/mocks/${M3}/keys`, { label: '<x>' })).status, 400);
  assert.equal((await bob.req('POST', `/mocks/${M3}/keys`, { label: 'evil' })).status, 404, "another account can't touch the keys");
  assert.equal((await get(`${S.mbase}/keyed/mock/one/journals`)).status, 401);
  assert.equal((await get(`${S.mbase}/keyed/mock/one/journals`, { 'x-mock-key': 'wrong' + k1.key })).status, 401);
  assert.equal((await get(`${S.mbase}/keyed/mock/one/journals`, { 'x-mock-key': k1.key })).status, 200);
  assert.equal((await get(`${S.mbase}/keyed/mock/one/journals?mockKey=${k2.key}`)).status, 200);
  const logs = (await alice.req('GET', `/mocks/${M3}/logs`)).json;
  const carol = logs.find((l) => l.caller === 'carol'), qa = logs.find((l) => l.caller === 'qa team');
  assert.ok(carol && carol.verified === true && qa && qa.verified === true);
  assert.ok(!JSON.stringify(logs).includes(k1.key) && !JSON.stringify(logs).includes(k2.key), 'keys never appear in the log');
  assert.ok(qa.path.includes('mockKey=••••'));
  assert.ok(logs.every((l) => l.ip && l.scope));
  // a caller can't impersonate a verified key holder with the caller header when a key is required
  const imp = await get(`${S.mbase}/keyed/mock/one/journals`, { 'x-mock-caller': 'carol' }); assert.equal(imp.status, 401);
  assert.equal((await alice.req('DELETE', `/mocks/${M3}/keys/carol`)).status, 200);
  assert.equal((await get(`${S.mbase}/keyed/mock/one/journals`, { 'x-mock-key': k1.key })).status, 401, 'a deleted key stops working immediately');
  // self-declared caller on an open mock
  await get(`${S.mbase}/gltran/mock/orders/journals`, { 'x-mock-caller': 'dave' });
  await get(`${S.mbase}/gltran/mock/orders/journals`, { 'x-mock-caller': '<script>alert(1)</script>' });
  await get(`${S.mbase}/gltran/mock/orders/journals`, { 'x-mock-caller': 'x'.repeat(200) });
  const l1 = (await alice.req('GET', `/mocks/${M1}/logs`)).json;
  assert.ok(l1.some((l) => l.caller === 'dave' && l.verified === false)); assert.ok(l1.every((l) => !l.caller || !/[<>]/.test(l.caller)), 'the parsed caller is never markup (raw headers stay in the log as text, as sent)'); assert.equal(l1.filter((l) => l.caller && l.caller.length > 40).length, 0);
  const raws = await raw(S.mock, `GET /gltran/mock/orders/journals HTTP/1.1\r\nHost: x\r\nX-Mock-Caller: a\u0000b\r\nConnection: close\r\n\r\n`); assert.ok([200, 400].includes(status(raws)));
  const u = (await alice.req('GET', '/usage?days=1')).json; assert.ok(u.byCaller.some((c) => c.key === 'carol') && u.byCaller.some((c) => c.key === 'dave'));
});

test('key guessing from one address is slowed down per mock', async () => {
  const M4 = rid(); assert.equal((await alice.req('PUT', '/docs/mock/' + M4, mockDoc({ name: 'Lock', publicPath: 'lock/mock/one', shared: true, requireKey: true }))).status, 200);
  const k = (await alice.req('POST', `/mocks/${M4}/keys`, { label: 'lock' })).json;
  const codes = []; for (let i = 0; i < 24; i++) codes.push((await get(`${S.mbase}/lock/mock/one/journals`, { 'x-mock-key': 'guess' + i + 'x'.repeat(16) })).status);
  assert.ok(codes.slice(0, 20).every((c) => c === 401), codes.join()); assert.ok(codes.slice(20).every((c) => c === 429), codes.join());
  assert.equal((await get(`${S.mbase}/lock/mock/one/journals`, { 'x-mock-key': k.key })).status, 429, 'locked even for the right key for a minute');
  assert.equal((await get(`${S.mbase}/gltran/mock/orders/journals`)).status, 200, 'other mocks are unaffected');
});

test('settings API: admin only, validated, atomic (a failed change keeps the old listener)', async () => {
  const put = (c, b) => c.req('PUT', '/public/settings', b);
  assert.equal((await put(bob, { shareOnLan: true })).status, 403);
  for (const b of [{ port: 'abc' }, { port: 1023 }, { port: 70000 }, { port: 1.5 }, { port: S.app }, { allowedNets: ['0.0.0.0/0'] }, { allowedNets: ['::/0'] }, { allowedNets: ['x'] }, { allowedNets: 'x' }, { trustProxy: ['nope'] }, { internetExposure: true }, 'str', [], null])
    assert.equal((await put(alice, b)).status, 400, JSON.stringify(b));
  assert.equal((await alice.req('PUT', '/public/settings', undefined)).status, 400);
  const busy = net.createServer(); const bp = await freePort(); await new Promise((r) => busy.listen(bp, '127.0.0.1', r)); cleanups.push(() => new Promise((r) => busy.close(r)));
  const r = await put(alice, { port: bp }); assert.equal(r.status, 409); assert.match(r.json.error, /in use/i);
  assert.equal((await get(`${S.mbase}/gltran/mock/orders/journals`)).status, 200, 'old listener still serving');
  const np = await freePort(); const ok = await put(alice, { port: np }); assert.equal(ok.status, 200); assert.equal(ok.json.status.port, np);
  assert.equal((await get(`http://127.0.0.1:${np}/gltran/mock/orders/journals`)).status, 200);
  await assert.rejects(get(`${S.mbase}/gltran/mock/orders/journals`), undefined, 'old port is closed');
  S.mock = np; S.mbase = `http://127.0.0.1:${np}`;
  assert.equal((await alice.req('GET', '/public/info')).json.port, np);
});

test('LAN gate: private sources only, allow-list, trusted-proxy rule, shared-only, internet needs a key', async () => {
  const cfg = async (b) => { const r = await alice.req('PUT', '/public/settings', b); assert.equal(r.status, 200, r.text); S.mock = r.json.status.port; S.mbase = `http://127.0.0.1:${S.mock}`; return r.json; };
  const j = await cfg({ shareOnLan: true, trustProxy: ['127.0.0.1'], allowedNets: [], internetExposure: false });
  assert.equal(j.status.host, '0.0.0.0'); assert.equal(j.status.listening, true);
  const as = (ip, p, h = {}) => get(S.mbase + p, { 'x-forwarded-for': ip, ...h });
  assert.equal((await as('192.168.1.50', '/gltran/mock/orders/journals')).status, 200, 'private LAN address, shared mock');
  assert.equal((await as('192.168.1.50', '/private/thing/x')).status, 404, 'unshared by friendly path');
  assert.equal((await as('192.168.1.50', `/mock/${M2}/x`)).status, 404, 'unshared by id from a remote address');
  assert.equal((await as('192.168.1.50', `/mock/${M1}/journals`)).status, 200, 'shared by id works remotely');
  const deny = await as('8.8.8.8', '/gltran/mock/orders/journals'); assert.equal(deny.status, 403); assert.deepEqual(await deny.json(), { error: 'Not allowed from this address' });
  assert.equal((await as('2001:4860:4860::8888', '/.well-known/postern')).status, 403);
  assert.equal((await as('8.8.8.8, 192.168.1.50', '/.well-known/postern')).status, 200, 'right-most untrusted hop is the caller');
  assert.equal((await as('192.168.1.50, 8.8.8.8', '/.well-known/postern')).status, 403, 'a forged private address on the left does not help');
  assert.equal((await as('garbage', '/.well-known/postern')).status, 200, 'unparsable header is ignored: the peer (loopback) is used');
  await cfg({ allowedNets: ['10.0.0.0/8'] });
  assert.equal((await as('192.168.1.50', '/.well-known/postern')).status, 403, 'private but outside the allow-list');
  assert.equal((await as('10.1.2.3', '/.well-known/postern')).status, 200);
  assert.equal((await get(`${S.mbase}/.well-known/postern`)).status, 200, 'loopback is always allowed');
  await cfg({ allowedNets: [], internetExposure: true });
  assert.equal((await as('8.8.8.8', '/gltran/mock/orders/journals')).status, 404, 'internet caller, mock without a key: refused like unknown');
  const k = (await alice.req('POST', `/mocks/${M3}/keys`, { label: 'net' })).json;
  assert.equal((await as('8.8.8.8', '/keyed/mock/one/journals')).status, 401);
  assert.equal((await as('8.8.8.8', '/keyed/mock/one/journals', { 'x-mock-key': k.key })).status, 200);
  assert.equal((await as('8.8.8.8', '/')).status, 200, 'listing is reachable once allowed');
  const logs = (await alice.req('GET', `/mocks/${M3}/logs`)).json; assert.ok(logs.some((l) => l.scope === 'internet' && l.caller === 'net'));
  await cfg({ internetExposure: false, allowedNets: [] });
  assert.equal((await as('8.8.8.8', '/.well-known/postern')).status, 403, 'switching it off closes the door at once');
  const ip = nonLoopbackIp();
  if (ip) { const r = await get(`http://${ip}:${S.mock}/.well-known/postern`); assert.ok([200, 403].includes(r.status)); if (!/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(ip)) assert.equal(r.status, 403, 'a public-looking source is refused'); }
  assert.ok((await alice.req('GET', '/usage?days=1')).json.totals.blocked >= 1, 'refusals are counted');
  await cfg({ trustProxy: [] });
  assert.equal((await as('8.8.8.8', '/.well-known/postern')).status, 200, 'without a trusted proxy the header is ignored (peer is loopback)');
});

test('turning sharing off again closes the LAN socket', async () => {
  const r = await alice.req('PUT', '/public/settings', { shareOnLan: false, internetExposure: false, trustProxy: [] }); assert.equal(r.status, 200); assert.equal(r.json.status.host, '127.0.0.1');
  S.mock = r.json.status.port; S.mbase = `http://127.0.0.1:${S.mock}`;
  const ip = nonLoopbackIp(); if (ip) await assert.rejects(get(`http://${ip}:${S.mock}/.well-known/postern`));
  assert.equal((await get(`${S.mbase}/gltran/mock/orders/journals`)).status, 200);
});

test('per-address rate limit protects the listener', async () => {
  await alice.req('PUT', '/public/settings', { shareOnLan: true, trustProxy: ['127.0.0.1'] });
  const info = (await alice.req('GET', '/public/settings')).json; S.mock = info.status.port; S.mbase = `http://127.0.0.1:${S.mock}`;
  const rs = await Promise.all(new Array(900).fill(0).map(() => get(S.mbase + '/.well-known/postern', { 'x-forwarded-for': '192.168.7.7' }).then((r) => r.status).catch(() => 0)));
  assert.ok(rs.includes(429), 'some requests were refused'); assert.ok(rs.filter((c) => c === 200).length >= 100);
  assert.equal((await get(S.mbase + '/.well-known/postern', { 'x-forwarded-for': '192.168.7.8' })).status, 200, 'another address is unaffected');
  await alice.req('PUT', '/public/settings', { shareOnLan: false, trustProxy: [] }); const i2 = (await alice.req('GET', '/public/settings')).json; S.mock = i2.status.port; S.mbase = `http://127.0.0.1:${S.mock}`;
});

test('listing page and well-known document are safe and complete', async () => {
  const id = rid(); assert.equal((await alice.req('PUT', '/docs/mock/' + id, mockDoc({ name: '<img src=x onerror=alert(1)>', publicPath: 'xss/test', shared: true, system: '<b>x</b>' }))).status, 200);
  const off = rid(); await alice.req('PUT', '/docs/mock/' + off, mockDoc({ name: 'Disabled one', publicPath: 'off/one', shared: true, enabled: false }));
  await new Promise((r) => setTimeout(r, 3200)); // listing cache
  const page = await get(S.mbase + '/'); const html = await page.text();
  assert.equal(page.status, 200); assert.ok(!html.includes('<img src=x') && !html.includes('<b>x</b>'), 'markup in names cannot become elements');
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/); assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(html.includes('alice') && html.includes('gltran/mock/orders') && !html.includes('private/thing') && !html.includes('off/one'), 'only shared + enabled + with a path');
  const wk = await (await get(S.mbase + '/.well-known/postern')).text(); const j = JSON.parse(wk);
  assert.equal(j.app, 'postern'); assert.ok(j.mocks.some((m) => m.path === 'gltran/mock/orders' && m.owner === 'alice' && m.system === 'Workday'));
  assert.ok(!/"key"|"keys"|"id"|mockKey/.test(wk), 'no keys or internal ids are ever listed'); assert.ok(!wk.includes(M1) && !wk.includes(M2));
  assert.ok(!JSON.stringify(j).includes('<'));
});

test('the listener never exposes the app, and shrugs off hostile requests', async () => {
  for (const p of ['/api/ping', '/api/docs/mock', '/api/auth/me', '/assets/index.js', '/sandbox', '/index.html', '/sample/workday/x']) { const r = await get(S.mbase + p); assert.equal(r.status, 404, p); assert.ok(!/postern|users|alice/i.test((await r.text()).replace(/"app":"postern"/, '')), p); }
  for (const p of ['/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/gltran/mock/orders/..%2f..%2f..%2fetc%2fpasswd', '/gltran/mock/orders/%00', '/%', '/gltran/mock/orders/%E0%A4%A', '//gltran/mock/orders/journals', '/gltran/../gltran/mock/orders/journals']) {
    const r = await raw(S.mock, `GET ${p} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`); assert.ok([200, 400, 404].includes(status(r)), p + ' -> ' + r.slice(0, 40)); assert.ok(!/root:|bin\/bash/.test(r));
  }
  assert.equal(status(await raw(S.mock, `GET / HTTP/1.1\r\nHost: x\r\nX-Big: ${'a'.repeat(20000)}\r\nConnection: close\r\n\r\n`)), 431, 'oversized headers');
  const big = await fetch(S.mbase + '/gltran/mock/orders/echo', { method: 'POST', body: Buffer.alloc(2 * 1024 * 1024, 65) }); assert.equal(big.status, 413);
  assert.equal((await fetch(S.mbase + '/gltran/mock/orders/echo', { method: 'POST', body: 'small' })).status, 200);
  assert.equal((await fetch(S.mbase + '/gltran/mock/orders/journals', { method: 'OPTIONS', headers: { 'access-control-request-headers': 'x-mock-key' } })).status, 204);
  assert.ok([404, 400].includes(status(await raw(S.mock, 'TRACE / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'))));
  assert.equal(status(await raw(S.mock, 'GARBAGE\r\n\r\n')), 400);
  assert.equal((await get(S.mbase + '/.well-known/postern')).status, 200, 'still alive');
});

test('the app-side API needs a session and the CSRF header', async () => {
  const anon = new Client(S.base);
  for (const [m, p] of [['GET', '/public/settings'], ['PUT', '/public/settings'], ['GET', '/public/info'], ['POST', '/public/test'], ['GET', '/public/peers'], ['PUT', '/public/peers'], ['GET', '/public/shared'], ['GET', '/usage'], ['DELETE', '/usage'], ['PUT', '/usage/keep'], ['POST', `/mocks/${M1}/keys`]])
    assert.equal((await anon.req(m, p, m === 'GET' ? undefined : {})).status, 401, m + ' ' + p);
  const r = await fetch(S.base + '/api/public/settings', { method: 'PUT', headers: { cookie: alice.cookie, 'content-type': 'application/json' }, body: '{"port":19999}' }); assert.equal(r.status, 403, 'no CSRF header');
});

test('bulk import keeps public paths unique and validates keys', async () => {
  const a = rid(), b = rid(); const items = [{ ...mockDoc({ publicPath: 'bulk/same', name: 'A' }), id: a }, { ...mockDoc({ publicPath: 'bulk/same', name: 'B' }), id: b }];
  assert.equal((await alice.req('POST', '/docs/mock/bulk', { items })).status, 200);
  const l = (await alice.req('GET', '/docs/mock')).json; assert.equal(l.filter((m) => m.publicPath === 'bulk/same').length, 1, 'duplicate dropped instead of failing the import');
  assert.equal((await alice.req('POST', '/docs/mock/bulk', { items: [{ ...mockDoc({ keys: [{ label: 'x', key: 'tiny' }] }), id: rid() }] })).status, 400);
  assert.equal((await alice.req('POST', '/docs/mock/bulk', { items: [{ ...mockDoc({ publicPath: '../evil' }), id: rid() }] })).status, 400);
});

test('usage: outgoing requests are counted by host with sizes; keep=false and clear work', async () => {
  const target = http.createServer((q, s) => { q.resume(); s.end('x'.repeat(5000)); }); const tp = await freePort(); await new Promise((r) => target.listen(tp, '127.0.0.1', r)); cleanups.push(() => new Promise((r) => target.close(r)));
  await alice.req('DELETE', '/usage');
  const send = (url, body) => alice.req('POST', '/http/send', { method: 'POST', url, headers: [], body: { mode: 'raw', raw: body } });
  assert.equal((await send(`http://127.0.0.1:${tp}/a?secret=1`, 'hello')).status, 200);
  assert.equal((await send(`http://127.0.0.1:${tp}/b`, 'hello world')).status, 200);
  const dead = await freePort(); assert.equal((await send(`http://127.0.0.1:${dead}/x`, '')).status, 502);
  const u = (await alice.req('GET', '/usage?days=1')).json;
  assert.equal(u.totals.out.calls, 3); assert.equal(u.totals.out.errors, 1); assert.equal(u.totals.out.bytesRecv, 10000); assert.equal(u.totals.out.bytesSent, 16);
  const h = u.byHost.find((r) => r.key === `127.0.0.1:${tp}`); assert.equal(h.calls, 2); assert.ok(!JSON.stringify(u).includes('secret=1') && !JSON.stringify(u).includes('/a?'), 'paths and queries are never stored');
  assert.equal((await alice.req('PUT', '/usage/keep', { keep: false })).json.keep, false);
  await send(`http://127.0.0.1:${tp}/c`, 'x'); assert.equal((await alice.req('GET', '/usage?days=1')).json.totals.out.calls, 3, 'not recorded while off');
  await alice.req('PUT', '/usage/keep', { keep: true }); assert.equal((await alice.req('DELETE', '/usage')).status, 200); assert.equal((await alice.req('GET', '/usage?days=1')).json.totals.out.calls, 0);
  assert.equal((await bob.req('GET', '/usage?days=1')).json.totals.out.calls, 0, "bob never sees alice's numbers");
  assert.equal((await alice.req('GET', '/usage?days=abc')).json.days, 7); assert.equal((await alice.req('GET', '/usage?days=99999')).json.days, 90);
});

test('settings and usage survive a restart (flushed on shutdown)', async () => {
  await alice.req('PUT', '/public/settings', { shareOnLan: true, allowedNets: ['192.168.0.0/16'], announce: false });
  const s0 = (await alice.req('GET', '/public/settings')).json; const port = s0.status.port;
  await get(`${S.mbase}/gltran/mock/orders/journals`); const before = (await alice.req('GET', '/usage?days=1')).json.totals.in.calls; assert.ok(before >= 1);
  await S.stop();
  const S2 = await start({ data: S.data, app: S.app, mock: port }); const a2 = new Client(S2.base);
  assert.equal((await a2.req('POST', '/auth/login', { username: 'alice', password: 'S3cure-passw0rd!' })).status, 200);
  const s1 = (await a2.req('GET', '/public/settings')).json; assert.equal(s1.settings.shareOnLan, true); assert.deepEqual(s1.settings.allowedNets, ['192.168.0.0/16']); assert.equal(s1.status.host, '0.0.0.0');
  assert.equal((await a2.req('GET', '/usage?days=1')).json.totals.in.calls, before, 'usage kept across the restart');
  assert.equal((await get(`${S2.mbase}/gltran/mock/orders/journals`)).status, 200, 'public paths are rebuilt at startup');
  assert.equal(fs.statSync(path.join(S.data, 'public.json')).mode & 0o077, 0, 'settings file is private');
});

test('port already taken at startup: the app still starts and says why', async () => {
  const busy = net.createServer(); const bp = await freePort(); await new Promise((r) => busy.listen(bp, '127.0.0.1', r)); cleanups.push(() => new Promise((r) => busy.close(r)));
  const app = await freePort(); const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-test-'));
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env: { ...process.env, POSTERN_MOCK_REMEMBER: '1', DEVHUB_DATA: data, PORT: String(app), POSTERN_MOCK_PORT: String(bp), HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  servers.push({ child }); let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 60 && !/could not start/.test(out); i++) await new Promise((r) => setTimeout(r, 100));
  assert.match(out, /could not start: That port is already in use/); const c = await new Client(`http://127.0.0.1:${app}`).register('solo');
  const s = (await c.req('GET', '/public/settings')).json; assert.equal(s.status.listening, false); assert.match(s.status.error, /in use/);
  assert.equal((await c.req('GET', '/auth/me')).json.user.username, 'solo', 'the app itself works');
  const np = await freePort(); assert.equal((await c.req('PUT', '/public/settings', { port: np })).status, 200); assert.equal((await get(`http://127.0.0.1:${np}/.well-known/postern`)).status, 200, 'recovers by choosing another port');
});

/* ---------------- peers and mock:// ---------------- */
test('peers: add by address, mock:// reaches a shared mock on another machine, caller identity travels', async () => {
  const B = await start(); const C = await start(); const A = await start();
  const b = await new Client(B.base).register('priya'); const c = await new Client(C.base).register('dave'); const a = await new Client(A.base).register('carol');
  const bid = rid(); await b.req('PUT', '/docs/mock/' + bid, mockDoc({ name: 'B orders', publicPath: 'gltran/mock/orders', shared: true, routes: [{ id: 'j', enabled: true, method: 'GET', path: '/journals', status: 200, headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], body: '{"from":"B"}' }] }));
  await b.req('PUT', '/public/settings', { shareOnLan: true });
  for (const bad of ['ftp://x', 'javascript:alert(1)', 'http://user:pw@host:1', 'not a url', '', 5, null]) assert.equal((await a.req('PUT', '/public/peers', { peers: [bad] })).status, 400, String(bad));
  assert.equal((await a.req('PUT', '/public/peers', { peers: new Array(31).fill('http://127.0.0.1:1') })).status, 400);
  const chk = await a.req('POST', '/public/peers/check', { url: B.mbase }); assert.equal(chk.json.ok, true); assert.equal(chk.json.mocks, 1);
  assert.equal((await a.req('POST', '/public/peers/check', { url: `http://127.0.0.1:${await freePort()}` })).json.ok, false);
  assert.equal((await a.req('PUT', '/public/peers', { peers: [B.mbase, B.mbase + '/'] })).json.peers.length, 1, 'duplicates collapse');
  await a.req('POST', '/public/peers/refresh'); const peers = (await a.req('GET', '/public/peers')).json.peers; assert.equal(peers[0].ok, true); assert.equal(peers[0].data.mocks[0].path, 'gltran/mock/orders'); assert.equal(peers[0].data.mocks[0].owner, 'priya');
  const sh = (await a.req('GET', '/public/shared')).json; assert.equal(sh.peers.length, 1);
  const send = (client, url) => client.req('POST', '/http/send', { method: 'GET', url, headers: [] });
  const r = await send(a, 'mock://gltran/mock/orders/journals?x=1'); assert.equal(r.status, 200, r.text); assert.deepEqual(JSON.parse(r.json.bodyText), { from: 'B' });
  const blog = (await b.req('GET', `/mocks/${bid}/logs`)).json; assert.ok(blog.some((l) => l.caller === 'carol' && l.verified === false), "B's log shows the calling user");
  const bu = (await b.req('GET', '/usage?days=1')).json; assert.ok(bu.byCaller.some((x) => x.key === 'carol'));
  const nf = await send(a, 'mock://gltran/mock/orders/nothing'); assert.equal(nf.status, 200); assert.equal(nf.json.status, 404, "the mock's own fallback answer is passed through");
  assert.equal((await send(a, 'mock://nope/nothing/here')).status, 404);
  for (const bad of ['mock://', 'mock:///', 'mock://a@', 'mock://../etc', 'mock://x y']) assert.ok([400, 404].includes((await send(a, bad)).status), bad);
  assert.equal((await send(a, 'MOCK://gltran/mock/orders/journals')).status, 200, 'scheme is case-insensitive');
  // own mock wins and works while private (classic id address, never the guessable path)
  const aid = rid(); await a.req('PUT', '/docs/mock/' + aid, mockDoc({ name: 'A private', publicPath: 'gltran/mock/orders', shared: false, routes: [{ id: 'j', enabled: true, method: 'GET', path: '/journals', status: 200, headers: [], body: 'from A' }] }));
  const own = await send(a, 'mock://gltran/mock/orders/journals'); assert.equal(own.json.bodyText, 'from A');
  // another account on A cannot use someone's unshared path through mock://
  const bob2 = await new Client(A.base).register('bob2'); assert.equal((await send(bob2, 'mock://gltran/mock/orders/journals')).json?.bodyText === 'from A', false, 'unshared mock of another account is not reachable');
  // ambiguity between two peers
  const cid = rid(); await c.req('PUT', '/docs/mock/' + cid, mockDoc({ name: 'C orders', publicPath: 'gltran/mock/orders', shared: true })); await c.req('PUT', '/public/settings', { shareOnLan: true });
  const d = await new Client((await start()).base).register('eve');
  await d.req('PUT', '/public/peers', { peers: [B.mbase, C.mbase] }); await d.req('POST', '/public/peers/refresh');
  const amb = await send(d, 'mock://gltran/mock/orders/journals'); assert.equal(amb.status, 409); assert.match(amb.json.error, /exists on/);
  // only the admin may change peers
  assert.equal((await bob2.req('PUT', '/public/peers', { peers: [] })).status, 403);
  // own address is never listed as a peer
  await a.req('PUT', '/public/peers', { peers: [A.mbase] }); await a.req('POST', '/public/peers/refresh'); const self = (await a.req('GET', '/public/peers')).json.peers; assert.equal(self.length, 1); assert.equal(self[0].ok, null, 'never fetched'); assert.equal((await a.req('GET', '/public/shared')).json.peers.length, 0);
});

test('peers: hostile peer answers are contained', async () => {
  const mk = (handler) => new Promise(async (res) => { const s = http.createServer(handler); const p = await freePort(); s.listen(p, '127.0.0.1', () => { cleanups.push(() => new Promise((r) => { s.closeAllConnections?.(); s.close(r); })); res(`http://127.0.0.1:${p}`); }); });
  const notPostern = await mk((q, s) => s.end('{"hello":"world"}'));
  const redirect = await mk((q, s) => { s.statusCode = 302; s.setHeader('location', 'http://127.0.0.1:1/'); s.end(); });
  const huge = await mk((q, s) => { s.setHeader('content-type', 'application/json'); s.end('{"app":"postern","mocks":[],"pad":"' + 'x'.repeat(400000) + '"}'); });
  const html = await mk((q, s) => s.end('<script>alert(1)</script>'));
  const evil = await mk((q, s) => s.end(JSON.stringify({ app: 'postern', name: '<img onerror=x>', version: 1, port: 'x', mocks: [{ name: '<b>x</b>', system: '<i>', owner: 'o', path: '../../etc/passwd' }, { name: 'ok', path: 'fine/path', owner: 'z<z' }, { path: 'mock/reserved' }, { path: 5 }, null, 'str', ...new Array(400).fill({ name: 'n', path: 'many/one' })] })));
  const slow = await mk(() => { /* never answers */ });
  const s = await start(); const c = await new Client(s.base).register('hostile');
  const chk = async (u) => (await c.req('POST', '/public/peers/check', { url: u })).json;
  assert.match((await chk(notPostern)).error, /Not a Postern/); assert.match((await chk(redirect)).error, /Unexpected answer \(302\)/); assert.match((await chk(huge)).error, /too large/i); assert.ok((await chk(html)).ok === false);
  const t0 = Date.now(); const sl = await chk(slow); assert.equal(sl.ok, false); assert.match(sl.error, /3 seconds/); assert.ok(Date.now() - t0 < 5000);
  const ev = await chk(evil); assert.equal(ev.ok, true); assert.equal(ev.mocks, 295, 'only the first 300 entries are read; invalid ones are dropped');
  await c.req('PUT', '/public/peers', { peers: [evil] }); await c.req('POST', '/public/peers/refresh'); const p = (await c.req('GET', '/public/peers')).json.peers[0];
  assert.ok(p.data.mocks.every((m) => /^[a-z0-9._/-]+$/.test(m.path) && !m.path.includes('..') && !/[<>]/.test(JSON.stringify(m)))); assert.ok(!/[<>]/.test(p.data.name)); assert.equal(p.data.port, null);
});

test('announcements: switching them on never breaks sharing, even where multicast is unavailable', async () => {
  const s = await start(); const c = await new Client(s.base).register('mdns');
  const r = await c.req('PUT', '/public/settings', { shareOnLan: true, announce: true, discover: true }); assert.equal(r.status, 200); assert.equal(r.json.status.listening, true);
  await new Promise((x) => setTimeout(x, 800)); const st = (await c.req('GET', '/public/settings')).json; assert.equal(st.settings.announce, true);
  const off = await c.req('PUT', '/public/settings', { announce: false, discover: false, shareOnLan: false }); assert.equal(off.status, 200);
  assert.equal((await get(`http://127.0.0.1:${r.json.status.port}/.well-known/postern`)).status, 200);
});

/* ---------------- 0.1.1: network mode switch and device address ---------------- */
test('mode switch: this computer / local network / internet, one call, admin only, validated', async () => {
  const s = await start(); const a = await new Client(s.base).register('modeadmin'); const b = await new Client(s.base).register('modeuser');
  const mode = (c, m) => c.req('PUT', '/public/mode', { mode: m });
  assert.equal((await a.req('GET', '/public/settings')).json.mode, 'local');
  assert.equal((await mode(b, 'lan')).status, 403, 'only the first account');
  for (const bad of ['', 'LAN', 'wan', 5, null, undefined, ['lan'], { mode: 'lan' }]) assert.equal((await a.req('PUT', '/public/mode', { mode: bad })).status, 400, JSON.stringify(bad));
  assert.equal((await a.req('PUT', '/public/mode', undefined)).status, 400);
  assert.equal((await a.req('PUT', '/public/mode', { mode: '__proto__' })).status, 400);
  let r = await mode(a, 'lan'); assert.equal(r.status, 200); assert.equal(r.json.mode, 'lan'); assert.equal(r.json.status.host, '0.0.0.0'); assert.equal(r.json.settings.internetExposure, false);
  assert.equal((await a.req('GET', '/public/info')).json.mode, 'lan'); assert.equal((await a.req('GET', '/public/info')).json.isAdmin, true); assert.equal((await b.req('GET', '/public/info')).json.isAdmin, false);
  await a.req('PUT', '/public/settings', { announce: false, discover: false, allowedNets: ['10.0.0.0/8'], recordMac: true });
  r = await mode(a, 'internet'); assert.equal(r.json.mode, 'internet'); assert.equal(r.json.settings.internetExposure, true); assert.equal(r.json.settings.shareOnLan, true); assert.deepEqual(r.json.settings.allowedNets, ['10.0.0.0/8'], 'other options are kept');
  r = await mode(a, 'lan'); assert.equal(r.json.settings.internetExposure, false);
  await a.req('PUT', '/public/settings', { announce: true });
  r = await mode(a, 'local'); assert.equal(r.json.mode, 'local'); assert.equal(r.json.status.host, '127.0.0.1'); assert.equal(r.json.settings.shareOnLan, false); assert.equal(r.json.settings.internetExposure, false); assert.equal(r.json.settings.announce, false, 'switching to this-computer-only stops announcing');
  const ip = nonLoopbackIp(); if (ip) await assert.rejects(get(`http://${ip}:${r.json.status.port}/.well-known/postern`), undefined, 'closed to the network again');
  assert.equal((await get(`http://127.0.0.1:${r.json.status.port}/.well-known/postern`)).status, 200);
  assert.equal((await mode(a, 'local')).status, 200, 'same mode again is fine');
  const anon = new Client(s.base); assert.equal((await anon.req('PUT', '/public/mode', { mode: 'lan' })).status, 401);
  const noCsrf = await fetch(s.base + '/api/public/mode', { method: 'PUT', headers: { cookie: a.cookie, 'content-type': 'application/json' }, body: '{"mode":"internet"}' }); assert.equal(noCsrf.status, 403);
  assert.equal((await a.req('GET', '/public/settings')).json.mode, 'local');
  await fs.promises.readFile(path.join(s.data, 'public.json'), 'utf8').then((t) => assert.equal(JSON.parse(t).shareOnLan, false));
});

test('mode survives a restart', async () => {
  const s = await start(); const a = await new Client(s.base).register('keepmode'); const port = (await a.req('GET', '/public/settings')).json.status.port;
  assert.equal((await a.req('PUT', '/public/mode', { mode: 'lan' })).status, 200); await s.stop();
  const s2 = await start({ data: s.data, app: s.app, mock: port }); const a2 = new Client(s2.base); await a2.req('POST', '/auth/login', { username: 'keepmode', password: 'S3cure-passw0rd!' });
  assert.equal((await a2.req('GET', '/public/settings')).json.mode, 'lan');
});

test('device address option: off by default, validated, never invented for proxied or local callers', async () => {
  const s = await start(); const a = await new Client(s.base).register('macuser');
  assert.equal((await a.req('GET', '/public/settings')).json.settings.recordMac, false);
  assert.equal((await a.req('PUT', '/public/settings', { recordMac: 'yes' })).json.settings.recordMac, false, 'only a real true turns it on');
  const id = rid(); await a.req('PUT', '/docs/mock/' + id, mockDoc({ publicPath: 'mac/test', shared: true }));
  const r = await a.req('PUT', '/public/settings', { shareOnLan: true, recordMac: true, trustProxy: ['127.0.0.1'] }); assert.equal(r.status, 200); const mb = `http://127.0.0.1:${r.json.status.port}`;
  await get(mb + '/mac/test/journals', { 'x-forwarded-for': '192.168.5.5' }); await get(mb + '/mac/test/journals');
  const logs = (await a.req('GET', `/mocks/${id}/logs`)).json; assert.equal(logs.length, 2);
  assert.ok(logs.every((l) => l.mac === null), 'through a proxy, or from this computer, no device address is recorded: ' + JSON.stringify(logs.map((l) => l.mac)));
  assert.ok(!JSON.stringify(logs).match(/"mac":"[0-9a-f:]{17}"/));
});

/* ---------------- 0.1.2: internet is time-limited; live activity for the status indicator ---------------- */
const fast = { POSTERN_INTERNET_UNIT_MS: '400' };   // one "hour" is 400 ms in these tests
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
test('internet access: hours validated, defaults to 1, expires by itself, other modes disarm it', async () => {
  const s = await start({ env: fast }); const a = await new Client(s.base).register('inetadmin');
  const mode = (b) => a.req('PUT', '/public/mode', b);
  for (const h of [2, -1, 24, '1', 1.5, 'x', [1], {}]) assert.equal((await mode({ mode: 'internet', hours: h })).status, 400, 'hours ' + JSON.stringify(h));
  assert.equal((await a.req('GET', '/public/settings')).json.mode, 'local', 'a refused request changes nothing');
  assert.equal((await a.req('PUT', '/public/settings', { internetExposure: true, hours: 3 })).status, 400);
  let r = await mode({ mode: 'internet' }); assert.equal(r.status, 200); assert.equal(r.json.mode, 'internet'); const until = r.json.internetUntil; assert.ok(until > Date.now() && until <= Date.now() + 400 + 50, 'default is one unit: ' + (until - Date.now()));
  assert.equal((await a.req('GET', '/public/info')).json.internetUntil, until);
  await sleep(900); r = await a.req('GET', '/public/settings'); assert.equal(r.json.mode, 'lan', 'switched itself off, back to local network'); assert.equal(r.json.internetUntil, null); assert.equal(r.json.settings.internetKeep, false);
  const act = (await a.req('GET', '/public/activity')).json; assert.ok(act.expiredAt > 0 && Date.now() - act.expiredAt < 5000, 'the expiry is reported so the app can tell the user');
  r = await mode({ mode: 'internet', hours: 8 }); assert.ok(r.json.internetUntil - Date.now() > 8 * 400 - 100); assert.equal((await mode({ mode: 'lan' })).json.internetUntil, null, 'switching away cancels the timer');
  await sleep(500); assert.equal((await a.req('GET', '/public/settings')).json.mode, 'lan');
  r = await mode({ mode: 'internet', hours: 1 }); const u1 = r.json.internetUntil; await sleep(150); r = await mode({ mode: 'internet', hours: 8 }); assert.equal(r.json.internetUntil, u1, 'asking again while it is on does not extend the time');
  r = await a.req('PUT', '/public/settings', { internetExposure: false }); assert.equal(r.json.internetUntil, null); assert.equal(r.json.mode, 'lan');
  r = await a.req('PUT', '/public/settings', { internetExposure: true }); assert.equal(r.status, 200); assert.ok(r.json.internetUntil, 'the older settings call also gets the 1 hour default');
});

test('internet access does not survive a restart unless it was kept', async () => {
  const s = await start({ env: fast }); const a = await new Client(s.base).register('keepinet'); const port = (await a.req('GET', '/public/settings')).json.status.port;
  assert.equal((await a.req('PUT', '/public/mode', { mode: 'internet', hours: 8 })).status, 200); await s.stop();
  const s2 = await start({ data: s.data, app: s.app, mock: port, env: fast }); const a2 = new Client(s2.base); await a2.req('POST', '/auth/login', { username: 'keepinet', password: 'S3cure-passw0rd!' });
  let r = (await a2.req('GET', '/public/settings')).json; assert.equal(r.mode, 'lan', 'back to the local network, not the internet'); assert.equal(r.settings.shareOnLan, true, 'the local network part is kept'); assert.match(s2.log(), /Internet access was switched off at startup/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.data, 'public.json'), 'utf8')).internetExposure, false, 'and that is saved, not just in memory');
  assert.equal((await a2.req('PUT', '/public/mode', { mode: 'internet', hours: 0 })).json.internetUntil, null, 'kept: no end time'); assert.equal((await a2.req('GET', '/public/settings')).json.settings.internetKeep, true);
  await sleep(700); assert.equal((await a2.req('GET', '/public/settings')).json.mode, 'internet', 'no timer when kept'); await s2.stop();
  const s3 = await start({ data: s.data, app: s.app, mock: port, env: fast }); const a3 = new Client(s3.base); await a3.req('POST', '/auth/login', { username: 'keepinet', password: 'S3cure-passw0rd!' });
  assert.equal((await a3.req('GET', '/public/settings')).json.mode, 'internet', 'kept across the restart'); assert.ok(!/switched off at startup/.test(s3.log()));
  assert.equal((await a3.req('PUT', '/public/mode', { mode: 'local' })).json.settings.internetKeep, false, 'switching away clears the keep flag');
});

test('activity feed: counts for the indicator, privacy between accounts, nothing without a session', async () => {
  const s = await start({ env: fast }); const a = await new Client(s.base).register('actadmin'); const b = await new Client(s.base).register('actuser');
  const anon = new Client(s.base); assert.equal((await anon.req('GET', '/public/activity')).status, 401);
  let act = (await a.req('GET', '/public/activity')).json; assert.equal(act.mode, 'local'); assert.equal(act.listening, true); assert.equal(act.exposed, 0); assert.equal(act.recent.calls, 0); assert.equal(act.recent.last, null); assert.equal(act.isAdmin, true); assert.equal((await b.req('GET', '/public/activity')).json.isAdmin, false);
  const mk = async (c, path, o) => { const id = rid(); assert.equal((await c.req('PUT', '/docs/mock/' + id, mockDoc({ publicPath: path, shared: true, ...o }))).status, 200); return id; };
  const keyed = await mk(a, 'act/keyed', { requireKey: true }); await a.req('POST', `/mocks/${keyed}/keys`, { label: 'carol' }); const k = (await a.req('POST', `/mocks/${keyed}/keys`, { label: 'dave' })).json.key;
  await mk(a, 'act/open', {}); await mk(a, 'act/private', { shared: false }); await mk(a, 'act/off', { enabled: false }); const bid = await mk(b, 'act/bobs', {});
  await a.req('PUT', '/public/settings', { shareOnLan: true, trustProxy: ['127.0.0.1'] }); const mb = `http://127.0.0.1:${(await a.req('GET', '/public/settings')).json.status.port}`;
  act = (await a.req('GET', '/public/activity')).json; assert.equal(act.mode, 'lan'); assert.equal(act.shared, 2, 'mine: keyed + open; private and disabled do not count; bob\'s are his');
  assert.equal((await b.req('GET', '/public/activity')).json.shared, 1, "each account counts its own mocks");
  await a.req('PUT', '/public/mode', { mode: 'internet' }); act = (await a.req('GET', '/public/activity')).json; assert.equal(act.mode, 'internet'); assert.equal(act.exposed, 1, 'only the keyed mock answers the internet'); assert.equal(act.unkeyed, 0, 'a mock shared only with the network is not exposed to the internet, so it is not a warning'); assert.ok(act.internetUntil > 0);
  await a.req('PUT', '/public/mode', { mode: 'lan' }); assert.equal((await a.req('GET', '/public/activity')).json.exposed, 2); assert.equal((await a.req('GET', '/public/activity')).json.unkeyed, 0);
  await get(mb + '/act/open/journals');                                  // from this computer: not counted
  assert.equal((await a.req('GET', '/public/activity')).json.recent.calls, 0, 'calls from this computer are not "other computers"');
  await get(mb + '/act/open/journals', { 'x-forwarded-for': '192.168.7.7' }); await get(mb + '/act/keyed/journals', { 'x-forwarded-for': '192.168.7.8', 'x-mock-key': k }); await get(mb + '/act/bobs/journals', { 'x-forwarded-for': '192.168.7.9' });
  await get(mb + '/act/open/journals', { 'x-forwarded-for': '8.8.8.8' });  // refused: public address
  act = (await a.req('GET', '/public/activity')).json; assert.equal(act.recent.calls, 3, 'admin sees every account'); assert.equal(act.recent.callers, 3); assert.equal(act.recent.blocked, 1); assert.deepEqual(act.callers.sort(), ['192.168.7.7', '192.168.7.9', 'dave'].sort()); assert.equal(act.recent.last.scope, 'lan');
  const bact = (await b.req('GET', '/public/activity')).json; assert.equal(bact.recent.calls, 1, 'bob only sees calls to his own mock'); assert.deepEqual(bact.callers, ['192.168.7.9']); assert.equal(bact.recent.blocked, 0, 'refusals are the admin\'s business');
  assert.ok(!JSON.stringify(bact).includes('dave') && !JSON.stringify(bact).includes('carol'), 'no names from other accounts');
  assert.ok(!JSON.stringify(act).match(/mockKey|"key"/), 'no keys in the feed'); assert.ok(!JSON.stringify(act).includes(k));
  await a.req('PUT', '/public/settings', { shareOnLan: false, trustProxy: [] });
  const up = await fetch(S.base + '/api/public/activity', { method: 'GET', headers: { cookie: a.cookie } }); assert.equal(up.status, 401, 'a cookie from another server is not a session here');
});

test('public address: validated, editable, shown as a copyable base; detection only on request and only trusted answers', async () => {
  let answer = '203.0.113.7'; let hits = 0;
  const lookup = http.createServer((_q, r) => { hits++; r.writeHead(200, { 'content-type': 'text/plain' }); r.end(answer); });
  await new Promise((r) => lookup.listen(0, '127.0.0.1', r)); cleanups.push(() => new Promise((r) => lookup.close(r)));
  const s = await start({ env: { POSTERN_IPDETECT_URL: `http://127.0.0.1:${lookup.address().port}/` } });
  const a = await new Client(s.base).register('addradmin'); const b = await new Client(s.base).register('addrother');
  const info = async () => (await a.req('GET', '/public/info')).json;
  assert.equal((await info()).publicBase, null); assert.equal((await info()).publicHost, '');
  assert.equal(hits, 0, 'nothing is looked up unless asked');
  const put = (body) => a.req('PUT', '/public/settings', body);
  for (const h of ['http://1.2.3.4', '1.2.3.4:80', 'a b', 'x/y', 'user@host', '-bad.example', 'bad..example', '<script>', 'a'.repeat(300)]) assert.equal((await put({ publicHost: h })).status, 400, 'host ' + h);
  for (const p of [-1, 70000, 1.5, 'x']) assert.equal((await put({ publicPort: p })).status, 400, 'port ' + p);
  let r = await put({ publicHost: '  Mocks.Example.COM ' }); assert.equal(r.status, 200, r.text); assert.equal((await info()).publicBase, `http://mocks.example.com:${s.mock}`, 'defaults to the mock port');
  r = await put({ publicPort: 8443 }); assert.equal((await info()).publicBase, 'http://mocks.example.com:8443');
  r = await put({ publicPort: 80 }); assert.equal((await info()).publicBase, 'http://mocks.example.com', 'port 80 is left out');
  r = await put({ publicHost: '2001:db8::1', publicPort: '' }); assert.equal((await info()).publicBase, `http://[2001:db8::1]:${s.mock}`);
  r = await put({ publicHost: '' }); assert.equal((await info()).publicBase, null, 'can be cleared');
  assert.equal((await a.req('GET', '/public/settings')).json.settings.port, s.mock, 'saving the address does not touch the listener');
  assert.equal((await b.req('POST', '/public/detect-ip')).status, 403, 'admin only');
  assert.equal((await new Client(s.base).req('POST', '/public/detect-ip')).status, 401);
  r = await a.req('POST', '/public/detect-ip'); assert.equal(r.status, 200); assert.equal(r.json.ip, '203.0.113.7'); assert.equal(r.json.usable, true); assert.equal(hits, 1); assert.equal((await info()).publicHost, '', 'detect only reports; the app saves what the person accepts');
  answer = '192.168.1.5'; r = await a.req('POST', '/public/detect-ip'); assert.equal(r.json.usable, false, 'a private answer is not a public address');
  for (const bad of ['<html>nope</html>', 'x'.repeat(5000), '']) { answer = bad; r = await a.req('POST', '/public/detect-ip'); assert.equal(r.status, 502, 'answer ' + bad.slice(0, 10)); }
  answer = '203.0.113.7';
  // the Internet dialog's tick: look up once, only when nothing is set, and a failing lookup never blocks the switch
  r = await a.req('PUT', '/public/mode', { mode: 'internet', hours: 1, detectAddress: true }); assert.equal(r.status, 200); assert.equal(r.json.detected, '203.0.113.7'); assert.equal((await info()).publicHost, '203.0.113.7');
  const before = hits; await a.req('PUT', '/public/mode', { mode: 'lan' });
  await put({ publicHost: 'mine.example.org' }); r = await a.req('PUT', '/public/mode', { mode: 'internet', hours: 1, detectAddress: true }); assert.equal(r.json.detected, null); assert.equal((await info()).publicHost, 'mine.example.org', 'a typed address is never overwritten'); assert.equal(hits, before, 'and nothing is looked up');
  await put({ publicHost: '' }); await a.req('PUT', '/public/mode', { mode: 'lan' }); answer = 'garbage';
  r = await a.req('PUT', '/public/mode', { mode: 'internet', hours: 1, detectAddress: true }); assert.equal(r.status, 200); assert.equal(r.json.mode, 'internet'); assert.equal(r.json.detected, null);
  const wk = await (await get(s.mbase + '/.well-known/postern')).text(); assert.ok(!wk.includes('mine.example.org') && !wk.includes('203.0.113'), 'the address is never published by the listener');
  await s.stop(); const s2 = await start({ data: s.data, env: { POSTERN_IPDETECT_URL: `http://127.0.0.1:${lookup.address().port}/` }, mock: s.mock });
  const a2 = new Client(s2.base); a2.cookie = a.cookie; assert.equal((await a2.req('GET', '/public/info')).json.publicHost, '', 'cleared value persisted');
});

test('mock server Off: the port is closed, it stays off across restarts, and every way back on works', async () => {
  const s = await start(); const a = await new Client(s.base).register('offadmin');
  const open = (port) => new Promise((r) => { const c = net.connect(port, '127.0.0.1'); c.once('connect', () => { c.destroy(); r(true); }); c.once('error', () => r(false)); });
  const act = async () => (await a.req('GET', '/public/activity')).json;
  assert.equal(await open(s.mock), true, 'on by default (this computer only)'); assert.equal((await act()).mode, 'local');
  let r = await a.req('PUT', '/public/mode', { mode: 'off' }); assert.equal(r.status, 200, r.text); assert.equal(r.json.mode, 'off'); assert.equal(r.json.status.listening, false); assert.equal(r.json.status.error, null);
  assert.equal(await open(s.mock), false, 'nothing listens while off');
  const ac = await act(); assert.equal(ac.mode, 'off'); assert.equal(ac.listening, false); assert.equal(ac.error, null);
  assert.equal((await a.req('GET', '/public/settings')).json.settings.listen, false);
  r = await a.req('POST', '/public/test'); assert.equal(r.status, 200); assert.ok(r.json.results.length > 0 && r.json.results.every((x) => !x.ok), 'the address test finds nothing listening');
  assert.equal((await a.req('PUT', '/public/settings', { shareOnLan: true })).status, 400, 'sharing needs the server on');
  assert.equal((await a.req('PUT', '/public/settings', { internetExposure: true, shareOnLan: true })).status, 400);
  assert.equal((await a.req('PUT', '/public/settings', { port: s.mock + 1 })).status, 200, 'settings can still be edited while off'); assert.equal(await open(s.mock + 1), false);
  await a.req('PUT', '/public/settings', { port: s.mock });
  const home = await get(s.base + '/api/docs/settings', { headers: { cookie: a.cookie } }); assert.ok(home.status < 500, 'the app itself is unaffected');
  assert.equal((await a.req('PUT', '/public/mode', { mode: 'off' })).status, 200, 'switching off twice is fine');
  await s.stop(); const s2 = await start({ data: s.data, mock: s.mock }); const a2 = new Client(s2.base); a2.cookie = a.cookie;
  assert.equal((await a2.req('GET', '/public/activity')).json.mode, 'off', 'stays off after a restart'); assert.equal(await open(s.mock), false);
  for (const m of ['local', 'lan']) { r = await a2.req('PUT', '/public/mode', { mode: m }); assert.equal(r.status, 200, r.text); assert.equal(r.json.status.listening, true, m); assert.equal(await open(s.mock), true, m); await a2.req('PUT', '/public/mode', { mode: 'off' }); assert.equal(await open(s.mock), false); }
  r = await a2.req('PUT', '/public/mode', { mode: 'internet', hours: 1 }); assert.equal(r.status, 200); assert.ok(r.json.internetUntil, 'internet from off starts its timer'); assert.equal(await open(s.mock), true);
  r = await a2.req('PUT', '/public/mode', { mode: 'off' }); assert.equal(r.json.mode, 'off'); assert.equal(r.json.internetUntil, null, 'off cancels the internet timer'); assert.equal((await a2.req('GET', '/public/settings')).json.settings.internetKeep, false);
  assert.equal((await a2.req('PUT', '/public/mode', { mode: 'nonsense' })).status, 400);
  // turning on while another program holds the port: refused, and it stays off
  const blocker = net.createServer().listen(s.mock, '127.0.0.1'); await new Promise((r) => blocker.once('listening', r)); cleanups.push(() => new Promise((r) => blocker.close(r)));
  r = await a2.req('PUT', '/public/mode', { mode: 'local' }); assert.equal(r.status, 409); assert.match(r.text, /already in use/);
  assert.equal((await a2.req('GET', '/public/activity')).json.mode, 'off', 'a failed switch-on leaves it off'); assert.equal((await a2.req('GET', '/public/activity')).json.error, null);
});

test('per-mock reach: "me" stays local, "network" answers the network only, "internet" needs a key and the Internet level', async () => {
  const s = await start({ env: fast }); const a = await new Client(s.base).register('reachadmin');
  const mk = async (p, o) => { const id = rid(); assert.equal((await a.req('PUT', '/docs/mock/' + id, mockDoc({ publicPath: p, ...o }))).status, 200); return id; };
  const me = await mk('r/me', { reach: 'me' }), net = await mk('r/net', { reach: 'network' }), inet = await mk('r/inet', { reach: 'internet', requireKey: true }), nokey = await mk('r/nokey', { reach: 'internet', requireKey: false });
  const saved = (await a.req('GET', '/docs/mock')).json; const by = (id) => saved.find((m) => m.id === id);
  assert.deepEqual([me, net, inet, nokey].map((id) => [by(id).reach, by(id).shared]), [['me', false], ['network', true], ['internet', true], ['internet', true]], '"shared" follows "reach" for older clients');
  const bad = rid(); assert.equal((await a.req('PUT', '/docs/mock/' + bad, mockDoc({ publicPath: 'r/bad', reach: 'everyone' }))).status, 200);
  assert.equal((await a.req('GET', '/docs/mock')).json.find((m) => m.id === bad).reach, 'me', 'an unknown value is the safest one');
  const key = (await a.req('POST', `/mocks/${inet}/keys`, { label: 'ops' })).json.key;
  const r = await a.req('PUT', '/public/settings', { shareOnLan: true, trustProxy: ['127.0.0.1'] }); assert.equal(r.status, 200, r.text); const mb = `http://127.0.0.1:${r.json.status.port}`;
  const as = (ip, p, h = {}) => get(mb + p, { 'x-forwarded-for': ip, ...h });
  assert.equal((await as('192.168.1.50', '/r/me/journals')).status, 404, 'Only me: the network cannot see it');
  assert.equal((await as('192.168.1.50', '/r/net/journals')).status, 200, 'My network: the network can');
  assert.equal((await as('192.168.1.50', '/r/inet/journals', { 'x-mock-key': key })).status, 200, 'Internet level is also open to the network (with its key)');
  assert.equal((await get(`${s.base}/mock/${me}/journals`)).status, 200, 'this computer can always use the classic local address');
  assert.equal((await a.req('PUT', '/public/mode', { mode: 'internet', hours: 1 })).status, 200);
  assert.equal((await as('8.8.8.8', '/r/net/journals')).status, 404, 'My network is not an internet level, even with the server on Internet');
  assert.equal((await as('8.8.8.8', '/r/nokey/journals')).status, 404, 'Internet level without a key still refuses');
  assert.equal((await as('8.8.8.8', '/r/inet/journals')).status, 401);
  assert.equal((await as('8.8.8.8', '/r/inet/journals', { 'x-mock-key': key })).status, 200, 'Internet level with its key answers');
  const act = (await a.req('GET', '/public/activity')).json; assert.equal(act.exposed, 1); assert.equal(act.shared, 3);
  await a.req('PUT', '/public/mode', { mode: 'off' });
  await assert.rejects(get(`${mb}/r/net/journals`), undefined, 'Nobody: the shared address is closed');
  assert.equal((await get(`${s.base}/mock/${net}/journals`)).status, 200, 'but the local address on this computer still works');
});

test('legacy mocks keep their sharing: shared becomes "network", shared with a key becomes "internet"', async () => {
  const { reachOf } = await import('../server/mock.js');
  assert.equal(reachOf({}), 'me'); assert.equal(reachOf({ shared: true }), 'network'); assert.equal(reachOf({ shared: true, requireKey: true }), 'internet');
  assert.equal(reachOf({ shared: true, reach: 'me' }), 'me', 'an explicit reach wins'); assert.equal(reachOf({ reach: 'network', requireKey: true }), 'network'); assert.equal(reachOf(null), 'me');
});

test('every start begins at Nobody unless the level is remembered', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-test-')); const app = await freePort(), mock = await freePort();
  let s = await start({ data, app, mock, env: { POSTERN_MOCK_REMEMBER: '' } }); let a = await new Client(s.base).register('forget');
  assert.equal((await a.req('GET', '/public/info')).json.mode, 'off', 'a fresh install shares nothing');
  assert.equal((await a.req('GET', '/public/info')).json.rememberLevel, false);
  assert.equal((await a.req('PUT', '/public/mode', { mode: 'lan' })).status, 200); assert.equal((await a.req('GET', '/public/info')).json.mode, 'lan');
  await s.stop(); s = await start({ data, app, mock, env: { POSTERN_MOCK_REMEMBER: '' } }); a = await new Client(s.base).login('forget');
  assert.equal((await a.req('GET', '/public/info')).json.mode, 'off', 'restart: back to Nobody'); assert.match(s.log(), /starts switched off/);
  assert.equal((await a.req('PUT', '/public/settings', { rememberLevel: true })).status, 200); assert.equal((await a.req('PUT', '/public/mode', { mode: 'lan' })).status, 200);
  assert.equal((await a.req('GET', '/public/info')).json.rememberLevel, true);
  await s.stop(); s = await start({ data, app, mock, env: { POSTERN_MOCK_REMEMBER: '' } }); a = await new Client(s.base).login('forget');
  assert.equal((await a.req('GET', '/public/info')).json.mode, 'lan', 'remembered: the level comes back'); assert.ok(!/starts switched off/.test(s.log()));
  assert.equal((await new Client(s.base).req('PUT', '/public/settings', { rememberLevel: true })).status, 401, 'needs a session');
});
