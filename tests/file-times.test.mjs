// Accessed and changed times, the server's time zone, the call limit of mocks and the WSDL of a SOAP mock.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { start, client, tmpDir } from './lib/server.mjs'; import { sshServer } from './lib/sshd.mjs'; import { readZone, readChanged } from '../server/sshinfo.js'; import { writer, shown, offsetText } from '../web/src/modules/sftp/columns.js';
const rig = async (fn) => { const dir = tmpDir('times'), root = tmpDir('root'); const ssh = await sshServer(root), s = await start(dir, { DEVHUB_LOCAL_ROOT: root }); try { const c = client(s.base); await c.register('ann'); await fn({ c, ssh, root, connect: async () => { await c('PUT', '/api/sites/s', { name: 't', host: '127.0.0.1', port: ssh.port, username: 'u', password: 'pw' }); return (await c('POST', '/api/sftp/connect', { siteId: 's' })).json; } }); } finally { await s.stop(); ssh.close(); for (const d of [dir, root]) fs.rmSync(d, { recursive: true, force: true }); } };

test('times of files on a server: accessed comes with the list, changed only when asked for, odd names included', () => rig(async ({ c, ssh, root, connect }) => {
  const odd = ["it's \"odd\" $(touch hacked) `x`.txt", 'two  spaces', '-rf', 'ünï.csv']; for (const n of ['a.txt', ...odd]) fs.writeFileSync(path.join(root, n), 'x'); fs.mkdirSync(path.join(root, "d'ir $HOME")); fs.writeFileSync(path.join(root, "d'ir $HOME", 'in.txt'), 'x'); fs.utimesSync(path.join(root, 'a.txt'), 1700000000, 1600000000);
  ssh.hooks.exec = true; const { sid } = await connect(); const plain = (await c('GET', `/api/sftp/${sid}/list?path=/`)).json; const a = plain.items.find((i) => i.name === 'a.txt'); assert.deepEqual([a.mtime, a.atime, a.ctime], [1600000000000, 1700000000000, undefined]); assert.equal(ssh.hooks.ran.length, 0);   // no command without being asked
  const all = (await c('GET', `/api/sftp/${sid}/list?path=/&changed=1`)).json; assert.equal(all.changed, true); for (const i of all.items) assert.ok(Math.abs(i.ctime - Date.now()) < 60000, i.name); assert.equal(all.items.length, 6); assert.ok(!fs.existsSync(path.join(root, 'hacked')));
  const local = (await c('GET', '/api/local/list?path=/')).json.items.find((i) => i.name === 'a.txt'); assert.equal(local.atime, 1700000000000); assert.ok(local.ctime > 1700000000000);
}));
test('a server that allows no commands still lists files, and is asked only once', () => rig(async ({ c, ssh, root, connect }) => {
  fs.writeFileSync(path.join(root, 'a.txt'), 'x'); const { sid } = await connect(); for (let i = 0; i < 3; i++) { const r = await c('GET', `/api/sftp/${sid}/list?path=/&changed=1`); assert.equal(r.status, 200); assert.equal(r.json.changed, false); assert.equal(r.json.items.length, 1); } assert.equal(ssh.hooks.ran.length, 1);
  assert.equal((await c('GET', `/api/sftp/${sid}/zone`)).json.zone, null);
}));
test('the time zone of a server', () => rig(async ({ c, ssh, connect }) => { ssh.hooks.exec = true; ssh.hooks.env = { TZ: 'America/New_York' }; const { sid } = await connect(); const z = (await c('GET', `/api/sftp/${sid}/zone`)).json.zone; assert.equal(z.name, 'America/New_York'); assert.ok([-240, -300].includes(z.offset)); }));
test('time zone answers are only believed when they fit', () => {
  assert.deepEqual(readZone('+0530\n\nAsia/Kolkata\n/usr/share/zoneinfo/Asia/Kolkata'), { offset: 330, name: 'Asia/Kolkata' }); assert.deepEqual(readZone('+0530\n\nEurope/Berlin\n'), { offset: 330, name: '' }); assert.deepEqual(readZone('+0000\n:\n../usr/share/zoneinfo/Etc/UTC'), { offset: 0, name: 'Etc/UTC' });
  for (const x of ['', 'The system cannot find', '+9900\n', "+0100; rm -rf /"]) assert.equal(readZone(x), null, x); assert.equal(offsetText(-210), 'UTC−03:30');
});
test('times are written in the chosen zone, with summer time', () => {
  const ny = writer({ name: 'America/New_York', offset: -300 }); assert.match(ny(Date.UTC(2026, 0, 15, 12)), /07:00/); assert.match(ny(Date.UTC(2026, 6, 15, 12)), /08:00/); assert.match(writer({ name: '', offset: 330 })(Date.UTC(2026, 0, 15, 20)), /16.*01:30/); assert.equal(ny(0), '');
  assert.deepEqual(shown(['size', 'atime', 'ctime', 'btime', 'perm', 'owner'], 's'), ['size', 'atime', 'ctime', 'perm', 'owner']); assert.deepEqual(shown(['atime', 'ctime', 'btime', 'perm'], 'l'), ['atime', 'ctime', 'btime']); assert.deepEqual(shown(['atime', 'ctime', 'perm'], 'f'), ['perm']);
  const m = readChanged('1700000000.5 a b\0' + '1 new\nline\0'); assert.deepEqual([m.get('a b'), m.get('new\nline')], [1700000000500, 1000]); assert.equal(readChanged('5 ./x y\n').get('x y'), 5000);
});
test('calls per second of a mock: 200, or what the settings say', async () => {
  const dir = tmpDir('rate'), s = await start(dir); try { const c = client(s.base); await c.register('ann'); const id = 'rate-limit-mock-000001'; await c('PUT', '/api/docs/mock/' + id, { id, name: 'R', enabled: true, routes: [{ id: 'a', method: 'GET', path: '/', status: 200, enabled: true, headers: [], body: 'ok' }] });
    const burst = async (n) => { await new Promise((r) => setTimeout(r, 1010 - (Date.now() % 1000))); const st = []; for (let i = 0; i < n; i += 50) st.push(...await Promise.all(Array.from({ length: 50 }, () => fetch(`${s.base}/mock/${id}/`).then((r) => r.status)))); return st.filter((x) => x === 429).length; };
    assert.ok(await burst(450) > 0); await c('PUT', '/api/docs/settings/mocks', { id: 'mocks', rate: 0 }); await new Promise((r) => setTimeout(r, 2100)); assert.equal(await burst(450), 0);
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a SOAP mock gives its WSDL at ?wsdl, with its own address in it', async () => {
  const dir = tmpDir('wsdl'), s = await start(dir); try { const c = client(s.base); await c.register('ann'); const id = 'wsdl-mock-00000000001'; const wsdl = '<?xml version="1.0"?><wsdl:definitions xmlns:wsdl="w" xmlns:soap="s"><wsdl:port><soap:address location="https://real.example.com/svc?a=1"/></wsdl:port></wsdl:definitions>'; const doc = { id, name: 'W', enabled: true, wsdl, routes: [{ id: 'g', method: 'GET', path: '/', status: 200, enabled: true, headers: [], body: 'plain' }] }; await c('PUT', '/api/docs/mock/' + id, doc);
    const r = await fetch(`${s.base}/mock/${id}?WSDL`); const t = await r.text(); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /xml/); assert.ok(t.includes(`location="${s.base}/mock/${id}"`) && !t.includes('real.example.com'), t); assert.equal(await (await fetch(`${s.base}/mock/${id}`)).text(), 'plain');
    await c('PUT', '/api/docs/mock/' + id, { ...doc, requireKey: true, key: 'k'.repeat(20) }); assert.equal((await fetch(`${s.base}/mock/${id}?wsdl`)).status, 401); assert.equal((await c('PUT', '/api/docs/mock/' + id, { ...doc, wsdl: 5 })).status, 400);
  } finally { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
