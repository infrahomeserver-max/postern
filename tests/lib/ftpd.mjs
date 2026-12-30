// A small FTP server for tests, on a temporary folder: what the Transfer screen uses, nothing more. Password: pw.
import net from 'node:net'; import fs from 'node:fs'; import path from 'node:path';
export async function ftpServer(root) {
  const log = []; const socks = new Set();
  const srv = net.createServer((c) => {
    socks.add(c); c.on('close', () => socks.delete(c)).on('error', () => {}); c.setEncoding('utf8'); let cwd = '/', data = null, from = '', rest = 0, buf = '';
    const say = (t) => c.write(t + '\r\n'); const V = (p) => path.posix.resolve(cwd, p || '.'), P = (p) => path.join(root, V(p)); say('220 test');
    const withData = (fn) => { say('150 ok'); const go = (s) => fn(s, () => say('226 done')); data.sock ? go(data.sock) : (data.wait = go); };
    const cmds = {
      USER: () => say('331 password'), PASS: (a) => say(a === 'pw' ? '230 in' : '530 Login incorrect'), FEAT: () => say('211-Features\r\n UTF8\r\n SIZE\r\n REST STREAM\r\n211 End'), PWD: () => say(`257 "${cwd}"`), NOOP: () => say('200 ok'), TYPE: () => say('200 ok'), STRU: () => say('200 ok'), OPTS: () => say('200 ok'), QUIT: () => { say('221 bye'); c.end(); },
      EPSV: () => { const s = net.createServer((d) => { d.on('error', () => {}); data.sock = d; socks.add(d); s.close(); data.wait?.(d); }); data = {}; s.listen(0, '127.0.0.1', () => say(`229 Entering Extended Passive Mode (|||${s.address().port}|)`)); },
      CWD: (a) => { if (!fs.statSync(P(a)).isDirectory()) throw new Error('not a folder'); cwd = V(a); say('250 ok'); }, CDUP: () => { cwd = path.posix.dirname(cwd); say('250 ok'); }, SIZE: (a) => say('213 ' + fs.statSync(P(a)).size), REST: (a) => { rest = Number(a); say('350 ok'); },
      LIST: (a) => { const dir = P(a.replace(/^-\w+\s*/, '')); const ls = fs.readdirSync(dir); withData((s, done) => { s.end(ls.map((f) => { const st = fs.statSync(path.join(dir, f)); return `${st.isDirectory() ? 'd' : '-'}rw-r--r-- 1 u g ${st.size} Jan 01 2026 ${f}\r\n`; }).join(''), done); }); },
      RETR: (a) => { const b = fs.readFileSync(P(a)).subarray(rest); rest = 0; withData((s, done) => s.end(b, done)); },
      STOR: (a) => { const f = P(a); fs.writeFileSync(f, ''); withData((s, done) => { const w = fs.createWriteStream(f); s.pipe(w).on('finish', done); }); },
      APPE: (a) => { const f = P(a); withData((s, done) => { const w = fs.createWriteStream(f, { flags: 'a' }); s.pipe(w).on('finish', done); s.on('close', () => w.end()); }); },
      RNFR: (a) => { fs.statSync(P(a)); from = P(a); say('350 to?'); }, RNTO: (a) => { fs.renameSync(from, P(a)); say('250 ok'); }, DELE: (a) => { fs.unlinkSync(P(a)); say('250 ok'); }, RMD: (a) => { fs.rmdirSync(P(a)); say('250 ok'); }, MKD: (a) => { fs.mkdirSync(P(a)); say('257 made'); },
      SITE: (a) => { const [, m, f] = /^CHMOD (\d+) (.*)$/.exec(a); fs.chmodSync(P(f), parseInt(m, 8)); say('200 ok'); },
    };
    c.on('data', (t) => { buf += t; for (let i; (i = buf.indexOf('\r\n')) >= 0;) { const line = buf.slice(0, i); buf = buf.slice(i + 2); const [, k, a = ''] = /^(\w+) ?(.*)$/.exec(line) || []; log.push(line.replace(/^PASS.*/, 'PASS')); try { cmds[k?.toUpperCase()] ? cmds[k.toUpperCase()](a) : say('502 not here'); } catch { say('550 no'); } } });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { port: srv.address().port, log, drop() { for (const s of socks) s.destroy(); }, close() { for (const s of socks) s.destroy(); srv.close(); } };
}
