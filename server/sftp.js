import { getNet } from './netconf.js';
import { Router } from 'express';
import SftpClient from 'ssh2-sftp-client';
import { Client as SshClient } from 'ssh2';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { docs } from './db.js';
import { encrypt, decrypt } from './security.js';
import { httpError } from './auth.js';
import { LOCAL_ROOT } from './config.js';
import { createHash } from 'node:crypto';
import { pipelinedDownload, pipelinedUpload } from './transfer.js';
import { safePut, watch } from './safeput.js';
import { transferQueue } from './txjobs.js';
import { take, txSettings } from './txengine.js';
import { changedIn, zoneOf } from './sshinfo.js';
import { nameFilter } from './namefilter.js';
import { readXlsx } from './sheet.js';
import { FtpAdapter, ftpFriendly } from './ftp.js';

const posix = path.posix;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); // ~8x faster than localeCompare on big folders
const SECRET_FIELDS = ['password', 'privateKey', 'passphrase', 'jumpPassword'];
const PROTOCOLS = ['sftp', 'ftp', 'ftps', 'ftps-implicit'];
const DEFAULT_PORT = { sftp: 22, ftp: 21, ftps: 21, 'ftps-implicit': 990 };
const proto = (v) => (PROTOCOLS.includes(v) ? v : 'sftp');
const orDefault = (v, hi) => (Number(v) < 0 ? -1 : num(v, 0, hi, -1));   // -1 = "as in Settings". It used to become 0 (off) when a site was saved again.
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v !== null && v !== undefined ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
// remote helpers that work for both protocols
const remoteRead = (s, p, a, b, sink, abort) => (s.client.isFtp ? s.client.download(p, a, b, sink, abort) : pipelinedDownload(s.client.sftp, p, a, b, sink, abort));

/* ---------------- Saved sites (credentials encrypted at rest) ---------------- */
export const sitesRouter = Router();
const publicSite = (s) => {
  const { secrets, ...rest } = s;
  let has = {};
  try { const o = JSON.parse(decrypt(s._uid, secrets)); has = { hasPassword: !!o.password, hasKey: !!o.privateKey, hasPassphrase: !!o.passphrase, hasJumpPassword: !!o.jumpPassword }; } catch { /* ignore */ }
  delete rest._uid;
  return { ...rest, ...has };
};
function loadSite(uid, id) {
  const s = docs.get(uid, 'site', id);
  if (!s) throw httpError(404, 'Site not found');
  s.sec = s.secrets ? JSON.parse(decrypt(uid, s.secrets)) : {};
  return s;
}
function storeSite(uid, id, input, prev) {
  const prevSec = prev?.sec || {};
  const sec = {};
  for (const f of SECRET_FIELDS) sec[f] = input[f] === undefined ? prevSec[f] : input[f]; // undefined = keep, '' = clear
  const rec = {
    name: String(input.name || input.host || 'Untitled').slice(0, 100), protocol: proto(input.protocol),
    host: String(input.host || '').trim(), port: Number(input.port) || DEFAULT_PORT[proto(input.protocol)],
    username: String(input.username || ''), authType: ['key', 'agent', 'interactive'].includes(input.authType) ? input.authType : 'password',
    folder: String(input.folder || '').trim().slice(0, 60), folderIcon: /^[a-z]{2,12}$/.test(String(input.folderIcon || '')) ? String(input.folderIcon) : '', defaultPath: String(input.defaultPath || ''), compress: !!input.compress, askCode: input.askCode !== false,
    // advanced (all optional; empty = use the network defaults from Settings)
    timeoutSec: num(input.timeoutSec, 0, 300, 0), keepaliveSec: orDefault(input.keepaliveSec, 600), retries: orDefault(input.retries, 5),
    insecureTls: !!input.insecureTls, encoding: input.encoding === 'latin1' ? 'latin1' : 'utf8', anonymous: !!input.anonymous, notes: String(input.notes || '').slice(0, 500),
    jumpHost: String(input.jumpHost || '').trim().slice(0, 255), jumpPort: num(input.jumpPort, 1, 65535, 22), jumpUser: String(input.jumpUser || '').slice(0, 100),
    hostKey: input.hostKey !== undefined ? input.hostKey : prev?.hostKey || '', jumpHostKey: input.jumpHostKey !== undefined ? input.jumpHostKey : prev?.jumpHostKey || '',
    secrets: encrypt(uid, JSON.stringify(sec)),
  };
  if (!rec.host) throw httpError(400, 'Host is required');
  docs.put(uid, 'site', id, rec);
}

/** For backups. Passwords and keys are only included when the file is going to be locked. */
export const exportSites = (uid, withSecrets) => docs.list(uid, 'site').map(({ _updated, secrets, sec, ...s }) => { let x = {}; if (withSecrets && secrets) { try { x = JSON.parse(decrypt(uid, secrets)); } catch { /* unreadable: leave them out */ } } const { hostKey, jumpHostKey, ...rest } = s; return withSecrets ? { ...s, ...x } : rest; });
export function importSite(uid, s) { // a file without passwords keeps the ones that are saved now
  const prev = docs.get(uid, 'site', s.id); if (prev?.secrets) { try { prev.sec = JSON.parse(decrypt(uid, prev.secrets)); } catch { /* unreadable */ } }
  storeSite(uid, s.id, s, prev);
}
sitesRouter.get('/', (req, res) => res.json(docs.list(req.user.id, 'site').map(s => publicSite({ ...s, _uid: req.user.id }))));
sitesRouter.put('/:id', (req, res) => {
  if (!/^[\w.-]{1,64}$/.test(req.params.id)) throw httpError(400, 'Bad id');
  const prev = docs.get(req.user.id, 'site', req.params.id);
  if (prev?.secrets) prev.sec = JSON.parse(decrypt(req.user.id, prev.secrets));
  storeSite(req.user.id, req.params.id, req.body || {}, prev);
  res.json({ ok: true });
});
/* a copy of a saved site, with its saved sign-in: the secrets never leave the server */
sitesRouter.post('/:id/copy', (req, res) => {
  const id = String(req.body?.id || ''); if (!/^[\w.-]{1,64}$/.test(id) || docs.get(req.user.id, 'site', id)) throw httpError(400, 'Bad id');
  const from = docs.get(req.user.id, 'site', req.params.id); if (!from) throw httpError(404, 'This site no longer exists');
  const { _updated, id: _i, hostKey: _h, jumpHostKey: _j, ...site } = from; docs.put(req.user.id, 'site', id, { ...site, id, name: String(req.body?.name || from.name || '').slice(0, 200) });
  res.json({ ok: true, id });
});
sitesRouter.post('/bulk', (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length > 2000) throw httpError(400, 'items must be an array');
  docs.tx(() => items.forEach(it => { if (!it || typeof it !== 'object') throw httpError(400, 'Every site must be an object'); storeSite(req.user.id, String(it.id || crypto.randomUUID()), it, null); }));
  res.json({ ok: true, count: items.length });
});
sitesRouter.delete('/:id', (req, res) => { docs.del(req.user.id, 'site', req.params.id); res.json({ ok: true }); });

/* ---------------- Live SFTP sessions ---------------- */
const sessions = new Map(); // sid -> { uid, client, last, chain, siteName }
const jobs = new Map();     // jobId -> job
const MAX_SESSIONS = 10;
setInterval(() => {
  for (const [sid, s] of sessions) if (Date.now() - s.last > 15 * 60 * 1000 && !s.busy && !s.working) { s.client.end().catch(() => {}); sessions.delete(sid); }
  for (const [id, j] of jobs) if (j.finished && Date.now() - j.finished > (j.state === 'done' ? 10 : 180) * 60 * 1000) { jobs.delete(id); queue.leftovers(j, j.s).catch(() => {}); }   // what failed can still be retried for 3 hours
}, 60 * 1000).unref();

const dropSession = (sid, s) => { if (s.working) { s.down = true; s.client.end().catch(() => {}); return; } sessions.delete(sid); s.client.end().catch(() => {}); };   // a running queue connects again by itself
function sess(req) {
  const s = sessions.get(req.params.sid);
  if (!s || s.uid !== req.user.id) throw httpError(404, 'Session expired — reconnect');
  s.last = Date.now();
  if (s.down) throw httpError(503, 'The connection to the server was lost. Postern is connecting again, try in a moment.');
  return s;
}
const rpath = (p) => posix.normalize('/' + String(p ?? '/')).replace(/\/+$/, '') || '/';

function friendly(e) {
  const m = String(e.message || e);
  if (e.lost) return m;
  if (e.code === 4 || /: Failure\b/.test(m)) return 'The server refused to store the file. Its disk may be full, or a limit was reached. The old file, if there was one, was kept.';
  if (e.level === 'client-authentication' || /All configured authentication methods failed/i.test(m)) return 'Authentication failed — check username and password/key';
  if (e.code === 'ENOTFOUND') return 'Host not found';
  if (e.code === 'ECONNREFUSED') return 'Connection refused — is the server running on that port?';
  if (/Timed out while waiting for handshake|ETIMEDOUT/i.test(m)) return 'Connection timed out';
  if (e.code === 'ECONNRESET' || /ECONNRESET|socket hang up|EPIPE|ECONNABORTED|Connection lost before handshake/i.test(m)) return 'The server closed the connection while connecting (reset). Check the host and port, that SSH is open to this computer (firewall, VPN, too many recent logins), and try again.';
  if (/passphrase/i.test(m)) return 'Private key is encrypted — passphrase missing or wrong';
  if (/Cannot parse privateKey/i.test(m)) return 'Could not parse private key';
  return m;
}

/** Runs one step on a server or in the local folder; a refusal becomes a plain sentence instead of "Internal server error". */
const op = async (step) => {
  try { return await step; } catch (e) {
    if (e.status) throw e; const c = e.code;
    if (c === 'ENOENT' || c === 2) throw httpError(404, 'It no longer exists there'); if (c === 'EACCES' || c === 'EPERM' || c === 3) throw httpError(403, 'Permission denied');
    if (c === 'EEXIST' || c === 'ENOTEMPTY') throw httpError(409, 'Something with that name already exists there'); if (c === 'ENOTDIR' || c === 'EISDIR') throw httpError(400, 'A file is where a folder is needed, or the other way round'); if (c === 'ENOSPC') throw httpError(507, 'The disk is full'); if (c === 'ENAMETOOLONG' || c === 'EINVAL' || c === 'ERR_INVALID_ARG_VALUE') throw httpError(400, 'That name cannot be used');
    if (c === 4) throw httpError(502, 'The server refused this. The name may already be in use, or the folder is not empty.');
    throw httpError(502, ftpFriendly(e) || friendly(e));
  }
};

export const sftpRouter = Router();

sftpRouter.get('/config', (_req, res) => res.json({ localEnabled: !!LOCAL_ROOT }));

const connectLog = new Map(); // uid -> timestamps (limits use of DevHub as a credential-guessing relay)
/** Opens one connection. Used for the first connection and for connecting again after it was lost. */
async function openClient(uid, cfg, site, code = '') {
  const protocol = proto(cfg.protocol), anon = protocol !== 'sftp' && !!cfg.anonymous;
  const nc = getNet(uid);
  const timeoutSec = cfg.timeoutSec > 0 ? cfg.timeoutSec : nc.sftpConnectTimeoutSec;
  const keepSec = cfg.keepaliveSec >= 0 ? cfg.keepaliveSec : nc.sftpKeepaliveSec;
  const retries = cfg.retries >= 0 ? cfg.retries : nc.sftpRetries;
  let seen = '', mismatch = false, jumpSeen = '', jumpMismatch = false, jump = null;
    let client;
  const closeAll = () => { try { jump?.end(); } catch { /* ignore */ } };
  try {
    if (protocol !== 'sftp') {
      client = new FtpAdapter(); client.on('error', () => {});
      const port = Number(cfg.port) || DEFAULT_PORT[protocol];
      const conn = { protocol, host: cfg.host, port, username: anon ? 'anonymous' : cfg.username, password: anon ? 'postern@localhost' : cfg.password, timeoutMs: timeoutSec * 1000, keepaliveMs: keepSec * 1000, insecureTls: !!cfg.insecureTls, encoding: cfg.encoding };
      for (let attempt = 0; ; attempt++) {
        try { await client.connect(conn); break; }
        catch (e) { if (attempt >= retries || e.code === 530) throw e; await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); }
      }
      seen = client.fingerprint || '';
      if (seen && site?.hostKey && site.hostKey !== seen) { mismatch = true; await client.end(); throw new Error('certificate changed'); }
    } else {
      const conn = {
        host: cfg.host, port: Number(cfg.port) || 22, username: cfg.username,
        readyTimeout: timeoutSec * 1000, keepaliveInterval: keepSec * 1000, hostHash: 'sha256',
        hostVerifier: (h) => { seen = h; if (site?.hostKey && site.hostKey !== h) { mismatch = true; return false; } return true; },
      };
      if (cfg.compress) conn.algorithms = { compress: ['zlib@openssh.com', 'none'] }; // opt-in: helps text-heavy transfers on slow links
      if (cfg.authType === 'key') { conn.privateKey = cfg.privateKey; if (cfg.passphrase) conn.passphrase = cfg.passphrase; }
      else if (cfg.authType === 'agent') { // keys held by ssh-agent / Pageant / the Windows OpenSSH agent; nothing secret is stored here
        conn.agent = process.env.SSH_AUTH_SOCK || (process.platform === 'win32' ? '\\\\.\\pipe\\openssh-ssh-agent' : '');
        if (!conn.agent) throw httpError(400, 'No SSH agent found. Start one (ssh-agent) and add your key with ssh-add, then try again.');
      } else if (cfg.authType === 'interactive') { conn.tryKeyboard = true; } // password + one-time code prompts are answered below
      else conn.password = cfg.password;
      if (cfg.jumpHost) { // reach the server through a jump (bastion) host
        jump = new SshClient();
        jump.on('error', () => {});
        await new Promise((ok, no) => {
          jump.on('ready', ok).on('error', no).connect({ host: cfg.jumpHost, port: Number(cfg.jumpPort) || 22, username: cfg.jumpUser || cfg.username, password: cfg.jumpPassword || undefined,
            privateKey: !cfg.jumpPassword && cfg.authType === 'key' ? cfg.privateKey : undefined, passphrase: !cfg.jumpPassword && cfg.authType === 'key' ? cfg.passphrase : undefined,
            agent: !cfg.jumpPassword && cfg.authType === 'agent' ? conn.agent : undefined, readyTimeout: timeoutSec * 1000, keepaliveInterval: keepSec * 1000, hostHash: 'sha256',
            hostVerifier: (h) => { jumpSeen = h; if (site?.jumpHostKey && site.jumpHostKey !== h) { jumpMismatch = true; return false; } return true; } });
        });
        conn.sock = await new Promise((ok, no) => jump.forwardOut('127.0.0.1', 0, cfg.host, conn.port, (e, st) => (e ? no(e) : ok(st))));
      }
      client = new SftpClient();
      client.on('error', () => {});
      if (cfg.authType === 'interactive') client.client.on('keyboard-interactive', (_n, _i, _l, prompts, finish) => {
        finish(prompts.map(p => (/pass(word)?\b/i.test(p.prompt) && !/(code|token|verification|otp)/i.test(p.prompt)) ? String(cfg.password || '') : code));
      });
      for (let attempt = 0; ; attempt++) {
        try { await client.connect(conn); break; }
        catch (e) { if (mismatch || attempt >= retries || /Authentication|auth/i.test(String(e.message))) throw e; await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); }
      }
    }
  }
  catch (e) {
    closeAll();
    if (mismatch || jumpMismatch) throw Object.assign(httpError(409, `${protocol === 'sftp' ? 'Host key' : 'TLS certificate'} for ${jumpMismatch ? cfg.jumpHost : cfg.host} has CHANGED since you first connected. This could be a man-in-the-middle attack. Connection refused.`), { code: jumpMismatch ? 'JUMP_KEY_CHANGED' : 'HOST_KEY_CHANGED' });
    throw httpError(502, (protocol !== 'sftp' && ftpFriendly(e)) || friendly(e));
  }
  if (protocol === 'sftp') { try { client.client.setNoDelay(true); jump?.setNoDelay(true); } catch { /* keep the default */ } }   // without this every small step waits about 40 ms
  return { client, seen, jumpSeen, closeAll };
}

sftpRouter.post('/connect', async (req, res) => {
  const uid = req.user.id;
  const now = Date.now(); const recent = (connectLog.get(uid) || []).filter(t => now - t < 60000);
  if (recent.length >= 20) throw httpError(429, 'Too many connection attempts — wait a minute');
  connectLog.set(uid, [...recent, now]);
  if ([...sessions.values()].filter(s => s.uid === uid).length >= MAX_SESSIONS) throw httpError(429, 'Too many open connections');
  let site = null, cfg;
  if (req.body.siteId) { site = loadSite(uid, String(req.body.siteId)); cfg = { ...site, ...site.sec }; }
  else cfg = req.body.adhoc || {};
  const protocol = proto(cfg.protocol);
  const anon = protocol !== 'sftp' && !!cfg.anonymous;
  if (!cfg.host || (!cfg.username && !anon)) throw httpError(400, anon ? 'Host is required' : 'Host and username are required');

  const code = typeof req.body.code === 'string' ? req.body.code.slice(0, 256) : '';
  const { client, seen, jumpSeen, closeAll } = await openClient(uid, cfg, site, code);
  let newHostKey = false;
  if (site && ((!site.hostKey && seen) || (jumpSeen && !site.jumpHostKey))) { // trust on first use
    storeSite(uid, site.id, { ...site, ...site.sec, hostKey: site.hostKey || seen, jumpHostKey: site.jumpHostKey || jumpSeen }, site); newHostKey = !!seen && !site.hostKey;
  }
  const sid = crypto.randomUUID();
  const s = { uid, sid, client, last: Date.now(), protocol, name: site?.name || `${cfg.username || 'anonymous'}@${cfg.host}` };
  const wire = (c, close) => { const gone = () => { close(); if (s.client !== c) return; s.down = true; if (!s.working) sessions.delete(sid); }; c.on('close', gone); c.on('end', gone); };
  // Connecting again after a loss: the same account and the same server key. A one-time code cannot be used twice, so there the person has to.
  s.reopen = async () => {
    if (cfg.authType === 'interactive' && protocol === 'sftp') throw Object.assign(new Error('The connection was lost. This server asks for a one-time code, so connect to it again yourself.'), { final: true });
    const old = s.client; s.down = true; old.end().catch(() => {});
    let n; try { n = await openClient(uid, cfg, { ...(site || {}), hostKey: seen, jumpHostKey: jumpSeen }); } catch (e) { throw Object.assign(new Error(e.message), { final: e.status === 409 || /Authentication failed|Login failed/.test(e.message) }); }
    if (s.closed) { n.client.end().catch(() => {}); throw Object.assign(new Error('Disconnected'), { final: true }); }
    s.client = n.client; s.down = false; s.gaveUp = false; s.last = Date.now(); sessions.set(sid, s); wire(n.client, n.closeAll);
  };
  sessions.set(sid, s); wire(client, closeAll);
  let cwd = '/';
  try { cwd = await client.cwd(); } catch { try { cwd = await client.realPath('.'); } catch { /* keep / */ } }
  res.json({ sid, name: s.name, protocol, cwd: site?.defaultPath || cwd, home: cwd, fingerprint: seen, newHostKey });
});

sftpRouter.post('/:sid/disconnect', async (req, res) => {
  const s = sessions.get(req.params.sid); if (!s || s.uid !== req.user.id) return res.json({ ok: true });
  s.closed = true; for (const j of jobs.values()) if (j.s === s) j.cancel = true;
  for (let i = 0; s.working && i < 20; i++) await new Promise((ok) => setTimeout(ok, 100));   // the file on the way is stopped and its half copy removed first
  s.ended = true; sessions.delete(req.params.sid); await s.client.end().catch(() => {});
  res.json({ ok: true });
});

sftpRouter.get('/:sid/list', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  const list = await s.client.list(p).catch(e => { throw httpError([2, 450, 501, 550].includes(e.code) ? 404 : e.code === 3 ? 403 : 500, e.code === 3 ? 'Permission denied' : [2, 450, 501, 550].includes(e.code) ? 'No such directory' : e.message); });
  const items = list.map(f => ({
    name: f.name, type: f.type === 'd' ? 'dir' : f.type === 'l' ? 'link' : 'file',
    size: f.size, mtime: f.modifyTime, ...(f.accessTime ? { atime: f.accessTime } : {}), perm: (f.longname || '').slice(0, 10), owner: String(f.owner ?? ''), group: String(f.group ?? ''),
  }));
  await Promise.all(items.filter(i => i.type === 'link').map(async i => {
    try { const st = await s.client.stat(posix.join(p, i.name)); if (st.isDirectory) i.type = 'dir'; i.link = true; } catch { i.broken = true; }
  }));
  items.sort((a, b) => (a.type === 'dir') === (b.type === 'dir') ? collator.compare(a.name, b.name) : a.type === 'dir' ? -1 : 1);
  let changed; if (req.query.changed === '1') { const m = s.noChanged ? null : await changedIn(s.client, p); if (!m) s.noChanged = true; else for (const i of items) if (m.has(i.name)) i.ctime = m.get(i.name); changed = !!m; }   // asked once per connection: a server that refuses is not asked again
  res.json({ path: p, items, ...(changed === undefined ? {} : { changed }) });
});
/* the server's time zone, when it allows a command */
sftpRouter.get('/:sid/zone', async (req, res) => { const s = sess(req); if (s.zone === undefined) s.zone = await zoneOf(s.client); res.json({ zone: s.zone }); });

sftpRouter.post('/:sid/mkdir', async (req, res) => { await op(sess(req).client.mkdir(rpath(req.body.path), true)); res.json({ ok: true }); });
sftpRouter.post('/:sid/rename', async (req, res) => { await op(sess(req).client.rename(rpath(req.body.from), rpath(req.body.to))); res.json({ ok: true }); });
sftpRouter.post('/:sid/chmod', async (req, res) => {
  const mode = String(req.body.mode || '');
  if (!/^[0-7]{3,4}$/.test(mode)) throw httpError(400, 'Mode must be octal, e.g. 644');
  await op(sess(req).client.chmod(rpath(req.body.path), parseInt(mode, 8)));
  res.json({ ok: true });
});
sftpRouter.post('/:sid/delete', async (req, res) => {
  const s = sess(req); const paths = req.body.paths;
  if (!Array.isArray(paths) || !paths.length || paths.length > 500) throw httpError(400, 'paths required');
  for (const raw of paths) {
    const p = rpath(raw); if (p === '/') throw httpError(400, 'Refusing to delete root');
    const t = await s.client.exists(p);
    if (t === 'd') await op(s.client.rmdir(p, true)); else if (t) await op(s.client.delete(p));
  }
  res.json({ ok: true });
});

/** An answer that takes data no faster than the speed limit. */
function limited(uid, res) {
  if (!txSettings(uid).limitKB) return res; let free = Promise.resolve();
  const sink = { write(b) { res.write(b); free = take(uid, b.length, () => { if (res.destroyed) throw new Error('closed'); }).catch(() => {}); return false; }, once(ev, fn) { if (ev === 'drain') free.then(fn); return sink; } }; return sink;
}
/* Browser <-> server streaming (no temp files, constant memory) */
sftpRouter.put('/:sid/upload', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  s.busy = true; const w = watch(s.client);
  try {
    let sent = 0; const body = req[Symbol.asyncIterator] && !s.client.isFtp ? (async function* () { for await (const c of req) { await take(s.uid, c.length, w.tick); yield c; } })() : req;
    await safePut(s.client, p, async (to) => { sent = s.client.isFtp ? await s.client.upload(to, req, (n) => take(s.uid, n)) : await pipelinedUpload(s.client.sftp, to, body); }, { run: w.run,
      check: async (to) => { const st = await s.client.stat(to); if (st.size !== sent) throw httpError(502, `Upload verification failed (sent ${sent} bytes, server has ${st.size})`); } }); // data-quality guard: what the server stored must equal what we streamed
  } catch (e) { if (e.lost) { dropSession(req.params.sid, s); throw httpError(502, e.message); } throw e.status ? e : httpError(502, friendly(e)); }
  finally { w.stop(); s.busy = false; }
  res.json({ ok: true });
});
sftpRouter.get('/:sid/download', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  const st = await s.client.stat(p).catch(() => { throw httpError(404, 'File not found'); });
  if (st.isDirectory) throw httpError(400, 'Cannot download a directory this way');
  let start = 0; const m = /^bytes=(\d+)-/.exec(req.get('range') || '');
  if (m) start = Math.min(Number(m[1]), st.size);
  res.status(start ? 206 : 200);
  res.set({
    'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes',
    'Content-Length': st.size - start,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(posix.basename(p))}`,
    'X-Content-Type-Options': 'nosniff',
  });
  if (start) res.set('Content-Range', `bytes ${start}-${st.size - 1}/${st.size}`);
  if (st.size - start <= 0) return res.end();
  s.busy = true; let aborted = false;
  res.on('close', () => { aborted = true; });
  try { await remoteRead(s, p, start, st.size, limited(s.uid, res), () => aborted); if (!aborted) res.end(); }
  catch { res.destroy(); }
  finally { s.busy = false; }
});
sftpRouter.get('/:sid/text', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  const st = await s.client.stat(p).catch(() => { throw httpError(404, 'File not found'); });
  if (st.size > 2 * 1024 * 1024) throw httpError(413, 'File is larger than 2 MB — download it instead');
  const buf = await s.client.get(p);
  if (buf.subarray(0, 4096).includes(0)) throw httpError(415, 'This looks like a binary file');
  res.json({ text: buf.toString('utf8'), size: st.size });
});
const SHEET_MAX = 12 * 1024 * 1024;
sftpRouter.get('/:sid/sheet', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  const st = await s.client.stat(p).catch(() => { throw httpError(404, 'File not found'); });
  if (st.size > SHEET_MAX) throw httpError(413, 'Workbook is larger than 12 MB — download it instead');
  try { res.json(readXlsx(await s.client.get(p))); } catch (e) { throw httpError(415, e.message); }
});
sftpRouter.put('/:sid/text', async (req, res) => {
  const s = sess(req);
  if (typeof req.body?.text !== 'string') throw httpError(400, 'text required');
  const buf = Buffer.from(req.body.text, 'utf8'); const w = watch(s.client);
  try { await safePut(s.client, rpath(req.query.path), (to) => s.client.put(buf, to), { run: w.run, check: async (to) => { if ((await s.client.stat(to)).size !== buf.length) throw httpError(502, 'The server did not store the whole file. The old version was kept.'); } }); }
  catch (e) { if (e.lost) { dropSession(req.params.sid, s); throw httpError(502, e.message); } throw e.status ? e : httpError(502, friendly(e)); } finally { w.stop(); }
  res.json({ ok: true });
});

/* ---------------- Local pane (optional) + server-side transfers ---------------- */
function localAbs(p) {
  if (!LOCAL_ROOT) throw httpError(403, 'Local pane is disabled on this server');
  const abs = path.resolve(LOCAL_ROOT, '.' + posix.normalize('/' + String(p ?? '/')));
  if (abs !== LOCAL_ROOT && !abs.startsWith(LOCAL_ROOT + path.sep)) throw httpError(403, 'Outside the allowed folder');
  return abs;
}
const LOCAL_REAL = LOCAL_ROOT ? await fsp.realpath(LOCAL_ROOT).catch(() => LOCAL_ROOT) : null;
const inside = (real) => real === LOCAL_REAL || real.startsWith(LOCAL_REAL.endsWith(path.sep) ? LOCAL_REAL : LOCAL_REAL + path.sep);
/** Where a path really leads, following links. The part that does not exist yet is checked through the folder it would be made in. */
async function realTarget(abs) {
  const rest = [];
  for (let cur = abs; ;) {
    try { return path.join(await fsp.realpath(cur), ...rest); }
    catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw httpError(403, 'Permission denied');
      if (await fsp.lstat(cur).catch(() => null)) throw httpError(403, 'This link leads nowhere, so nothing is written through it');
      rest.unshift(path.basename(cur)); const up = path.dirname(cur); if (up === cur) return abs; cur = up;
    }
  }
}
const mustBeInside = async (abs) => { if (!inside(await realTarget(abs))) throw httpError(403, 'Outside the allowed folder'); return abs; };
const localSafe = (p) => mustBeInside(localAbs(p)); // also defeats links that lead out of the folder
export const localRouter = Router();
localRouter.get('/list', async (req, res) => {
  const abs = await localSafe(req.query.path);
  const ents = await fsp.readdir(abs, { withFileTypes: true }).catch(e => { throw httpError(e.code === 'ENOENT' ? 404 : 403, e.code === 'ENOENT' ? 'No such directory' : 'Permission denied'); });
  const items = (await Promise.all(ents.map(async d => {
    try {
      const st = await fsp.stat(path.join(abs, d.name));
      return { name: d.name, type: st.isDirectory() ? 'dir' : 'file', size: st.size, mtime: st.mtimeMs, atime: st.atimeMs, ctime: st.ctimeMs, ...(st.birthtimeMs ? { btime: st.birthtimeMs } : {}) };
    } catch { return null; }
  }))).filter(Boolean);
  items.sort((a, b) => (a.type === 'dir') === (b.type === 'dir') ? collator.compare(a.name, b.name) : a.type === 'dir' ? -1 : 1);
  res.json({ path: posix.normalize('/' + String(req.query.path ?? '/')).replace(/\/+$/, '') || '/', items });
});
localRouter.get('/text', async (req, res) => {
  const abs = await localSafe(req.query.path); const st = await fsp.stat(abs).catch(() => { throw httpError(404, 'File not found'); });
  if (!st.isFile()) throw httpError(400, 'Not a file');
  if (st.size > 2 * 1024 * 1024) throw httpError(413, 'File is larger than 2 MB');
  const buf = await fsp.readFile(abs); if (buf.subarray(0, 4096).includes(0)) throw httpError(415, 'This looks like a binary file');
  res.json({ text: buf.toString('utf8'), size: st.size });
});
localRouter.put('/text', async (req, res) => {
  if (typeof req.body?.text !== 'string') throw httpError(400, 'text required');
  await op(fsp.writeFile(await localSafe(req.query.path), req.body.text, 'utf8')); res.json({ ok: true });
});
localRouter.get('/sheet', async (req, res) => {
  const abs = await localSafe(req.query.path); const st = await fsp.stat(abs).catch(() => { throw httpError(404, 'File not found'); });
  if (!st.isFile() || st.size > SHEET_MAX) throw httpError(413, 'Not a file, or larger than 12 MB');
  try { res.json(readXlsx(await fsp.readFile(abs))); } catch (e) { throw httpError(415, e.message); }
});
localRouter.post('/mkdir', async (req, res) => { await op(fsp.mkdir(await localSafe(req.body.path), { recursive: true })); res.json({ ok: true }); });
localRouter.post('/rename', async (req, res) => { await op(fsp.rename(await localSafe(req.body.from), await localSafe(req.body.to))); res.json({ ok: true }); });
localRouter.post('/delete', async (req, res) => {
  if (!Array.isArray(req.body.paths)) throw httpError(400, 'paths must be a list');
  for (const p of req.body.paths) {
    const abs = await localSafe(p); if (abs === LOCAL_ROOT) throw httpError(400, 'Refusing to delete the root');
    await op(fsp.rm(abs, { recursive: true, force: true }));
  }
  res.json({ ok: true });
});


/* ---------------- Safe inline preview ("View") ---------------- */
const TEXT_EXT = new Set(['txt','log','md','markdown','json','js','mjs','cjs','ts','jsx','tsx','css','scss','html','htm','xml','yml','yaml','csv','tsv','ini','conf','cfg','sh','bash','py','rb','php','java','c','h','cpp','hpp','go','rs','sql','env','toml','properties','gitignore','dockerfile','makefile','lock']);
const MEDIA = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', pdf: 'application/pdf',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac' };
export function viewType(name) {
  const ext = posix.extname(name).slice(1).toLowerCase() || name.toLowerCase();
  if (MEDIA[ext]) return MEDIA[ext];
  if (TEXT_EXT.has(ext)) return 'text/plain; charset=utf-8'; // html/xml/js are shown as source, never executed
  return null;
}
function viewHeaders(res, name, type) {
  res.set({
    'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`, 'Referrer-Policy': 'no-referrer',
    // sandbox => even an SVG or a mislabelled file cannot run script with our origin. (PDFs need the browser's own viewer.)
    'Content-Security-Policy': type === 'application/pdf' ? "default-src 'none'" : "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
  });
}
function parseRange(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(h || ''); if (!m || (!m[1] && !m[2])) return null;
  let a = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); let b = m[1] && m[2] ? Number(m[2]) : size - 1;
  b = Math.min(b, size - 1); return a > b || a >= size ? 'bad' : [a, b];
}
sftpRouter.get('/:sid/view', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path); const name = posix.basename(p);
  const type = viewType(name); if (!type) throw httpError(415, 'No safe preview for this file type — download it instead');
  const st = await s.client.stat(p).catch(() => { throw httpError(404, 'File not found'); });
  if (st.isDirectory) throw httpError(400, 'That is a folder');
  const r = parseRange(req.get('range'), st.size);
  if (r === 'bad') return res.status(416).set('Content-Range', `bytes */${st.size}`).end();
  const [a, b] = r || [0, st.size - 1];
  viewHeaders(res, name, type);
  res.status(r ? 206 : 200).set('Content-Length', Math.max(0, b - a + 1));
  if (r) res.set('Content-Range', `bytes ${a}-${b}/${st.size}`);
  if (st.size === 0) return res.end();
  let aborted = false; res.on('close', () => { aborted = true; }); s.busy = true;
  try { await remoteRead(s, p, a, b + 1, limited(s.uid, res), () => aborted); if (!aborted) res.end(); } catch { res.destroy(); } finally { s.busy = false; }
});
localRouter.get('/view', async (req, res) => {
  const abs = await localSafe(req.query.path); const name = path.basename(abs);
  const type = viewType(name); if (!type) throw httpError(415, 'No safe preview for this file type');
  const st = await fsp.stat(abs).catch(() => { throw httpError(404, 'File not found'); });
  if (!st.isFile()) throw httpError(400, 'Not a file');
  const r = parseRange(req.get('range'), st.size);
  if (r === 'bad') return res.status(416).set('Content-Range', `bytes */${st.size}`).end();
  const [a, b] = r || [0, st.size - 1];
  viewHeaders(res, name, type);
  res.status(r ? 206 : 200).set('Content-Length', Math.max(0, b - a + 1));
  if (r) res.set('Content-Range', `bytes ${a}-${b}/${st.size}`);
  if (st.size === 0) return res.end();
  fs.createReadStream(abs, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
});

/** Everything in a folder. A link that leads out of the allowed folder, or back to a folder it is in, is left out and counted in `skip`. */
async function walkLocal(abs, rel = '', skip = { n: 0, f: 0 }, above = [], filter = null) {
  const real = await fsp.realpath(abs).catch(() => null);
  if (rel && (!real || !inside(real) || above.includes(real))) { skip.n++; return []; }
  const st = await fsp.stat(abs);
  if (rel && filter?.(posix.basename(rel), st.isDirectory())) { skip.f++; return []; }
  if (!st.isDirectory()) return st.isFile() ? [{ rel, size: st.size, mtime: st.mtimeMs }] : (skip.n++, []);
  const out = [{ rel, dir: true }];
  for (const d of await fsp.readdir(abs)) out.push(...await walkLocal(path.join(abs, d), posix.join(rel, d), skip, [...above, real], filter));
  return out;
}
/** A file name from a server is used to make a file here: a name that is really a path ("../x") could land anywhere. */
export const badName = (n, win = process.platform === 'win32') => !n || n === '.' || n === '..' || n.includes('/') || n.includes('\0') || (win && /[\\:]/.test(n));
async function walkRemote(client, p, rel = '', w = null, filter = null, skip = { f: 0 }) {
  const out = [{ rel, dir: true }];
  for (const f of await (w ? w.run(client.list(p)) : client.list(p))) {
    if (f.name === '.' || f.name === '..') continue;
    if ((f.type === 'd' || f.type === '-') && filter?.(f.name, f.type === 'd')) { skip.f++; continue; }
    if (badName(f.name)) throw new Error(`The server sent a file name that is not safe to use here: ${JSON.stringify(String(f.name)).slice(0, 80)}`);
    if (f.type === 'd') out.push(...await walkRemote(client, posix.join(p, f.name), posix.join(rel, f.name), w, filter, skip));
    else if (f.type === '-') out.push({ rel: posix.join(rel, f.name), size: f.size, mtime: f.modifyTime });
  }
  return out;
}


/* Data-quality checks for server-side transfers: always compare sizes; optionally compare SHA-256 end to end. */
async function sha256Local(file) { const h = createHash('sha256'); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest('hex'); }
async function sha256Remote(client, file, size) {
  const h = createHash('sha256'); const sink = { write: (b) => { h.update(b); return true; }, once() { return sink; } };
  await (client.isFtp ? client.download(file, 0, size, sink, () => false) : pipelinedDownload(client.sftp, file, 0, size, sink, () => false)); return h.digest('hex');
}
async function verifyTransfer(client, localFile, remoteFile, verify) {
  const [ls, rs] = [await fsp.stat(localFile), await client.stat(remoteFile)];
  if (ls.size !== rs.size) throw new Error(`Verification failed: local ${ls.size} bytes vs remote ${rs.size} bytes`);
  if (verify && ls.size > 0) { const [a, b] = await Promise.all([sha256Local(localFile), sha256Remote(client, remoteFile, rs.size)]); if (a !== b) throw new Error('Verification failed: SHA-256 mismatch'); }
}

const queue = transferQueue({ jobs, sessions, localSafe, mustBeInside, walkLocal, walkRemote, friendly: (e) => (e.code === 'ENOSPC' ? 'The disk of this computer is full' : e.code === 'EACCES' || e.code === 'EPERM' || e.code === 3 ? 'Permission denied' : e.code === 'ENOENT' || e.code === 2 ? 'The file no longer exists' : ftpFriendly(e) || friendly(e)), verifyTransfer });

const relOk = (r) => typeof r === 'string' && r.length > 0 && r.length < 4000 && r.split('/').every((p) => !badName(p));
sftpRouter.post('/:sid/transfer', (req, res) => {
  const s = sessions.get(req.params.sid); if (!s || s.uid !== req.user.id) throw httpError(404, 'Session expired — reconnect'); s.last = Date.now();   // also while it is connecting again: the job waits its turn
  const { dir, local, remote, verify, files } = req.body || {};
  if (!['up', 'down', 'copy'].includes(dir)) throw httpError(400, 'dir must be up, down or copy');
  let only = null; if (files !== undefined) { if (!Array.isArray(files) || !files.length || files.length > 20000 || !files.every(relOk)) throw httpError(400, 'files must be a list of names inside the folder'); only = files; }
  const job = { id: crypto.randomUUID(), uid: req.user.id, dir, remote: rpath(remote), verify: !!verify, only };
  if (dir === 'copy') {
    job.to = rpath(req.body.to); if (job.to === job.remote || (!only && job.to.startsWith(job.remote.replace(/\/+$/, '') + '/'))) throw httpError(400, 'Cannot copy a folder into itself');
  } else { localAbs(local); job.local = String(local ?? '/'); } // validates + enforces enabled
  job.name = only ? `${only.length} file${only.length === 1 ? '' : 's'}` : posix.basename(dir === 'up' ? job.local : job.remote) || '/';
  res.json({ id: queue.add(job, s) });
});
const myJob = (req) => { const j = jobs.get(req.params.id); if (!j || j.uid !== req.user.id) throw httpError(404, 'This transfer is no longer in the list'); return j; };
sftpRouter.get('/jobs', (req, res) => { res.json([...jobs.values()].filter((j) => j.uid === req.user.id).map(queue.view)); });
sftpRouter.post('/jobs/:id/cancel', async (req, res) => { const j = jobs.get(req.params.id); if (j && j.uid === req.user.id) await queue.cancel(j); res.json({ ok: true }); });
sftpRouter.post('/jobs/:id/retry', (req, res) => { const j = myJob(req); if (j.s.closed) throw httpError(409, 'This connection was closed. Connect again and start the transfer from there.'); queue.retry(j); res.json({ ok: true }); });
sftpRouter.post('/jobs/:id/now', (req, res) => { myJob(req).now = true; res.json({ ok: true }); });
sftpRouter.post('/jobs/remove', async (req, res) => { // out of the list; the half file of a failed one goes too
  if (!Array.isArray(req.body.ids)) throw httpError(400, 'ids must be a list');
  for (const id of req.body.ids.slice(0, 5000)) { const j = jobs.get(String(id)); if (j && j.uid === req.user.id && j.finished) { jobs.delete(j.id); await queue.leftovers(j, j.s); } } res.json({ ok: true });
});
sftpRouter.post('/:sid/pause', (req, res) => { const s = sessions.get(req.params.sid); if (!s || s.uid !== req.user.id) throw httpError(404, 'Session expired — reconnect'); s.paused = req.body.paused === true; res.json({ paused: s.paused }); });

/* ---------------- Compare two folders ---------------- */
const COMPARE_MAX = 20000;
sftpRouter.post('/:sid/compare', async (req, res) => {
  const s = sess(req); const { a, b, deep, content } = req.body; const w = watch(s.client); const f = nameFilter(txSettings(req.user.id)); const skip = { n: 0, f: 0 };
  const side = async (x) => {
    if (x?.kind === 'local') { const base = await localSafe(x.path); return { base, items: await walk(base, '', true) }; }
    if (x?.kind !== 'remote') throw httpError(400, 'Two folders are needed'); const base = rpath(x.path); return { base, items: await walk(base, '', false) };
  };
  let n = 0; const walk = async (dir, rel, local) => { // one level at a time, so "without subfolders" stays quick on a large tree
    let ls; if (local) { ls = []; for (const d of await op(fsp.readdir(dir))) { const p = path.join(dir, d); let st; try { st = await fsp.stat(p); if (!inside(await fsp.realpath(p)) || (await fsp.lstat(p)).isSymbolicLink() && st.isDirectory()) { skip.n++; continue; } } catch { skip.n++; continue; } if (st.isFile() || st.isDirectory()) ls.push({ name: d, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs }); } }
    else ls = (await op(w.run(s.client.list(dir)))).filter((x) => (x.type === 'd' || x.type === '-') && !badName(x.name)).map((x) => ({ name: x.name, dir: x.type === 'd', size: x.size, mtime: x.modifyTime }));
    const out = []; for (const x of ls) { if (f?.(x.name, x.dir)) { skip.f++; continue; } const r = posix.join(rel, x.name); if (x.dir) { if (deep) out.push(...await walk(local ? path.join(dir, x.name) : posix.join(dir, x.name), r, local)); continue; } if (++n > COMPARE_MAX * 2) throw httpError(413, `More than ${COMPARE_MAX.toLocaleString('en-US')} files. Compare a smaller folder, or use the name filter.`); out.push({ rel: r, size: x.size, mtime: x.mtime }); } return out;
  };
  try {
    const A = await side(a), B = await side(b); const mb = new Map(B.items.map((x) => [x.rel, x])); const rows = [];
    const hash = (x, base, rel, size) => (x.kind === 'local' ? sha256Local(path.join(base, ...rel.split('/'))) : sha256Remote(s.client, posix.join(base, rel), size));
    for (const x of A.items) { const y = mb.get(x.rel); mb.delete(x.rel); let state = !y ? 'onlyA' : x.size !== y.size ? 'differ' : 'same'; if (state === 'same' && content === true && x.size > 0) { w.tick(); if (await hash(a, A.base, x.rel, x.size) !== await hash(b, B.base, x.rel, y.size)) state = 'differ'; } rows.push({ rel: x.rel, state, a: { size: x.size, mtime: x.mtime }, b: y ? { size: y.size, mtime: y.mtime } : null }); }
    for (const y of mb.values()) rows.push({ rel: y.rel, state: 'onlyB', a: null, b: { size: y.size, mtime: y.mtime } });
    rows.sort((p, q) => collator.compare(p.rel, q.rel)); res.json({ rows, left: skip.f, links: skip.n });
  } catch (e) { if (e.lost) dropSession(req.params.sid, s); throw e.status ? e : httpError(502, friendly(e)); } finally { w.stop(); }
});
