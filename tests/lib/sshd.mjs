// A small SFTP server for tests (ssh2's own server on a temporary folder). hooks: failWrites (disk full), noTemp (new files refused), noPosix (no rename over a file), hang (writes never answered).
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { spawn } from 'node:child_process';
const { Server, utils: { generateKeyPairSync, parseKey, sftp: { STATUS_CODE: SC, OPEN_MODE: OM } } } = createRequire(import.meta.url)('ssh2');
/* ssh2 writes about 1 of 250 new ed25519 keys in a form it cannot read itself (a key that starts with a zero byte): take the next one then */
const hostKey = () => { for (;;) { const k = generateKeyPairSync('ed25519').private; if (!(parseKey(k) instanceof Error)) return k; } };
export async function sshServer(root) {
  const hooks = { failWrites: false, noTemp: false, noPosix: false, hang: false, refuse: false, deny: null, delay: 0, writes: [], log: [], exec: false, ran: [], env: {} }; const channels = new Set(); const socks = new Set(); const P = (p) => path.join(root, path.posix.normalize('/' + p));
  const at = (st) => ({ mode: st.mode, uid: 0, gid: 0, size: st.size, atime: Math.floor(st.atimeMs / 1000), mtime: Math.floor(st.mtimeMs / 1000) });
  const srv = new Server({ hostKeys: [hostKey()] }, (c) => {
    if (hooks.refuse) { c.on('error', () => {}); c._sock?.destroy(); return; }
    socks.add(c); c._sock?.setNoDelay?.(true);   // as real SSH servers do
    c.on('error', () => {}).on('close', () => socks.delete(c)).on('authentication', (a) => (a.method === 'password' && a.password === 'pw' ? a.accept() : a.reject(['password']))).on('ready', () => c.on('session', (ok) => ok().on('exec', (yes, no, info) => {   // hooks.exec: commands are allowed; the folder in the last argument is meant inside the test folder
      hooks.ran.push(info.command); if (!hooks.exec) return no?.(); const ch = yes(); const cmd = info.command.replace(/ '(\/[^']*)'$/, (x, p) => ` '${P(p)}'`); const pr = spawn('sh', ['-c', cmd], { env: { ...process.env, ...hooks.env } }); pr.stdout.on('data', (d) => ch.write(d)); pr.on('close', (code) => { ch.exit(code); ch.end(); });
    }).on('sftp', (ok2) => {
      const s = ok2(); channels.add(s); const H = new Map(); let n = 0; const add = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(++n); H.set(n, v); return b; }; const get = (b) => H.get(b.readUInt32BE(0));
      const err = (i, e) => s.status(i, e?.code === 'ENOENT' ? SC.NO_SUCH_FILE : SC.FAILURE); const guard = (i, f) => { try { f(); } catch (e) { err(i, e); } };
      s.on('REALPATH', (i, p) => { const q = path.posix.normalize(p === '.' ? '/' : p); s.name(i, [{ filename: q, longname: q, attrs: {} }]); });
      for (const ev of ['STAT', 'LSTAT']) s.on(ev, (i, p) => guard(i, () => s.attrs(i, at(fs.statSync(P(p))))));
      s.on('FSTAT', (i, b) => s.attrs(i, at(fs.fstatSync(get(b).fd))));
      s.on('OPEN', (i, p, fl) => guard(i, () => { hooks.log.push((fl & OM.WRITE ? 'w ' : 'r ') + p); if (hooks.deny?.test(p)) return s.status(i, SC.PERMISSION_DENIED); if (fl & OM.WRITE && hooks.noTemp && !fs.existsSync(P(p))) return s.status(i, SC.PERMISSION_DENIED); s.handle(i, add({ fd: fs.openSync(P(p), fl & OM.WRITE ? (fl & OM.TRUNC ? 'w' : 'r+') : 'r') })); }));
      s.on('READ', (i, b, o, l) => guard(i, () => { const B = Buffer.alloc(l); const r = fs.readSync(get(b).fd, B, 0, l, o); if (r) s.data(i, B.subarray(0, r)); else s.status(i, SC.EOF); }));
      s.on('WRITE', (i, b, o, d) => { if (hooks.hang) return; hooks.writes.push(o); if (hooks.failWrites && o >= 100000) return s.status(i, SC.FAILURE); guard(i, () => { const fd = get(b).fd; if (!fd) throw new Error('closed'); fs.writeSync(fd, d, 0, d.length, o); s.status(i, SC.OK); }); });
      s.on('CLOSE', (i, b) => { const x = get(b); if (x?.fd) { fs.closeSync(x.fd); x.fd = 0; } s.status(i, SC.OK); });
      s.on('OPENDIR', (i, p) => guard(i, () => s.handle(i, add({ ls: fs.readdirSync(P(p)), p }))));
      s.on('READDIR', (i, b) => { const x = get(b); if (x.done) return s.status(i, SC.EOF); x.done = true; s.name(i, x.ls.map((f) => { const st = fs.statSync(path.join(P(x.p), f)); return { filename: f, longname: `${st.isDirectory() ? 'd' : '-'}rw-r--r-- 1 u g ${st.size} Jan 1 00:00 ${f}`, attrs: at(st) }; })); });
      s.on('MKDIR', (i, p) => guard(i, () => { fs.mkdirSync(P(p)); s.status(i, SC.OK); })).on('REMOVE', (i, p) => guard(i, () => { fs.unlinkSync(P(p)); s.status(i, SC.OK); })).on('RMDIR', (i, p) => guard(i, () => { fs.rmdirSync(P(p)); s.status(i, SC.OK); }));
      s.on('RENAME', (i, a, b) => guard(i, () => { if (fs.existsSync(P(b))) return s.status(i, SC.FAILURE); fs.renameSync(P(a), P(b)); s.status(i, SC.OK); }));
      s.on('EXTENDED', (i, name, data) => { if (name !== 'posix-rename@openssh.com' || hooks.noPosix) return s.status(i, SC.OP_UNSUPPORTED); const l = data.readUInt32BE(0); const a = data.toString('utf8', 4, 4 + l), b = data.toString('utf8', 8 + l); guard(i, () => { fs.renameSync(P(a), P(b)); s.status(i, SC.OK); }); });
      s.on('SETSTAT', (i, p, a) => guard(i, () => { if (a.mode !== undefined) fs.chmodSync(P(p), a.mode & 0o777); s.status(i, SC.OK); })).on('FSETSTAT', (i) => s.status(i, SC.OK));
    })));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { port: srv.address().port, hooks, closeChannels() { for (const s of channels) s.end(); channels.clear(); }, drop() { for (const c of socks) c._sock?.destroy(); }, close() { for (const c of socks) c.end(); srv.close(); } };
}
