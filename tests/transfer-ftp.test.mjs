// Transfer over FTP against a real small server, and the edges of the local folder.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { start, client, tmpDir, sleep } from './lib/server.mjs'; import { ftpServer } from './lib/ftpd.mjs'; import { sshServer } from './lib/sshd.mjs';
const runner = (A, sid) => async (b) => { const r = await A('POST', `/api/sftp/${sid}/transfer`, b); assert.equal(r.status, 200, r.text); for (let i = 0; i < 200; i++) { const j = (await A('GET', '/api/sftp/jobs')).json.find((x) => x.id === r.json.id); if (['done', 'error', 'cancelled'].includes(j.state)) return j; await sleep(50); } throw new Error('the job did not end'); };

test('FTP: list, upload, replace, download, folders, rename, rights, edit, view and delete', async () => {
  const loc = tmpDir('floc'), rem = tmpDir('frem'); const F = await ftpServer(rem); const S = await start(tmpDir('ftx'), { DEVHUB_LOCAL_ROOT: loc }); const A = client(S.base); const L = (f) => path.join(loc, f), R = (f) => path.join(rem, f);
  try {
    await A.register('ann'); assert.match((await A('POST', '/api/sftp/connect', { adhoc: { protocol: 'ftp', host: '127.0.0.1', port: F.port, username: 'u', password: 'bad' } })).json.error, /Login failed/);
    const c = await A('POST', '/api/sftp/connect', { adhoc: { protocol: 'ftp', host: '127.0.0.1', port: F.port, username: 'u', password: 'pw' } }); assert.equal(c.status, 200, c.text); const sid = c.json.sid, run = runner(A, sid), at = (p) => `/api/sftp/${sid}/${p}`;
    const a = crypto.randomBytes(700000), b = crypto.randomBytes(300000); fs.writeFileSync(L('a.bin'), a); let j = await run({ dir: 'up', local: '/a.bin', remote: '/a.bin', verify: true }); assert.equal(j.state, 'done', j.error); assert.ok(fs.readFileSync(R('a.bin')).equals(a));
    fs.writeFileSync(L('a.bin'), b); j = await run({ dir: 'up', local: '/a.bin', remote: '/a.bin' }); assert.equal(j.state, 'done', j.error); assert.ok(fs.readFileSync(R('a.bin')).equals(b)); assert.ok(F.log.some((l) => /^STOR .*\.postern-\w+\.part$/.test(l)), 'goes up under a temporary name');
    j = await run({ dir: 'down', local: '/back.bin', remote: '/a.bin', verify: true }); assert.equal(j.state, 'done', j.error); assert.ok(fs.readFileSync(L('back.bin')).equals(b));
    fs.mkdirSync(L('d/e'), { recursive: true }); for (const f of ['d/1.txt', 'd/e/2.txt', 'd/e/ü ß.txt']) fs.writeFileSync(L(f), f); j = await run({ dir: 'up', local: '/d', remote: '/d' }); assert.equal(j.state, 'done', j.error); assert.equal(j.files, 3); assert.equal(fs.readFileSync(R('d/e/ü ß.txt'), 'utf8'), 'd/e/ü ß.txt');
    j = await run({ dir: 'down', local: '/copy', remote: '/d' }); assert.equal(j.state, 'done', j.error); assert.equal(fs.readFileSync(L('copy/e/2.txt'), 'utf8'), 'd/e/2.txt');
    const ls = await A('GET', at('list?path=/')); assert.equal(ls.status, 200, ls.text); assert.deepEqual(ls.json.items.map((x) => x.name + ':' + x.type), ['d:dir', 'a.bin:file']);
    assert.equal((await A('POST', at('rename'), { from: '/a.bin', to: '/b.bin' })).status, 200); assert.ok(fs.existsSync(R('b.bin'))); assert.equal((await A('POST', at('mkdir'), { path: '/new' })).status, 200); assert.ok(fs.statSync(R('new')).isDirectory());
    assert.equal((await A('PUT', at('text?path=/n.txt'), { text: 'héllo' })).status, 200); assert.equal((await A('GET', at('text?path=/n.txt'))).json.text, 'héllo');
    const v = await A('GET', at('view?path=/n.txt'), undefined, { range: 'bytes=0-0' }); assert.equal(v.status, 206); assert.equal(v.text, 'h');
    let e = await A('POST', at('rename'), { from: '/none', to: '/x' }); assert.equal(e.status, 502); assert.match(e.json.error, /Not found, or permission denied/); e = await A('POST', '/api/local/rename', { from: '/none', to: '/x' }); assert.equal(e.status, 404); assert.equal((await A('PUT', '/api/local/text?path=/d', { text: 'x' })).status, 400);
    const gone = await A('GET', at('text?path=/none.txt')); assert.ok(gone.status >= 400 && gone.status !== 500, gone.text); assert.equal((await A('POST', at('delete'), { paths: ['/b.bin', '/d'] })).status, 200); assert.ok(!fs.existsSync(R('b.bin')) && !fs.existsSync(R('d')));
  } finally { F.close(); await S.stop(); }
});

test('the local folder: links that lead out are never followed for reading, writing or sending', { skip: process.platform === 'win32' }, async () => {
  const loc = tmpDir('lloc'), out = tmpDir('lout'), rem = tmpDir('lrem'); const ssh = await sshServer(rem); const S = await start(tmpDir('ltx'), { DEVHUB_LOCAL_ROOT: loc }); const A = client(S.base); const L = (f) => path.join(loc, f);
  try {
    await A.register('ann'); fs.writeFileSync(path.join(out, 'secret.txt'), 'S'); fs.symlinkSync(out, L('door')); fs.symlinkSync(path.join(out, 'later.txt'), L('dangling')); fs.mkdirSync(L('in')); fs.symlinkSync(L('in'), L('ok')); const no = async (m, u, b) => { const r = await A(m, u, b); assert.equal(r.status, 403, `${m} ${u} ${r.text}`); };
    await no('GET', '/api/local/text?path=/door/secret.txt'); await no('PUT', '/api/local/text?path=/door/new.txt', { text: 'x' }); await no('PUT', '/api/local/text?path=/dangling', { text: 'x' }); await no('POST', '/api/local/mkdir', { path: '/door/a/b' }); await no('POST', '/api/local/rename', { from: '/in', to: '/door/in' });
    assert.deepEqual(fs.readdirSync(out), ['secret.txt']); assert.equal((await A('PUT', '/api/local/text?path=/ok/f.txt', { text: 'fine' })).status, 200); assert.equal((await A('POST', '/api/local/mkdir', { path: '/x/y/z' })).status, 200); assert.equal((await A('GET', '/api/local/list?path=/../../etc')).status, 404);
    await A('PUT', '/api/sites/s', { name: 't', host: '127.0.0.1', port: ssh.port, username: 'u', password: 'pw' }); const run = runner(A, (await A('POST', '/api/sftp/connect', { siteId: 's' })).json.sid);
    fs.mkdirSync(L('send')); fs.writeFileSync(L('send/a.txt'), 'a'); fs.symlinkSync(out, L('send/door')); fs.symlinkSync(L('send'), L('send/circle')); fs.symlinkSync(L('in'), L('send/good')); let j = await run({ dir: 'up', local: '/send', remote: '/send' }); assert.equal(j.state, 'done', j.error); assert.match(j.note, /^2 links left out/); assert.deepEqual(fs.readdirSync(path.join(rem, 'send')).sort(), ['a.txt', 'good']); assert.equal(fs.readFileSync(path.join(rem, 'send/good/f.txt'), 'utf8'), 'fine');
    fs.mkdirSync(path.join(rem, 'get')); fs.writeFileSync(path.join(rem, 'get/door'), 'overwrite'); fs.mkdirSync(path.join(rem, 'get2/door'), { recursive: true }); fs.writeFileSync(path.join(rem, 'get2/door/secret.txt'), 'overwritten'); fs.mkdirSync(L('get2')); fs.symlinkSync(out, L('get2/door')); j = await run({ dir: 'down', local: '/get2', remote: '/get2' }); assert.equal(j.state, 'error'); assert.match(j.error, /Outside the allowed folder/); assert.equal(fs.readFileSync(path.join(out, 'secret.txt'), 'utf8'), 'S');
  } finally { ssh.close(); await S.stop(); }
});
