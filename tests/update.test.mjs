import { spawnSync } from 'node:child_process';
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
  assert.match(u.explainInstall({ code: 126 }), /cancelled/); assert.match(u.explainInstall({ code: 127 }), /password was not accepted/); assert.equal(u.explainInstall({ code: 0 }), '');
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
  assert.deepEqual(await u.latest(mk({ tag_name: 'v2.0.0', html_url: 'https://github.com/x/y/releases/tag/v2.0.0' })), { tag: 'v2.0.0', version: '2.0.0', notes: '', notesUrl: 'https://github.com/x/y/releases/tag/v2.0.0' });
  assert.match((await u.latest(mk({ tag_name: 'v2.0.0', html_url: 'https://evil.example/' }))).notesUrl, /^https:\/\/github\.com\//);
  await assert.rejects(u.latest(mk({ tag_name: 'nightly' })), /Unexpected release tag/); await assert.rejects(u.latest(mk({}, false, 403)), /403/);
});

test('install command: the polkit helper is used only when present, with a valid path and checksum', () => {
  const sha = 'a'.repeat(64), deb = '/tmp/postern-update-Ab12/Postern-1.2.3-linux-amd64.deb', yes = () => true, no = () => false;
  assert.deepEqual(u.installCommand(deb, { sha, exists: yes }), ['/usr/bin/pkexec', '/usr/lib/postern/postern-update', deb, sha]);
  assert.equal(u.installCommand(deb, { sha, exists: no })[1], '/usr/bin/env', 'older installs without the helper keep the old command');
  assert.equal(u.installCommand(deb, { exists: yes })[1], '/usr/bin/env', 'no checksum, no helper');
  assert.equal(u.installCommand(deb, { sha: 'zz', exists: yes })[1], '/usr/bin/env');
  for (const bad of ['/home/x/Postern-1.2.3-linux-amd64.deb', '/tmp/postern-update-Ab12/../x/Postern-1.2.3-linux-amd64.deb', '/tmp/postern-update-Ab12/evil.deb', '/tmp/postern-update-A b/Postern-1.2.3-linux-amd64.deb', '/tmp/postern-update-Ab12/Postern-1.2.3-linux-amd64.deb; rm -rf /'])
    assert.equal(u.installCommand(bad, { sha, exists: yes })[1], '/usr/bin/env', bad);
});

const hasDpkg = spawnSync('dpkg-deb', ['--version']).status === 0;
test('root helper re-checks the file before installing it', { skip: !hasDpkg && 'dpkg-deb not available' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-')); const log = path.join(root, 'apt.log');
  const stub = path.join(root, 'apt-get'); fs.writeFileSync(stub, `#!/bin/sh\necho "$@" >> '${log}'\nls -l "$3" >/dev/null || exit 9\n`, { mode: 0o755 });
  const helper = path.join(root, 'postern-update'); fs.writeFileSync(helper, fs.readFileSync(new URL('../packaging/polkit/postern-update', import.meta.url), 'utf8').replace('/usr/bin/apt-get', stub), { mode: 0o755 });
  const mkdeb = (pkg) => { const d = path.join(root, 'pkg-' + pkg); fs.mkdirSync(path.join(d, 'DEBIAN'), { recursive: true }); fs.writeFileSync(path.join(d, 'DEBIAN/control'), `Package: ${pkg}\nVersion: 1.0.0\nArchitecture: all\nMaintainer: t <t@example.com>\nDescription: t\n`); const out = path.join(root, pkg + '.deb'); assert.equal(spawnSync('dpkg-deb', ['--build', d, out]).status, 0); return out; };
  const stage = (src) => { const dir = fs.mkdtempSync('/tmp/postern-update-'); const f = path.join(dir, 'Postern-1.0.0-linux-amd64.deb'); fs.copyFileSync(src, f); return { dir, f }; };
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const run = (args, env = { PKEXEC_UID: String(process.getuid()) }) => spawnSync('sh', [helper, ...args], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const good = stage(mkdeb('postern')), other = stage(mkdeb('somethingelse')); const made = [good.dir, other.dir];
  try {
    assert.equal(run([]).status, 64); assert.equal(run([good.f]).status, 64);
    assert.equal(run([good.f, sha(good.f)], {}).status, 64, 'refuses to run unless started through pkexec');
    assert.equal(run([path.join(root, 'postern.deb'), sha(good.f)]).status, 64, 'only files in a postern-update temp folder');
    assert.equal(run([good.f, 'nothex'.padEnd(64, 'z')]).status, 64);
    assert.equal(run([good.f.replace('amd64', 'amd64; x'), sha(good.f)]).status, 64);
    assert.equal(run([good.f, sha(good.f)], { PKEXEC_UID: String(process.getuid() + 1) }).status, 77, 'the file must belong to the person who asked');
    assert.equal(run([good.f, '0'.repeat(64)]).status, 65, 'checksum must match');
    assert.equal(run([other.f, sha(other.f)]).status, 65, 'only the postern package');
    const link = path.join(good.dir, 'Postern-2.0.0-linux-amd64.deb'); fs.symlinkSync(good.f, link); assert.equal(run([link, sha(good.f)]).status, 66, 'symlinks refused');
    assert.ok(!fs.existsSync(log), 'nothing was installed by any refusal');
    const r = run([good.f, sha(good.f)]); assert.equal(r.status, 0, r.stderr);
    const line = fs.readFileSync(log, 'utf8').trim(); assert.match(line, /^install -y \/var\/tmp\/postern-update\.[A-Za-z0-9]+\/update\.deb$/);
    assert.ok(!fs.existsSync(line.split(' ').pop()), 'the private copy is removed afterwards');
  } finally { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); fs.rmSync(root, { recursive: true, force: true }); }
});

test('release notes for the update dialog: plain, short, never markdown or links', () => {
  const body = '- **Home page.** Postern now opens on a [landing page](https://x.example/a) with `tiles`.\n- Second change\n* Third\n\nFull history: https://example.org\n';
  assert.equal(u.formatNotes(body), '• Home page. Postern now opens on a landing page with tiles.\n• Second change\n• Third');
  const many = Array.from({ length: 9 }, (_v, i) => `- item ${i + 1}`).join('\n'); const out = u.formatNotes(many).split('\n');
  assert.equal(out.length, 7); assert.match(out[6], /…and 3 more/);
  assert.ok(u.formatNotes('- ' + 'word '.repeat(80)).length < 200, 'long lines are cut');
  assert.equal(u.formatNotes('Just a sentence about this release.'), '• Just a sentence about this release.');
  assert.equal(u.formatNotes(''), ''); assert.equal(u.formatNotes(null), ''); assert.equal(u.formatNotes({ x: 1 }), '');
  assert.ok(!/[*`\[\]]/.test(u.formatNotes('- **b** `c` [d](e)')));
});
test('a rejected or unavailable password is explained honestly', () => {
  assert.match(u.explainInstall({ code: 127 }), /password was not accepted, or .* could not show a password window/);
  assert.match(u.explainInstall({ code: 126 }), /cancelled/);
});

test('failure dialog carries the last system line, plain and short', () => {
  assert.equal(u.technicalNote({ code: 127, stderr: 'noise\nError executing command as another user: Not authorized\n' }), 'System message: Error executing command as another user: Not authorized (exit code 127)');
  assert.equal(u.technicalNote({ code: 1, stderr: '' }), 'Exit code 1');
  assert.ok(u.technicalNote({ code: 1, stderr: 'x'.repeat(500) + '\u0007\u001b[31m' }).length < 220);
  assert.ok(!/[\u0000-\u001f]/.test(u.technicalNote({ code: 1, stderr: 'a\u0007b\u001b[0m' })));
});
test('the released .deb is built by build-desktop-deb.sh and must ship the update helper and policy (missing in 0.1.4-0.1.7)', async () => {
  const fs = await import('node:fs'); const sh = fs.readFileSync(new URL('../packaging/build-desktop-deb.sh', import.meta.url), 'utf8');
  assert.match(sh, /install -m 0755 "\$ROOT\/packaging\/polkit\/postern-update" "\$STAGE\/usr\/lib\/postern\/postern-update"/);
  assert.match(sh, /usr\/share\/polkit-1\/actions\/io\.github\.infrahomeservermax\.postern\.update\.policy/);
  assert.match(sh, /update helper missing or not root-owned and executable/);
  assert.match(fs.readFileSync(new URL('../packaging/polkit/io.github.infrahomeservermax.postern.update.policy', import.meta.url), 'utf8'), /exec\.path">\/usr\/lib\/postern\/postern-update</);
});

test('when pkexec is blocked by "no new privileges", PackageKit then a terminal are tried', async () => {
  const calls = []; const deb = '/tmp/postern-update-abc/Postern-1.0.0-linux-amd64.deb';
  const mk = (results) => (cmd, args, _o, cb) => { calls.push(cmd); const r = results[calls.length - 1]; r.code ? cb(Object.assign(new Error('x'), { code: r.code }), '', r.err || '') : cb(null, '', ''); };
  const yes = () => true; const blocked = { code: 127, err: 'pkexec must be setuid root' };
  let r = await u.installDeb(deb, { run: mk([blocked, { code: 0 }]), exists: yes, sha: 'a'.repeat(64) });
  assert.equal(r.code, 0); assert.deepEqual(calls, ['/usr/bin/pkexec', '/usr/bin/systemd-run'], 'the user manager is tried first: it is not under no-new-privileges');
  calls.length = 0; r = await u.installDeb(deb, { run: mk([blocked, { code: 1 }, { code: 0 }]), exists: yes });
  assert.equal(r.code, 0); assert.equal(calls[2], '/usr/bin/pkcon');
  calls.length = 0; r = await u.installDeb(deb, { run: mk([blocked, { code: 1 }, { code: 1 }, { code: 0 }]), exists: yes });
  assert.equal(r.code, 0); assert.equal(calls[3], '/usr/bin/gnome-terminal');
  calls.length = 0; r = await u.installDeb(deb, { run: mk([blocked, { code: 126 }]), exists: yes });
  assert.equal(r.code, 126); assert.equal(calls.length, 2, 'dismissing the dialog opened through the user manager ends it');
  calls.length = 0; r = await u.installDeb(deb, { run: mk([blocked, { code: 1 }, { code: 1 }, { code: 1 }]), exists: yes });
  assert.equal(r.code, 127, 'all routes failed: the original error is reported');
  calls.length = 0; r = await u.installDeb(deb, { run: mk([{ code: 126 }]), exists: yes });
  assert.equal(r.code, 126); assert.equal(calls.length, 1, 'a cancelled password prompt is not retried another way');
});

test('a download can be cancelled, and a stalled one gives up with a clear message (nothing left behind)', async () => {
  const body = crypto.randomBytes(300000); const sum = crypto.createHash('sha256').update(body).digest('hex'); const file = 'Postern-1.2.3-linux-amd64.deb';
  const srv = http.createServer((q, r) => {
    if (q.url.endsWith('SHA256SUMS')) return r.end(`${sum}  ${file}\n`);
    r.setHeader('content-length', body.length * 2); r.write(body); // sends half, then goes silent
  }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-c-'));
  try {
    const ac = new AbortController(); let seen = 0;
    await assert.rejects(u.fetchPackage({ fetchFn: (url, init) => fetch(url, init), base, tag: 'v1.2.3', arch: 'x64', tmpRoot, signal: ac.signal, onProgress: (f, done) => { seen = done; if (done > 1000) ac.abort(); } }), (e) => e.cancelled === true && /cancelled/.test(e.message));
    assert.ok(seen > 0); assert.deepEqual(fs.readdirSync(tmpRoot), [], 'temp folder removed after cancel');
    await assert.rejects(u.fetchPackage({ fetchFn: (url, init) => fetch(url, init), base, tag: 'v1.2.3', arch: 'x64', tmpRoot, stallMs: 600 }), /stalled/);
    assert.deepEqual(fs.readdirSync(tmpRoot), [], 'temp folder removed after a stall');
  } finally { srv.closeAllConnections?.(); srv.close(); fs.rmSync(tmpRoot, { recursive: true, force: true }); }
});

test('a failed-looking install that actually installed the new version is reported as installed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-v-')); const deb = path.join(dir, 'Postern-9.8.7-linux-amd64.deb');
  const status = 'Package: postern\nStatus: install ok installed\nPriority: optional\nVersion: 9.8.7-1\n\nPackage: other\nStatus: install ok installed\nVersion: 1\n';
  assert.equal(u.installedVersion(() => status), '9.8.7'); assert.equal(u.installedVersion(() => status.replace('install ok installed', 'deinstall ok config-files')), ''); assert.equal(u.installedVersion(() => { throw new Error('x'); }), '');
  const blocked = { code: 127, stderr: 'pkexec must be setuid root' }; const run = (cmd, a, o, cb) => cb(Object.assign(new Error('x'), { code: 1 }), '', '');
  let r = await u.installDeb(deb, { run: (c, a, o, cb) => cb(Object.assign(new Error('x'), { code: 127 }), '', 'pkexec must be setuid root'), exists: () => true, readFile: () => status });
  assert.equal(r.code, 0); assert.equal(r.via, 'verified');
  r = await u.installDeb(deb, { run: (c, a, o, cb) => { if (c.includes('terminal')) fs.writeFileSync(u.markerFor(deb), '0\n'); cb(Object.assign(new Error('x'), { code: c.includes('pkexec') ? 127 : 1 }), '', c.includes('pkexec') ? 'pkexec must be setuid root' : ''); }, exists: () => true, readFile: () => '' });
  assert.equal(r.code, 0, 'the terminal reported success through its marker file');
  fs.rmSync(u.markerFor(deb)); r = await u.installDeb(deb, { run: (c, a, o, cb) => cb(Object.assign(new Error('x'), { code: c.includes('pkexec') ? 127 : 1 }), '', c.includes('pkexec') ? 'pkexec must be setuid root' : ''), exists: () => true, readFile: () => '' });
  assert.equal(r.code, 127, 'still a failure when nothing got installed'); fs.rmSync(dir, { recursive: true, force: true }); void blocked; void run;
});
