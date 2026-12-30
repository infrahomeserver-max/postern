import { getNet } from './netconf.js';
import { Router } from 'express';
import SftpClient from 'ssh2-sftp-client';
import { Client as SshClient } from 'ssh2';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { docs } from './db.js';
import { encrypt, decrypt } from './security.js';
import { httpError } from './auth.js';
import { LOCAL_ROOT } from './config.js';
import { createHash } from 'node:crypto';
import { pipelinedDownload, pipelinedUpload } from './transfer.js';
import { safePut, safeGet, watch } from './safeput.js';
import { readXlsx } from './sheet.js';
import { FtpAdapter, ftpFriendly } from './ftp.js';

const posix = path.posix;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); // ~8x faster than localeCompare on big folders
const SECRET_FIELDS = ['password', 'privateKey', 'passphrase', 'jumpPassword'];
const PROTOCOLS = ['sftp', 'ftp', 'ftps', 'ftps-implicit'];
const DEFAULT_PORT = { sftp: 22, ftp: 21, ftps: 21, 'ftps-implicit': 990 };
const proto = (v) => (PROTOCOLS.includes(v) ? v : 'sftp');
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
    folder: String(input.folder || '').slice(0, 60), defaultPath: String(input.defaultPath || ''), compress: !!input.compress, askCode: input.askCode !== false,
    // advanced (all optional; empty = use the network defaults from Settings)
    timeoutSec: num(input.timeoutSec, 0, 300, 0), keepaliveSec: num(input.keepaliveSec, 0, 600, -1), retries: num(input.retries, 0, 5, -1),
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
  for (const [sid, s] of sessions) if (Date.now() - s.last > 15 * 60 * 1000 && !s.busy) { s.client.end().catch(() => {}); sessions.delete(sid); }
  for (const [id, j] of jobs) if (j.finished && Date.now() - j.finished > 10 * 60 * 1000) jobs.delete(id);
}, 60 * 1000).unref();

const dropSession = (sid, s) => { sessions.delete(sid); s.client.end().catch(() => {}); };
function sess(req) {
  const s = sessions.get(req.params.sid);
  if (!s || s.uid !== req.user.id) throw httpError(404, 'Session expired — reconnect');
  s.last = Date.now();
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

  const nc = getNet(uid);
  const timeoutSec = cfg.timeoutSec > 0 ? cfg.timeoutSec : nc.sftpConnectTimeoutSec;
  const keepSec = cfg.keepaliveSec >= 0 ? cfg.keepaliveSec : nc.sftpKeepaliveSec;
  const retries = cfg.retries >= 0 ? cfg.retries : nc.sftpRetries;
  let seen = '', mismatch = false, jumpSeen = '', jumpMismatch = false, jump = null;
  const code = typeof req.body.code === 'string' ? req.body.code.slice(0, 256) : '';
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
  let newHostKey = false;
  if (site && ((!site.hostKey && seen) || (jumpSeen && !site.jumpHostKey))) { // trust on first use
    storeSite(uid, site.id, { ...site, ...site.sec, hostKey: site.hostKey || seen, jumpHostKey: site.jumpHostKey || jumpSeen }, site); newHostKey = !!seen && !site.hostKey;
  }
  if (protocol === 'sftp') { try { client.client.setNoDelay(true); jump?.setNoDelay(true); } catch { /* keep the default */ } }   // without this every small step waits about 40 ms
  const sid = crypto.randomUUID();
  const s = { uid, client, last: Date.now(), chain: Promise.resolve(), protocol, name: site?.name || `${cfg.username || 'anonymous'}@${cfg.host}` };
  sessions.set(sid, s);
  client.on('close', () => { sessions.delete(sid); closeAll(); });
  client.on('end', () => { sessions.delete(sid); closeAll(); });
  let cwd = '/';
  try { cwd = await client.cwd(); } catch { try { cwd = await client.realPath('.'); } catch { /* keep / */ } }
  res.json({ sid, name: s.name, protocol, cwd: site?.defaultPath || cwd, home: cwd, fingerprint: seen, newHostKey });
});

sftpRouter.post('/:sid/disconnect', async (req, res) => {
  const s = sess(req); sessions.delete(req.params.sid);
  await s.client.end().catch(() => {});
  res.json({ ok: true });
});

sftpRouter.get('/:sid/list', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  const list = await s.client.list(p).catch(e => { throw httpError([2, 450, 501, 550].includes(e.code) ? 404 : e.code === 3 ? 403 : 500, e.code === 3 ? 'Permission denied' : [2, 450, 501, 550].includes(e.code) ? 'No such directory' : e.message); });
  const items = list.map(f => ({
    name: f.name, type: f.type === 'd' ? 'dir' : f.type === 'l' ? 'link' : 'file',
    size: f.size, mtime: f.modifyTime, perm: (f.longname || '').slice(0, 10), owner: String(f.owner ?? ''), group: String(f.group ?? ''),
  }));
  await Promise.all(items.filter(i => i.type === 'link').map(async i => {
    try { const st = await s.client.stat(posix.join(p, i.name)); if (st.isDirectory) i.type = 'dir'; i.link = true; } catch { i.broken = true; }
  }));
  items.sort((a, b) => (a.type === 'dir') === (b.type === 'dir') ? collator.compare(a.name, b.name) : a.type === 'dir' ? -1 : 1);
  res.json({ path: p, items });
});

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

/* Browser <-> server streaming (no temp files, constant memory) */
sftpRouter.put('/:sid/upload', async (req, res) => {
  const s = sess(req); const p = rpath(req.query.path);
  s.busy = true; const w = watch(s.client);
  try {
    let sent = 0; const body = req[Symbol.asyncIterator] && !s.client.isFtp ? (async function* () { for await (const c of req) { w.tick(); yield c; } })() : req;
    await safePut(s.client, p, async (to) => { sent = s.client.isFtp ? await s.client.upload(to, req) : await pipelinedUpload(s.client.sftp, to, body); }, { run: w.run,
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
  try { await remoteRead(s, p, start, st.size, res, () => aborted); if (!aborted) res.end(); }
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
      return { name: d.name, type: st.isDirectory() ? 'dir' : 'file', size: st.size, mtime: st.mtimeMs };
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
  try { await remoteRead(s, p, a, b + 1, res, () => aborted); if (!aborted) res.end(); } catch { res.destroy(); } finally { s.busy = false; }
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
async function walkLocal(abs, rel = '', skip = { n: 0 }, above = []) {
  const real = await fsp.realpath(abs).catch(() => null);
  if (rel && (!real || !inside(real) || above.includes(real))) { skip.n++; return []; }
  const st = await fsp.stat(abs);
  if (!st.isDirectory()) return st.isFile() ? [{ rel, abs, size: st.size }] : (skip.n++, []);
  const out = [{ rel, dir: true }];
  for (const d of await fsp.readdir(abs)) out.push(...await walkLocal(path.join(abs, d), posix.join(rel, d), skip, [...above, real]));
  return out;
}
/** A file name from a server is used to make a file here: a name that is really a path ("../x") could land anywhere. */
export const badName = (n, win = process.platform === 'win32') => !n || n === '.' || n === '..' || n.includes('/') || n.includes('\0') || (win && /[\\:]/.test(n));
async function walkRemote(client, p, rel = '', w = null) {
  const out = [{ rel, dir: true }];
  for (const f of await (w ? w.run(client.list(p)) : client.list(p))) {
    if (f.name === '.' || f.name === '..') continue;
    if (badName(f.name)) throw new Error(`The server sent a file name that is not safe to use here: ${JSON.stringify(String(f.name)).slice(0, 80)}`);
    if (f.type === 'd') out.push(...await walkRemote(client, posix.join(p, f.name), posix.join(rel, f.name), w));
    else if (f.type === '-') out.push({ rel: posix.join(rel, f.name), size: f.size });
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

async function runJob(job, s) {
  const NC = getNet(job.uid);
  job.state = 'running'; job.started = Date.now();
  if (s.lost) { job.state = 'error'; job.error = 'The connection to the server was lost. Reconnect and try again.'; job.finished = Date.now(); return; }
  const w = watch(s.client); const step = (() => { let last = 0; return { reset() { last = 0; }, fn: (t) => { w.tick(); job.done += t - last; last = t; } }; })();
  const opts = { concurrency: NC.sftpConcurrency, chunkSize: NC.sftpChunkKB * 1024, step: step.fn };
  const dirs = new Map(); const there = async (target) => { // what a folder already holds, looked up once per folder and not once per file
    const d = posix.dirname(target); if (!dirs.has(d)) { let names = null; try { names = new Set((await w.run(s.client.list(d))).map((f) => f.name)); } catch (e) { if (e.lost) throw e; } dirs.set(d, names); }
    const names = dirs.get(d); return names ? names.has(posix.basename(target)) : undefined; };
  const putFile = (abs, target, verify) => safePut(s.client, target, (to) => { step.reset(); return s.client.fastPut(abs, to, opts); }, { run: w.run, check: (to) => verifyTransfer(s.client, abs, to, verify) });
  try {
    const { client } = s;
    if (job.dir === 'up') {
      const base = await localSafe(job.local); const skip = { n: 0 }; const entries = await walkLocal(base, '', skip);
      if (skip.n) job.note = `${skip.n} link${skip.n === 1 ? '' : 's'} left out: they lead out of this folder, in a circle or nowhere`;
      job.total = entries.reduce((a, e) => a + (e.size || 0), 0);
      const root = job.remote;
      for (const e of entries) {
        if (job.cancel) throw new Error('cancelled');
        const target = e.rel ? posix.join(root, e.rel) : root;
        if (e.dir) { await w.run(client.mkdir(target, true)); continue; }
        const exists = entries.length > 1 ? await there(target) : undefined;
        await safePut(client, target, (to) => { step.reset(); return client.fastPut(e.abs, to, opts); }, { exists, run: w.run, check: (to) => verifyTransfer(client, e.abs, to, job.verify) });
        job.files++;
      }
    } else if (job.dir === 'copy') {   // server → server inside one connection, via a temporary file
      const st = await w.run(client.stat(job.remote));
      const entries = st.isDirectory ? await walkRemote(client, job.remote, '', w) : [{ rel: '', size: st.size }];
      job.total = entries.reduce((a, e) => a + (e.size || 0) * 2, 0);
      const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'postern-cp-'));
      try {
        for (const e of entries) {
          if (job.cancel) throw new Error('cancelled');
          const from = e.rel ? posix.join(job.remote, e.rel) : job.remote, to = e.rel ? posix.join(job.to, e.rel) : job.to;
          if (e.dir) { await w.run(client.mkdir(to, true)); continue; }
          const f = path.join(tmp, 'f'); step.reset();
          await w.run(client.fastGet(from, f, opts)); await putFile(f, to, job.verify);
          await fsp.rm(f, { force: true }); job.files++;
        }
      } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    } else {
      const entries = await (async () => {
        const st = await w.run(client.stat(job.remote));
        if (st.isDirectory) return walkRemote(client, job.remote, '', w);
        return [{ rel: '', size: st.size }];
      })();
      job.total = entries.reduce((a, e) => a + (e.size || 0), 0);
      const base = await localSafe(job.local);
      for (const e of entries) {
        if (job.cancel) throw new Error('cancelled');
        const target = await mustBeInside(e.rel ? path.join(base, ...e.rel.split('/')) : base);
        if (e.dir) { await fsp.mkdir(target, { recursive: true }); continue; }
        await fsp.mkdir(path.dirname(target), { recursive: true });
        const from = e.rel ? posix.join(job.remote, e.rel) : job.remote;
        await safeGet(target, async (to) => { step.reset(); await w.run(client.fastGet(from, to, opts)); await w.run(verifyTransfer(client, to, from, job.verify)); });
        job.files++;
      }
    }
    job.state = 'done';
  } catch (e) {
    job.state = job.cancel ? 'cancelled' : 'error'; job.error = job.cancel ? '' : friendly(e);
    if (e.lost) { s.lost = true; dropSession(job.sid, s); }   // later jobs in this queue end at once with the same reason instead of waiting
  } finally { w.stop(); job.finished = Date.now(); }
}

sftpRouter.post('/:sid/transfer', (req, res) => {
  const s = sess(req); const { dir, local, remote, verify } = req.body || {};
  if (!['up', 'down', 'copy'].includes(dir)) throw httpError(400, 'dir must be up, down or copy');
  if (dir === 'copy') {
    const from = rpath(req.body.remote), to = rpath(req.body.to);
    if (to === from || to.startsWith(from.replace(/\/+$/, '') + '/')) throw httpError(400, 'Cannot copy a folder into itself');
    const job = { id: crypto.randomUUID(), uid: req.user.id, sid: req.params.sid, dir, remote: from, to, name: posix.basename(from) || '/', total: 0, done: 0, files: 0, state: 'queued', error: '', verify: false };
    jobs.set(job.id, job); s.chain = s.chain.then(() => runJob(job, s)); return res.json({ id: job.id });
  }
  localAbs(local); // validates + enforces enabled
  const job = { id: crypto.randomUUID(), uid: req.user.id, sid: req.params.sid, dir, local, remote: rpath(remote),
    name: posix.basename(dir === 'up' ? String(local) : rpath(remote)) || '/', total: 0, done: 0, files: 0, state: 'queued', error: '', verify: !!verify };
  jobs.set(job.id, job);
  s.chain = s.chain.then(() => runJob(job, s)); // one at a time per connection
  res.json({ id: job.id });
});
sftpRouter.get('/jobs', (req, res) => {
  res.json([...jobs.values()].filter(j => j.uid === req.user.id).map(({ uid, ...j }) => j));
});
sftpRouter.post('/jobs/:id/cancel', (req, res) => {
  const j = jobs.get(req.params.id);
  if (j && j.uid === req.user.id) { j.cancel = true; if (j.state === 'queued') { j.state = 'cancelled'; } }
  res.json({ ok: true });
});
