// FTP / FTPS adapter that offers the small part of the ssh2-sftp-client interface the Transfer routes use,
// so listing, upload, download, preview, editing and folder transfers work the same for every protocol.
import { Client } from 'basic-ftp';
import { Writable, PassThrough, Transform } from 'node:stream';
import path from 'node:path';

const posix = path.posix;
const code = (n, msg) => Object.assign(new Error(msg), { code: n });

export class FtpAdapter {
  constructor() { this.isFtp = true; this.handlers = {}; this.queue = Promise.resolve(); this.cfg = null; this.client = null; this.ka = null; this.closedByUs = false; this.fingerprint = ''; }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  emit(ev) { for (const f of this.handlers[ev] || []) try { f(); } catch { /* ignore */ } }

  async connect(cfg) {
    this.cfg = cfg; await this._open();
    if (cfg.keepaliveMs > 0) { this.ka = setInterval(() => { if (!this.busy) this._run(() => this.client.send('NOOP')).catch(() => {}); }, cfg.keepaliveMs); this.ka.unref?.(); }
  }
  async _open() {
    const c = this.cfg; const cl = new Client(c.timeoutMs || 15000); cl.ftp.verbose = false;
    cl.ftp.socket?.on?.('error', () => {});
    const secure = c.protocol === 'ftps-implicit' ? 'implicit' : c.protocol === 'ftps' ? true : false;
    try {
      await cl.access({ host: c.host, port: c.port, user: c.username || 'anonymous', password: c.password ?? (c.username ? '' : 'anonymous@'), secure,
        secureOptions: secure ? { rejectUnauthorized: !c.insecureTls, servername: /^[\d.]+$|:/.test(c.host) ? undefined : c.host } : undefined });
    } catch (e) { cl.close(); throw e; }
    if (c.encoding && c.encoding !== 'utf8') { try { await cl.send('OPTS UTF8 OFF'); } catch { /* ignore */ } }
    try { const cert = cl.ftp.socket?.getPeerCertificate?.(); if (cert?.fingerprint256) this.fingerprint = 'SHA256:' + cert.fingerprint256; } catch { /* ignore */ }
    cl.ftp.socket?.on?.('close', () => { if (this.client === cl && !this.closedByUs) { this.emit('close'); } });
    this.client = cl;
  }
  _run(fn) {
    const job = this.queue.then(async () => { if (!this.client || this.client.closed) await this._open(); return fn(); });
    this.queue = job.catch(() => {}); return job;
  }
  async end() { this.closedByUs = true; clearInterval(this.ka); try { this.client?.close(); } catch { /* ignore */ } this.emit('end'); }

  async cwd() { return this._run(() => this.client.pwd()); }
  async realPath(p) { return p === '.' || !p ? this.cwd() : p; }
  async list(p) {
    const rows = await this._run(() => this.client.list(p));
    return rows.filter(f => f.name !== '.' && f.name !== '..').map(f => ({
      name: f.name, type: f.isDirectory ? 'd' : f.isSymbolicLink ? 'l' : '-', size: f.size, modifyTime: f.modifiedAt ? f.modifiedAt.getTime() : 0,
      longname: f.rawModifiedAt ? '' : '', owner: f.user || '', group: f.group || '', permissions: f.permissions,
    })).map(f => { const pm = f.permissions; f.longname = pm ? (f.type === 'd' ? 'd' : f.type === 'l' ? 'l' : '-') + perm(pm.user) + perm(pm.group) + perm(pm.world) : ''; return f; });
  }
  async stat(p) {
    if (p === '/' || p === '') return { size: 0, isDirectory: true, modifyTime: 0 };
    const dir = posix.dirname(p), base = posix.basename(p);
    const rows = await this._run(() => this.client.list(dir));
    const f = rows.find(x => x.name === base);
    if (!f) throw code(2, 'No such file');
    let size = f.size, isDirectory = f.isDirectory;
    if (f.isSymbolicLink) { try { await this._run(() => this.client.cd(p)); isDirectory = true; await this._run(() => this.client.cd('/')); } catch { isDirectory = false; try { size = await this._run(() => this.client.size(p)); } catch { /* keep */ } } }
    return { size, isDirectory, modifyTime: f.modifiedAt ? f.modifiedAt.getTime() : 0 };
  }
  async exists(p) { try { const s = await this.stat(p); return s.isDirectory ? 'd' : '-'; } catch { return false; } }
  async mkdir(p, recursive = true) { await this._run(async () => { const here = await this.client.pwd(); try { if (recursive) await this.client.ensureDir(p); else await this.client.send('MKD ' + p); } finally { await this.client.cd(here).catch(() => {}); } }); }
  async rename(a, b) { await this._run(() => this.client.rename(a, b)); }
  async delete(p) { await this._run(() => this.client.remove(p)); }
  async rmdir(p) { await this._run(() => this.client.removeDir(p)); }
  async chmod(p, mode) { await this._run(() => this.client.send(`SITE CHMOD ${mode.toString(8)} ${p}`)); }
  async get(p) { const chunks = []; const w = new Writable({ write(c, _e, cb) { chunks.push(c); cb(); } }); await this._run(() => this.client.downloadTo(w, p)); return Buffer.concat(chunks); }
  async put(buf, p) { const s = new PassThrough(); s.end(buf); await this._run(() => this.client.uploadFrom(s, p)); }
  async fastGet(remote, local, o = {}) { await this._run(async () => { this.client.trackProgress((i) => o.step?.(i.bytes)); try { await this.client.downloadTo(local, remote); } finally { this.client.trackProgress(); } }); }
  async fastPut(local, remote, o = {}) { await this._run(async () => { this.client.trackProgress((i) => o.step?.(i.bytes)); try { await this.client.uploadFrom(local, remote); } finally { this.client.trackProgress(); } }); }

  /** One stopped or broken file must not leave the control connection in the middle of an answer: it is closed, and opened again by the next step. */
  async stream(fn) { this.busy = true; try { await this._run(() => fn(this.client)); } catch (e) { const c = this.client; this.client = null; try { c?.close(); } catch { /* closed */ } throw e; } finally { this.busy = false; } }
  /** Streams bytes [start, end) of a remote file into `sink` (an HTTP response or a hash sink). */
  async download(p, start, end, sink, isAborted) {
    let left = end - start; const self = this; let stop = false;
    const w = new Writable({
      write(chunk, _e, cb) {
        if (isAborted() || stop) return cb(new Error('stopped'));
        const piece = chunk.length > left ? chunk.subarray(0, left) : chunk; left -= piece.length;
        const ok = sink.write(piece);
        if (left <= 0) { stop = true; return cb(new Error('done')); }
        if (ok) cb(); else sink.once('drain', () => cb());
      },
    });
    this.busy = true;
    try { await this._run(() => self.client.downloadTo(w, p, start)); }
    catch (e) { if (!(stop && /done/.test(String(e.message)))) { if (!isAborted()) throw e; } else { try { self.client.close(); } catch { /* reconnect on next use */ } } }
    finally { this.busy = false; }
  }
  /** Streams `readable` into a remote file; resolves to the number of bytes sent. */
  async upload(p, readable, gate = null) {
    let n = 0; const count = new Transform({ transform(c, _e, cb) { n += c.length; if (gate) gate(c.length).then(() => cb(null, c), cb); else cb(null, c); } }); readable.on('error', (e) => count.destroy(e)); readable.pipe(count); this.busy = true;
    try { await this._run(() => this.client.uploadFrom(count, p)); } finally { this.busy = false; }
    return n;
  }
}
const perm = (x) => (x & 4 ? 'r' : '-') + (x & 2 ? 'w' : '-') + (x & 1 ? 'x' : '-');
export const ftpFriendly = (e) => {
  const m = String(e.message || e); const c = e.code;
  if (c === 530 || /530/.test(m) && /login|auth/i.test(m)) return 'Login failed — check the username and password';
  if (c === 550) return 'Not found, or permission denied';
  if (c === 421) return 'The server refused the connection (too many users, or it is closing)';
  if (/self.signed|unable to verify|certificate|CERT_/i.test(m)) return 'The server’s TLS certificate is not trusted. If you trust this server, tick “Accept an untrusted certificate” under Advanced.';
  if (/ssl|tls|wrong version|handshake/i.test(m)) return 'TLS setup failed — try another security mode (explicit FTPS on port 21, implicit FTPS on port 990, or plain FTP)';
  return null;
};
