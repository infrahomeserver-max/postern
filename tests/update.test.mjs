import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const u = createRequire(import.meta.url)('../electron/update.cjs');

test('version comparison', () => {
  assert.equal(u.cmpVer('v0.0.2', '0.0.1'), 1); assert.equal(u.cmpVer('0.0.1', 'v0.0.1'), 0); assert.equal(u.cmpVer('v0.1.0', 'v0.0.9'), 1);
  assert.equal(u.cmpVer('v1.0.0', 'v0.99.99'), 1); assert.equal(u.cmpVer('0.0.9', '0.0.10'), -1);
});
test('only strict vX.Y.Z tags are accepted', () => {
  for (const t of ['v1.2.3', 'v0.0.1', 'v10.20.30']) assert.ok(u.validTag(t), t);
  for (const t of ['1.2.3', 'v1.2', 'v1.2.3-rc1', 'v1.2.3/../x', 'v1.2.3 ', '', 'latest', undefined]) assert.ok(!u.validTag(t), String(t));
});
test('SHA256SUMS parsing', () => {
  const h = 'a'.repeat(64), m = u.parseSums(`${h}  Postern-1.0.0-linux-amd64.deb\n${h.toUpperCase()} *other.bin\nnot a line\n`);
  assert.equal(m.get('Postern-1.0.0-linux-amd64.deb'), h); assert.equal(m.get('other.bin'), h); assert.equal(m.size, 2);
});
test('package names and architectures', () => { assert.equal(u.debName('v1.2.3', 'amd64'), 'Postern-1.2.3-linux-amd64.deb'); assert.equal(u.archOf('x64'), 'amd64'); assert.equal(u.archOf('arm64'), 'arm64'); assert.equal(u.archOf('ia32'), null); });
test('self-update only for the .deb install on Linux with dpkg and pkexec', () => {
  const all = () => true, none = () => false;
  assert.ok(u.canSelfUpdate({ platform: 'linux', execPath: '/opt/Postern/postern', arch: 'x64', exists: all }));
  assert.ok(!u.canSelfUpdate({ platform: 'linux', execPath: '/home/a/Postern.AppImage', arch: 'x64', exists: all }));
  assert.ok(!u.canSelfUpdate({ platform: 'darwin', execPath: '/opt/Postern/postern', arch: 'arm64', exists: all }));
  assert.ok(!u.canSelfUpdate({ platform: 'linux', execPath: '/opt/Postern/postern', arch: 'x64', exists: none }));
  assert.ok(!u.canSelfUpdate({ platform: 'linux', execPath: '/opt/Postern/postern', arch: 'ia32', exists: all }));
});
test('privileged command is fixed and only takes the verified file path; failures are explained', async () => {
  const f = path.join(os.tmpdir(), 'upd-dry-' + process.pid); await u.installDeb('/tmp/x/Postern-1.0.0-linux-amd64.deb', { dryRun: f });
  assert.equal(fs.readFileSync(f, 'utf8').trim(), '/usr/bin/pkexec /usr/bin/env DEBIAN_FRONTEND=noninteractive /usr/bin/apt-get install -y /tmp/x/Postern-1.0.0-linux-amd64.deb'); fs.rmSync(f);
  assert.match(u.explainInstall({ code: 126 }), /cancelled/); assert.match(u.explainInstall({ code: 127 }), /no password prompt/); assert.equal(u.explainInstall({ code: 0 }), '');
});
test('download, checksum verification and the failure cases', async () => {
  const body = crypto.randomBytes(200000); const good = crypto.createHash('sha256').update(body).digest('hex'); let sums;
  const srv = http.createServer((q, r) => { if (q.url.endsWith('SHA256SUMS')) return r.end(sums); if (q.url.endsWith('.deb')) { r.setHeader('content-length', body.length); return r.end(body); } r.statusCode = 404; r.end(); }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const fetchFn = (url) => fetch(url); const file = 'Postern-1.2.3-linux-amd64.deb'; const prog = [];
  try {
    sums = `${good}  ${file}\n`; const ok = await u.fetchPackage({ fetchFn, base, tag: 'v1.2.3', arch: 'x64', onProgress: (f) => prog.push(f) });
    assert.equal(fs.statSync(ok.deb).size, body.length); assert.equal((fs.statSync(ok.dir).mode & 0o755), 0o755); assert.ok(prog.length && prog.at(-1) === 1); fs.rmSync(ok.dir, { recursive: true });
    sums = `${'0'.repeat(64)}  ${file}\n`; await assert.rejects(u.fetchPackage({ fetchFn, base, tag: 'v1.2.3', arch: 'x64' }), /Checksum mismatch/);
    sums = `${good}  some-other-file.deb\n`; await assert.rejects(u.fetchPackage({ fetchFn, base, tag: 'v1.2.3', arch: 'x64' }), /not listed in SHA256SUMS/);
    await assert.rejects(u.fetchPackage({ fetchFn, base, tag: 'v1.2.3/../../etc', arch: 'x64' }), /Bad version/);
    await assert.rejects(u.fetchPackage({ fetchFn, base, tag: 'v1.2.3', arch: 'ia32' }), /Unsupported CPU/);
  } finally { srv.close(); }
});
test('latest(): validates the tag and only links to github.com', async () => {
  const mk = (j, ok = true, status = 200) => async () => ({ ok, status, json: async () => j });
  assert.deepEqual(await u.latest(mk({ tag_name: 'v2.0.0', html_url: 'https://github.com/x/y/releases/tag/v2.0.0' })), { tag: 'v2.0.0', version: '2.0.0', notesUrl: 'https://github.com/x/y/releases/tag/v2.0.0' });
  assert.match((await u.latest(mk({ tag_name: 'v2.0.0', html_url: 'https://evil.example/' }))).notesUrl, /^https:\/\/github\.com\//);
  await assert.rejects(u.latest(mk({ tag_name: 'nightly' })), /Unexpected release tag/); await assert.rejects(u.latest(mk({}, false, 403)), /403/);
});
