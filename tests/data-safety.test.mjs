import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { start, client, tmpDir, sleep } from './lib/server.mjs';
import { stripSecrets, stripMap, fillSecrets, cleanUrl, secretName, MARK } from '../server/secrets.js';

const MID = 'mockmockmockmockmock01', KEY = 'keykeykeykeykeykey01';
const seed = async (A) => {
  await A('PUT', '/api/docs/collection/c1', { name: 'Orders', items: [{ id: 'q1', type: 'request', url: 'https://bob:URLPASS1@api.example.test/x?api_key=QUERYKEY2&page=1', headers: [{ key: 'X-Api-Key', value: 'HEADERKEY3', enabled: true }, { key: 'Accept', value: 'application/json' }], params: [{ key: 'token', value: 'PARAMTOK4' }], auth: { type: 'bearer', bearer: { token: 'BEARER5' }, basic: { username: 'bob', password: 'BASIC6' }, apikey: { key: 'X-K', value: 'APIKEY7', in: 'header' }, oauth2: { tokenUrl: 'https://id.example.test/token', clientId: 'cid', clientSecret: 'CLIENT8', accessToken: '{{tok}}' } } }] });
  await A('PUT', '/api/docs/environment/e1', { name: 'Test', values: [{ key: 'base', value: 'https://api.example.test', enabled: true }, { key: 'thing', value: 'MASKED9', secret: true }, { key: 'db_password', value: 'NAMED10' }] });
  await A('PUT', '/api/sites/s1', { name: 'Files', host: 'files.example.test', username: 'demo', password: 'SITEPW11' });
  await A('PUT', `/api/docs/mock/${MID}`, { name: 'M', enabled: true, requireKey: true, keys: [{ label: 'a', key: KEY }], routes: [{ id: 'r', method: 'GET', path: '/a', status: 200, enabled: true, body: '{"a":1}', headers: [] }] });
  await A('PUT', '/api/docs/settings/network', { timeoutMs: 4321, proxyPass: 'PROXY12' });
};
const SECRETS = ['URLPASS1', 'QUERYKEY2', 'HEADERKEY3', 'PARAMTOK4', 'BEARER5', 'BASIC6', 'APIKEY7', 'CLIENT8', 'MASKED9', 'NAMED10', 'SITEPW11', KEY, 'PROXY12', 'GLOBAL13'];
const prefs = { 'dh.globals': '{"api_token":"GLOBAL13","city":"Oslo"}', 'dh.ui': '{"zoom":110}', evil: 'x' };

test('secret names are recognised, ordinary names are not', () => {
  for (const k of ['password', 'db_password', 'token', 'access_token', 'accessToken', 'X-Api-Key', 'api_key', 'client_secret', 'Authorization', 'Cookie', 'passphrase']) assert.ok(secretName(k), k);
  for (const k of ['base', 'page', 'tokenUrl', 'Accept', 'user', 'name', 'keyboard', 'public_key', 'monkey']) assert.ok(!secretName(k), k);
  assert.equal(cleanUrl('https://a.test/x?q=1&lang=en'), 'https://a.test/x?q=1&lang=en'); assert.deepEqual(stripMap({ token: 't', n: '1', ref: 'x' }), { token: MARK, n: '1', ref: 'x' });
});
test('a removed secret is put back from what is saved, or becomes empty', () => {
  const now = { id: 'a', headers: [{ key: 'Authorization', value: 'Bearer abc' }], url: 'https://u:pw@h.test/', auth: { bearer: { token: '{{t}}' } } }; const f = stripSecrets(now);
  assert.ok(!JSON.stringify(f).includes('abc')); assert.equal(f.auth.bearer.token, '{{t}}'); assert.deepEqual(fillSecrets(f, now), now); const e = fillSecrets(f, null); assert.equal(e.headers[0].value, ''); assert.ok(!JSON.stringify(e).includes(MARK));
});

test('backup file: no secrets without a password, all of them locked with one, both restore', async () => {
  const d1 = tmpDir('b1'), d2 = tmpDir('b2'); const S = await start(d1), T = await start(d2); const A = client(S.base), B = client(T.base);
  try {
    await A.register('alice'); await B.register('bobby'); await seed(A);
    const open = await A('POST', '/api/backup/export', { prefs }); for (const s of SECRETS) assert.ok(!open.text.includes(s), 'plain file contains ' + s);
    assert.equal(open.json.collections[0].items[0].auth.oauth2.tokenUrl, 'https://id.example.test/token'); assert.equal(open.json.collections[0].items[0].auth.oauth2.accessToken, '{{tok}}'); assert.equal(open.json.prefs.evil, undefined);
    const same = await A('POST', '/api/backup/import', { file: open.json }); assert.equal(same.status, 200, same.text);          // restoring it here keeps what is saved here
    const c = (await A('GET', '/api/docs/collection')).text; for (const s of ['URLPASS1', 'QUERYKEY2', 'HEADERKEY3', 'BEARER5', 'APIKEY7', 'CLIENT8']) assert.ok(c.includes(s), 'lost ' + s);
    assert.ok((await A('GET', '/api/docs/environment')).text.includes('MASKED9')); assert.equal((await A('GET', '/api/sites')).json[0].hasPassword, true);
    assert.equal((await A('POST', '/api/backup/export', { password: 'short' })).status, 400);
    const lock = await A('POST', '/api/backup/export', { password: 'correct horse', prefs }); assert.equal(lock.json.locked, true); for (const s of [...SECRETS, 'Orders', 'files.example.test']) assert.ok(!lock.text.includes(s), 'locked file shows ' + s);
    const wrong = await B('POST', '/api/backup/import', { file: lock.json, password: 'nope nope' }); assert.equal(wrong.status, 400); assert.match(wrong.json.error, /Wrong password/);
    assert.equal((await B('POST', '/api/backup/import', { file: lock.json })).json.code, 'LOCKED');
    const bent = { ...lock.json, data: lock.json.data.slice(0, 40) + (lock.json.data[40] === 'A' ? 'B' : 'A') + lock.json.data.slice(41) }; assert.equal((await B('POST', '/api/backup/import', { file: bent, password: 'correct horse' })).status, 400);
    assert.equal((await B('POST', '/api/backup/import', { file: { ...lock.json, kdf: { ...lock.json.kdf, N: 2 ** 24 } }, password: 'correct horse' })).status, 400);
    assert.equal((await B('POST', '/api/backup/import', { file: lock.json, password: 'correct horse', preview: true })).json.counts.mocks, 1); assert.equal((await B('GET', '/api/docs/mock')).json.length, 0);
    const r = await B('POST', '/api/backup/import', { file: lock.json, password: 'correct horse' }); assert.equal(r.status, 200, r.text); assert.ok(r.json.prefs['dh.globals'].includes('GLOBAL13'));
    const all = (await B('GET', '/api/docs/collection')).text + (await B('GET', '/api/docs/environment')).text + (await B('GET', '/api/docs/mock')).text; for (const s of ['BEARER5', 'MASKED9', KEY]) assert.ok(all.includes(s));
    assert.equal((await B('GET', '/api/sites')).json[0].hasPassword, true); assert.equal((await B('GET', '/api/docs/mock')).json[0].reach, 'me');
  } finally { await S.stop(); await T.stop(); }
});
test('older backup files still restore, a bad one changes nothing, and a mock address of someone else is not taken', async () => {
  const S = await start(tmpDir('b3')); const A = client(S.base), B = client(S.base);
  try {
    await A.register('alice'); await B.register('bobby'); await seed(A);
    const old = { devhub: 'backup', version: 2, collections: [{ id: 'c9', name: 'Old' }], environments: [], sites: [{ id: 's1', name: 'Files', host: 'new.example.test', username: 'demo' }], mocks: [{ id: MID, name: 'Copy', routes: [] }] };
    assert.equal((await A('POST', '/api/backup/import', { file: old })).status, 200); const site = (await A('GET', '/api/sites')).json[0]; assert.equal(site.host, 'new.example.test'); assert.equal(site.hasPassword, true);
    assert.equal((await B('POST', '/api/backup/import', { file: old })).status, 200); assert.notEqual((await B('GET', '/api/docs/mock')).json[0].id, MID);
    const bad = await B('POST', '/api/backup/import', { file: { ...old, collections: [{ id: 'z1', name: 'x' }, null] } }); assert.equal(bad.status, 400); assert.ok(!(await B('GET', '/api/docs/collection')).text.includes('z1'));
    assert.equal((await client(S.base)('POST', '/api/backup/export', {})).status, 401);
    const big = { devhub: 'backup', version: 2, collections: Array.from({ length: 30 }, (_, i) => ({ id: 'big' + i, pad: 'z'.repeat(1e6) })) }; assert.equal((await B('POST', '/api/backup/import', { file: big })).status, 200);
  } finally { await S.stop(); }
});

const damage = (dir, sql, ...args) => { const d = new DatabaseSync(path.join(dir, 'devhub.db')); d.prepare(sql).run(...args); d.close(); };
test('damaged items are left out and can be brought back; the app starts', async () => {
  const dir = tmpDir('d1'); let S = await start(dir); let A = client(S.base); await A.register('alice'); await seed(A); await A('PUT', '/api/docs/environment/e2', { name: 'Second' }); assert.equal((await A('POST', '/api/backup/now')).status, 200); await S.stop();
  damage(dir, "UPDATE docs SET data='e1:' || hex(zeroblob(60)) WHERE id IN (?, 'e1')", MID);
  S = await start(dir); try {
    assert.equal(S.dead, null, S.log); A = client(S.base); await A.login('alice'); const l = await A('GET', '/api/docs/environment'); assert.equal(l.status, 200); assert.deepEqual(l.json.map((x) => x.id), ['e2']);
    assert.equal((await A('GET', '/api/backup/health')).json.damaged, 2); assert.deepEqual((await A('POST', '/api/backup/repair')).json, { fixed: 2, left: 0 });
    assert.equal((await A('GET', '/api/backup/health')).json.damaged, 0); assert.equal((await fetch(`${S.base}/mock/${MID}/a?mockKey=${KEY}`)).status, 200);
  } finally { await S.stop(); }
});
test('a damaged database goes back to the newest good copy and keeps the damaged file', async () => {
  const dir = tmpDir('d2'); let S = await start(dir); let A = client(S.base); await A.register('alice'); await seed(A); await A('POST', '/api/backup/now'); await S.stop();
  for (const x of ['-wal', '-shm']) fs.rmSync(path.join(dir, 'devhub.db' + x), { force: true }); fs.writeFileSync(path.join(dir, 'devhub.db'), 'garbage'.repeat(3000));
  S = await start(dir); try { assert.equal(S.dead, null, S.log); A = client(S.base); assert.equal((await A.login('alice')).status, 200); assert.equal((await A('GET', '/api/docs/collection')).json.length, 1); assert.equal((await A('GET', '/api/backup/health')).json.notice.kind, 'recovered'); assert.ok(fs.readdirSync(dir).some((f) => /^devhub\.damaged-/.test(f))); } finally { await S.stop(); }
  const d2 = tmpDir('d3'); fs.writeFileSync(path.join(d2, 'devhub.db'), 'garbage'.repeat(3000)); fs.copyFileSync(path.join(dir, 'master.key'), path.join(d2, 'master.key')); const X = await start(d2); assert.notEqual(X.dead, null); assert.match(X.log, /is damaged and there is no automatic backup/);
});
test('a missing or empty key file never leads to a new key while there is data', async () => {
  const dir = tmpDir('k1'); let S = await start(dir); let A = client(S.base); await A.register('alice'); await seed(A); await A('POST', '/api/backup/now'); await S.stop(); const key = fs.readFileSync(path.join(dir, 'master.key'), 'utf8');
  fs.writeFileSync(path.join(dir, 'master.key'), ''); S = await start(dir); try { assert.equal(S.dead, null, S.log); assert.equal(fs.readFileSync(path.join(dir, 'master.key'), 'utf8'), key); A = client(S.base); await A.login('alice'); assert.equal((await A('GET', '/api/docs/collection')).json.length, 1); } finally { await S.stop(); }
  fs.rmSync(path.join(dir, 'master.key')); fs.rmSync(path.join(dir, 'backups', 'master.key')); S = await start(dir); assert.notEqual(S.dead, null); assert.match(S.log, /key file .* is missing or damaged/); assert.ok(!fs.existsSync(path.join(dir, 'master.key')));
});
test('daily copy: made once, kept to the number chosen, only the first account decides, and each account goes back alone', async () => {
  const dir = tmpDir('a1'); let S = await start(dir); let A = client(S.base), B = client(S.base);
  try {   // the data is there before the server that makes the copy starts, however slow this machine is
    await A.register('alice'); await B.register('bobby'); await seed(A); await B('PUT', '/api/docs/environment/b1', { name: 'Bob one' }); await S.stop();
    S = await start(dir, { POSTERN_BACKUP_DELAY_MS: '50' }); A = client(S.base); B = client(S.base); await A.login('alice'); await B.login('bobby'); for (let i = 0; i < 200 && !(await A('GET', '/api/backup')).json.copies.length; i++) await sleep(100);
    const st = (await A('GET', '/api/backup')).json; assert.equal(st.copies.length, 1); assert.equal(st.copies[0].kind, 'auto'); assert.equal(fs.statSync(path.join(dir, 'backups', st.copies[0].name)).mode & 0o077, 0);
    assert.equal((await B('PUT', '/api/backup/settings', { keep: 1 })).status, 403); assert.equal((await B('POST', '/api/backup/now')).status, 403); assert.equal((await B('GET', '/api/backup')).json.folder, undefined);
    await A('DELETE', '/api/docs/collection'); await A('PUT', '/api/docs/environment/later', { name: 'x' }); await B('PUT', '/api/docs/environment/b1', { name: 'Bob two' });
    const r = await A('POST', '/api/backup/restore-copy', { name: st.copies[0].name }); assert.equal(r.status, 200, r.text); assert.equal((await A('GET', '/api/docs/collection')).json.length, 1); assert.ok(!(await A('GET', '/api/docs/environment')).text.includes('later'));
    assert.equal((await B('GET', '/api/docs/environment')).json[0].name, 'Bob two'); assert.ok((await A('GET', '/api/backup')).json.copies.some((c) => c.kind === 'before-restore'));
    for (const n of ['../devhub.db', 'auto-2026-01-01.db', '']) assert.equal((await A('POST', '/api/backup/restore-copy', { name: n })).status, 404);
  } finally { await S.stop(); }
});
test('mocks: 10,000 records in one call, an answer that is too large says so, more than 5,000 items are listed', async () => {
  const S = await start(tmpDir('m1')); const A = client(S.base);
  try {
    await A.register('alice'); const mk = (id, body, total, size) => A('PUT', '/api/docs/mock/' + id, { name: id, enabled: true, routes: [{ id: 'r', method: 'GET', path: '/a', status: 200, enabled: true, body, headers: [], paging: { enabled: true, style: 'offset', total, size } }] });
    await mk('aaaaaaaaaaaaaaaaaaaaaa', '[{{#each records}}{{@n}}{{@comma}}{{/each}}]', 20000, 10000); assert.equal((await A('GET', '/mock/aaaaaaaaaaaaaaaaaaaaaa/a')).json.length, 10000); const over = await A('GET', '/mock/aaaaaaaaaaaaaaaaaaaaaa/a?limit=15000'); assert.equal(over.json.length, 10000); assert.match(over.headers.get('x-mock-note'), /At most 10000/);
    await mk('bbbbbbbbbbbbbbbbbbbbbb', `[{{#each records}}"${'y'.repeat(7000)}"{{@comma}}{{/each}}]`, 1000, 1000); assert.equal((await A('GET', '/mock/bbbbbbbbbbbbbbbbbbbbbb/a')).json.length, 1000);
    await mk('cccccccccccccccccccccc', `[{{#each records}}"${'y'.repeat(7000)}"{{@comma}}{{/each}}]`, 10000, 10000); const big = await A('GET', '/mock/cccccccccccccccccccccc/a'); assert.equal(big.status, 500); assert.match(big.json.error, /larger than 50 MB/);
    const e = await A('PUT', '/api/docs/mock/dddddddddddddddddddddd', { name: 'd', routes: [{ id: 'r', path: '/', scenarios: [{ name: 'Big', body: 'x'.repeat(5_000_001) }] }] }); assert.equal(e.status, 400); assert.match(e.json.error, /larger than 5 MB/);
    for (const p of ['p', 'q']) await A('POST', '/api/docs/environment/bulk', { items: Array.from({ length: 3000 }, (_, i) => ({ id: p + i })) }); assert.equal((await A('GET', '/api/docs/environment')).json.length, 6000);
    assert.equal((await A('POST', '/api/docs/environment/bulk', { items: [null] })).status, 400);
  } finally { await S.stop(); }
});
