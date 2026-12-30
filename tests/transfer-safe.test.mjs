import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { start, client, tmpDir, sleep } from './lib/server.mjs'; import { sshServer } from './lib/sshd.mjs';

test('file transfer: safe replace, clean failure, quick small files, no hanging', async (t) => {
  const loc = tmpDir('loc'), rem = tmpDir('rem'); const ssh = await sshServer(rem); const S = await start(tmpDir('tx'), { DEVHUB_LOCAL_ROOT: loc, POSTERN_STALL_MS: '2500' }); const A = client(S.base); let sid;
  const connect = async () => { const c = await A('POST', '/api/sftp/connect', { siteId: 's1' }); assert.equal(c.status, 200, c.text); sid = c.json.sid; };
  const run = async (b, ms = 30000) => { const r = await A('POST', `/api/sftp/${sid}/transfer`, b); assert.equal(r.status, 200, r.text); for (const t0 = Date.now(); Date.now() - t0 < ms;) { const j = (await A('GET', '/api/sftp/jobs')).json.find((x) => x.id === r.json.id); if (j.finished) return { ...j, ms: j.finished - j.started }; await sleep(20); } return { state: 'still running' }; };
  const R = (f) => path.join(rem, f), L = (f) => path.join(loc, f); const left = (d) => fs.readdirSync(d).filter((f) => f.startsWith('.postern-'));
  try {
    await A.register('alice'); await A('PUT', '/api/sites/s1', { name: 't', host: '127.0.0.1', port: ssh.port, username: 'u', password: 'pw' }); await connect();
    await t.test('upload, replace and download keep the content and the file rights', async () => {
      const a = crypto.randomBytes(3e6), b = crypto.randomBytes(2e6); fs.writeFileSync(L('a.bin'), a); assert.equal((await run({ dir: 'up', local: '/a.bin', remote: '/a.bin' })).state, 'done'); assert.ok(fs.readFileSync(R('a.bin')).equals(a));
      fs.chmodSync(R('a.bin'), 0o640); fs.writeFileSync(L('a.bin'), b); assert.equal((await run({ dir: 'up', local: '/a.bin', remote: '/a.bin' })).state, 'done'); assert.ok(fs.readFileSync(R('a.bin')).equals(b)); assert.equal(fs.statSync(R('a.bin')).mode & 0o777, 0o640);
      fs.writeFileSync(L('d.bin'), 'old'); assert.equal((await run({ dir: 'down', local: '/d.bin', remote: '/a.bin', verify: true })).state, 'done'); assert.ok(fs.readFileSync(L('d.bin')).equals(b)); assert.deepEqual([...left(rem), ...left(loc)], []);
    });
    await t.test('disk full: the old file stays, no half file is left', async () => {
      fs.writeFileSync(R('keep.bin'), 'ORIGINAL'); fs.writeFileSync(L('keep.bin'), crypto.randomBytes(1e6)); ssh.hooks.failWrites = true;
      const j = await run({ dir: 'up', local: '/keep.bin', remote: '/keep.bin' }); assert.equal(j.state, 'error'); assert.match(j.error, /disk may be full/); assert.equal(fs.readFileSync(R('keep.bin'), 'utf8'), 'ORIGINAL');
      assert.equal((await run({ dir: 'up', local: '/keep.bin', remote: '/new.bin' })).state, 'error'); assert.ok(!fs.existsSync(R('new.bin')));
      fs.writeFileSync(R('t.txt'), 'v1'); const e = await A('PUT', `/api/sftp/${sid}/text?path=/t.txt`, { text: 'z'.repeat(400000) }); assert.equal(e.status, 502, e.text); assert.equal(fs.readFileSync(R('t.txt'), 'utf8'), 'v1'); ssh.hooks.failWrites = false; assert.deepEqual(left(rem), []);
      assert.equal((await A('PUT', `/api/sftp/${sid}/text?path=/t.txt`, { text: 'v2 é' })).status, 200); assert.equal(fs.readFileSync(R('t.txt'), 'utf8'), 'v2 é');
    });
    await t.test('servers that refuse new files, or cannot rename over a file, still work', async () => {
      fs.writeFileSync(L('s.txt'), 'new text'); fs.writeFileSync(R('s.txt'), 'old'); ssh.hooks.noTemp = true; assert.equal((await run({ dir: 'up', local: '/s.txt', remote: '/s.txt' })).state, 'done'); assert.equal(fs.readFileSync(R('s.txt'), 'utf8'), 'new text'); ssh.hooks.noTemp = false;
      ssh.hooks.noPosix = true; fs.writeFileSync(L('s.txt'), 'third'); assert.equal((await run({ dir: 'up', local: '/s.txt', remote: '/s.txt' })).state, 'done'); assert.equal(fs.readFileSync(R('s.txt'), 'utf8'), 'third'); ssh.hooks.noPosix = false; assert.deepEqual(left(rem), []);
    });
    await t.test('browser upload replaces safely and checks the size', async () => {
      fs.writeFileSync(R('u.txt'), 'before'); const r = await A('PUT', `/api/sftp/${sid}/upload?path=/u.txt`, Buffer.from('after upload')); assert.equal(r.status, 200, r.text); assert.equal(fs.readFileSync(R('u.txt'), 'utf8'), 'after upload');
    });
    await t.test('a folder of 300 small files takes seconds, not a minute, and replaces what is there', async () => {
      fs.mkdirSync(L('many/sub'), { recursive: true }); for (let i = 0; i < 300; i++) fs.writeFileSync(L(`many/${i % 2 ? 'sub/' : ''}f ${i} é.txt`), 'n' + i); const j = await run({ dir: 'up', local: '/many', remote: '/many' }); assert.equal(j.state, 'done', j.error); assert.ok(j.ms < 12000, j.ms + ' ms'); t.diagnostic(`300 files in ${j.ms} ms`);
      assert.equal(fs.readdirSync(R('many'), { recursive: true }).filter((f) => f.endsWith('.txt')).length, 300); fs.writeFileSync(L('many/f 0 é.txt'), 'changed'); assert.equal((await run({ dir: 'up', local: '/many', remote: '/many' })).state, 'done'); assert.equal(fs.readFileSync(R('many/f 0 é.txt'), 'utf8'), 'changed'); assert.deepEqual(left(R('many')), []);
      assert.equal((await run({ dir: 'copy', remote: '/many', to: '/copy' })).state, 'done'); assert.equal(fs.readdirSync(R('copy/sub')).length, 150); assert.equal((await run({ dir: 'down', remote: '/many', local: '/back' })).state, 'done'); assert.equal(fs.readdirSync(L('back/sub')).length, 150);
    });
    await t.test('a server that stops answering, or closes the file channel, ends the transfer and the queue', async () => {
      fs.writeFileSync(L('h.bin'), crypto.randomBytes(5e6)); ssh.hooks.hang = true; const first = run({ dir: 'up', local: '/h.bin', remote: '/h1.bin' }, 12000), second = run({ dir: 'up', local: '/h.bin', remote: '/h2.bin' }, 12000);
      const [a, b] = await Promise.all([first, second]); assert.equal(a.state, 'error'); assert.match(a.error, /Nothing moved/); assert.equal(b.state, 'error'); assert.match(b.error, /Reconnect/); ssh.hooks.hang = false;
      assert.equal((await A('GET', `/api/sftp/${sid}/list?path=/`)).status, 404); await connect(); ssh.hooks.hang = true; const p = run({ dir: 'up', local: '/h.bin', remote: '/h3.bin' }, 12000); await sleep(300); ssh.closeChannels(); const c = await p; assert.equal(c.state, 'error'); assert.match(c.error, /lost/); ssh.hooks.hang = false;
      await connect(); assert.equal((await run({ dir: 'up', local: '/s.txt', remote: '/s.txt' })).state, 'done');
    });
  } finally { ssh.close(); await S.stop(); }
});
