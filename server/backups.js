// Backups. Two kinds:
//  1. automatic copies: one copy of the (encrypted) database a day in <data>/backups, the last few are kept. Each account can bring back its own items.
//  2. a backup file you download: without a password it holds no secrets; with one, everything is in it and the whole file is encrypted.
import express, { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './config.js';
import { db, docs, dbNotice, BACKUP_DIR, listCopies } from './db.js';
import { decrypt } from './security.js';
import { httpError } from './auth.js';
import { checkMockDoc, refreshIndex, pathOwner } from './mock.js';
import { exportSites, importSite } from './sftp.js';
import { dropNetCache } from './netconf.js';
import { stripSecrets, stripMap, fillSecrets, MARK } from './secrets.js';

const scrypt = promisify(crypto.scrypt), gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const adminId = () => { const r = db.prepare('SELECT MIN(id) AS id FROM users').get(); return r?.id == null ? null : Number(r.id); };

/* ---------------- automatic copies ---------------- */
const CONF = path.join(DATA_DIR, 'backup.json');
const DEFAULTS = { auto: true, keep: 7 };
const clampKeep = (n) => { n = Math.trunc(Number(n)); return Number.isFinite(n) ? Math.min(60, Math.max(1, n)) : DEFAULTS.keep; };
const readConf = () => { try { const c = JSON.parse(fs.readFileSync(CONF, 'utf8')); return { auto: c.auto !== false, keep: clampKeep(c.keep) }; } catch { return { ...DEFAULTS }; } };
const writeConf = (c) => { const t = CONF + '.tmp'; fs.writeFileSync(t, JSON.stringify(c), { mode: 0o600 }); fs.renameSync(t, CONF); };
let lastError = '';
const p2 = (n) => String(n).padStart(2, '0');
const day = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const stamp = (d = new Date()) => `${day(d)}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;

/** One consistent copy of the database. Written under a temporary name first, so a half-written copy is never offered. */
export function makeCopy(kind = 'auto') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const name = kind === 'auto' ? `auto-${day()}.db` : `${kind}-${stamp()}.db`;
  const dest = path.join(BACKUP_DIR, name), tmp = path.join(BACKUP_DIR, `.tmp-${crypto.randomBytes(4).toString('hex')}`);
  try {
    db.prepare('VACUUM INTO ?').run(tmp); fs.chmodSync(tmp, 0o600);
    const c = new DatabaseSync(tmp, { readOnly: true }); try { c.prepare('SELECT COUNT(*) AS n FROM docs').get(); } finally { c.close(); }
    fs.renameSync(tmp, dest);
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  const key = path.join(DATA_DIR, 'master.key');           // the copies cannot be read without the key, so it is kept with them (same folder rights)
  if (!process.env.DEVHUB_MASTER_KEY && fs.existsSync(key)) { fs.copyFileSync(key, path.join(BACKUP_DIR, 'master.key')); fs.chmodSync(path.join(BACKUP_DIR, 'master.key'), 0o600); }
  prune(); return name;
}
function prune() {
  const { keep } = readConf(); const all = listCopies();
  for (const c of [...all.filter((x) => x.kind === 'auto').slice(keep), ...all.filter((x) => x.kind !== 'auto').slice(5)]) fs.rmSync(path.join(BACKUP_DIR, c.name), { force: true });
}
export function autoCopy() {
  if (!readConf().auto || adminId() === null) return false;
  if (listCopies().some((c) => c.name === `auto-${day()}.db`)) return false;
  try { makeCopy('auto'); lastError = ''; return true; } catch (e) { lastError = String(e.message || e).slice(0, 200); console.error('Automatic backup failed:', lastError); return false; }
}
export function scheduleCopies() {
  setTimeout(autoCopy, Number(process.env.POSTERN_BACKUP_DELAY_MS) || 20_000).unref();
  setInterval(autoCopy, 30 * 60_000).unref();
}

const KINDS = ['collection', 'environment', 'site', 'mock', 'settings'];
const openCopy = (name) => {
  if (!listCopies().some((c) => c.name === name)) throw httpError(404, 'That copy no longer exists');
  return new DatabaseSync(path.join(BACKUP_DIR, name), { readOnly: true });
};
const sameUser = (c, uid) => { const a = c.prepare('SELECT username FROM users WHERE id=?').get(uid), b = db.prepare('SELECT username FROM users WHERE id=?').get(uid); return !!a && a.username === b?.username; };
const readable = (uid, data) => { try { const t = data.startsWith('e1:') ? decrypt(uid, data.slice(3)) : data; return JSON.parse(t); } catch { return null; } };
const countsIn = (name, uid) => { let c; try { c = openCopy(name); if (!sameUser(c, uid)) return null; return Object.fromEntries(c.prepare('SELECT kind, COUNT(*) AS n FROM docs WHERE user_id=? GROUP BY kind').all(uid).map((r) => [r.kind, Number(r.n)])); } catch { return null; } finally { c?.close(); } };

function putBack(uid, kind, id, obj) {
  if (kind === 'mock' && obj.publicPath) { const o = pathOwner(obj.publicPath); if (o && (o.uid !== uid || o.id !== id)) obj = { ...obj, publicPath: '' }; }
  docs.put(uid, kind, id, obj);
}
/** Everything this account had in the copy comes back, and replaces what it has now (history is left alone). A copy of today's state is made first. */
function restoreCopy(uid, name) {
  const c = openCopy(name); let back = 0, skipped = 0;
  try {
    if (!sameUser(c, uid)) throw httpError(404, 'Your account is not in that copy');
    const rows = c.prepare('SELECT kind, id, data FROM docs WHERE user_id=? ORDER BY updated ASC').all(uid).filter((r) => KINDS.includes(r.kind));
    const good = []; for (const r of rows) { const o = readable(uid, r.data); if (o) good.push([r.kind, r.id, o]); else skipped++; }
    if (rows.length && !good.length) throw httpError(422, 'That copy cannot be read with the key on this computer');
    makeCopy('before-restore');
    docs.tx(() => { for (const k of KINDS) docs.clear(uid, k); for (const [k, id, o] of good) { putBack(uid, k, id, o); back++; } });
  } finally { c.close(); }
  refreshIndex(uid); dropNetCache(uid); return { restored: back, skipped };
}
/** Brings only the damaged items back, each from the newest copy that still has a readable one. */
function repair(uid) {
  let left = docs.damaged(uid); let fixed = 0;
  for (const { name } of listCopies()) {
    if (!left.length) break; let c;
    try { c = openCopy(name); if (!sameUser(c, uid)) continue; const get = c.prepare('SELECT data FROM docs WHERE user_id=? AND kind=? AND id=?');
      left = left.filter((d) => { const r = get.get(uid, d.kind, d.id); const o = r && readable(uid, r.data); if (!o) return true; putBack(uid, d.kind, d.id, o); fixed++; return false; });
    } catch { /* try the next copy */ } finally { c?.close(); }
  }
  refreshIndex(uid); dropNetCache(uid); return { fixed, left: left.length };
}

/* ---------------- the file you download ---------------- */
export const PARTS = ['collections', 'environments', 'sites', 'mocks', 'settings'];
const strip = ({ _updated, ...x }) => x;
const NET_SECRETS = ['proxyPass', 'clientKeyPem', 'clientKeyPass'];
const PREFS = ['dh.ui', 'dh.appearance', 'dh.theme', 'dh.mockRegion', 'dh.mockTree', 'dh.siteTree', 'dh.globals', 'dh.txView', 'dh.txHidden'];
const cleanPrefs = (p) => Object.fromEntries(Object.entries(p && typeof p === 'object' ? p : {}).filter(([k, v]) => PREFS.includes(k) && typeof v === 'string' && v.length < 500_000));

export function buildBackup(uid, parts, prefs, withSecrets) {
  const want = new Set(parts); const out = { devhub: 'backup', version: 3, app: 'Postern', exported: new Date().toISOString(), secrets: withSecrets };
  const clean = (x) => (withSecrets ? x : stripSecrets(x));
  if (want.has('collections')) out.collections = docs.list(uid, 'collection').map(strip).map(clean);
  if (want.has('environments')) out.environments = docs.list(uid, 'environment').map(strip).map(clean);
  if (want.has('sites')) out.sites = exportSites(uid, withSecrets);
  if (want.has('mocks')) out.mocks = docs.list(uid, 'mock').map(strip).map(({ keys, key, requireKey, ...m }) => ({ ...m, reach: 'me', shared: false, ...(withSecrets ? { keys, key, requireKey } : {}) }));
  if (want.has('settings')) {
    out.settings = docs.list(uid, 'settings').map(strip).map((s) => (withSecrets ? s : Object.fromEntries(Object.entries(s).map(([k, v]) => [k, NET_SECRETS.includes(k) && v ? MARK : v]))));
    const p = cleanPrefs(prefs); if (p['dh.globals'] && !withSecrets) { try { p['dh.globals'] = JSON.stringify(stripMap(JSON.parse(p['dh.globals']))); } catch { delete p['dh.globals']; } }
    out.prefs = p;
  }
  return out;
}
const KDF = { N: 65536, r: 8, p: 1 };
const deriveKey = (password, salt) => scrypt(password, salt, 32, { ...KDF, maxmem: 128 * 1024 * 1024 });
const counts = (b) => Object.fromEntries(PARTS.map((p) => [p, Array.isArray(b[p]) ? b[p].length : 0]));
export async function lock(b, password) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12); const key = await deriveKey(password, salt);
  const head = { devhub: 'backup', version: 3, app: 'Postern', locked: true, exported: b.exported, counts: counts(b) };
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(JSON.stringify(head)));
  const data = Buffer.concat([c.update(await gzip(JSON.stringify(b))), c.final()]);
  return { ...head, kdf: { name: 'scrypt', ...KDF, salt: salt.toString('base64') }, cipher: 'aes-256-gcm', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
export async function unlock(f, password) {
  const bad = () => httpError(400, 'Wrong password, or the file is damaged');
  if (typeof password !== 'string' || !password) throw Object.assign(httpError(400, 'This backup is locked. Type its password.'), { code: 'LOCKED' });
  if (f.cipher !== 'aes-256-gcm' || f.kdf?.name !== 'scrypt' || f.kdf.N !== KDF.N || f.kdf.r !== KDF.r || f.kdf.p !== KDF.p) throw httpError(400, 'This backup was locked by a newer version of Postern');
  try {
    const { devhub, version, app, locked, exported, counts: n } = f; const key = await deriveKey(password, Buffer.from(String(f.kdf.salt), 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(String(f.iv), 'base64'), { authTagLength: 16 }); d.setAAD(Buffer.from(JSON.stringify({ devhub, version, app, locked, exported, counts: n }))); d.setAuthTag(Buffer.from(String(f.tag), 'base64'));
    return JSON.parse((await gunzip(Buffer.concat([d.update(Buffer.from(String(f.data), 'base64')), d.final()]), { maxOutputLength: 1024 * 1024 * 1024 })).toString('utf8'));
  } catch { throw bad(); }
}
const ID = /^[\w.-]{1,64}$/;
export function applyBackup(uid, b) {
  for (const p of PARTS) if (b[p] !== undefined && !Array.isArray(b[p])) throw httpError(400, 'That backup file is damaged (' + p + ')');
  const n = {}; const obj = (x) => { if (!x || typeof x !== 'object' || Array.isArray(x) || !ID.test(String(x.id))) throw httpError(400, 'That backup file has an item that cannot be read. Nothing was restored.'); return strip(x); };
  makeCopy('before-restore');
  docs.tx(() => {
    for (const [part, kind] of [['collections', 'collection'], ['environments', 'environment'], ['settings', 'settings']]) for (const x0 of b[part] || []) { const x = obj(x0); docs.put(uid, kind, x.id, fillSecrets(x, docs.get(uid, kind, x.id))); n[part] = (n[part] || 0) + 1; }
    for (const x0 of b.sites || []) { importSite(uid, obj(x0)); n.sites = (n.sites || 0) + 1; }
    const seen = new Set();
    for (const x0 of b.mocks || []) {
      let x = obj(x0); const other = docs.getAny('mock', x.id);
      if (!/^[\w-]{20,64}$/.test(x.id) || (other && other.uid !== uid)) x = { ...x, id: crypto.randomBytes(16).toString('base64url') };   // never a guessable address, never someone else's mock
      if (b.secrets !== true && other?.uid === uid) { const { keys, key, requireKey } = other.doc; x = { ...x, ...(keys ? { keys } : {}), ...(key ? { key } : {}), requireKey: requireKey === true }; }   // the file has no access keys: keep the ones saved here
      const m = checkMockDoc({ ...x, reach: 'me', shared: false }, uid, x.id, { onConflict: 'drop' }); if (m.publicPath) { if (seen.has(m.publicPath)) m.publicPath = ''; else seen.add(m.publicPath); }
      docs.put(uid, 'mock', x.id, m); n.mocks = (n.mocks || 0) + 1;
    }
  });
  refreshIndex(uid); dropNetCache(uid);
  return { counts: n, prefs: cleanPrefs(b.prefs) };
}

/* ---------------- HTTP API (signed in) ---------------- */
export const backupRouter = Router();
backupRouter.use(express.json({ limit: '400mb' }));   // a full backup is one big file; only signed-in people get this far
const mustAdmin = (req) => { if (req.user.id !== adminId()) throw httpError(403, 'Only the first account on this computer can change this'); };
backupRouter.get('/', (req, res) => {
  const uid = req.user.id; const isAdmin = uid === adminId();
  res.json({ ...readConf(), isAdmin, lastError: isAdmin ? lastError : '', damaged: docs.damaged(uid).length, notice: dbNotice(), folder: isAdmin ? BACKUP_DIR : undefined,
    copies: listCopies().map((c) => ({ ...c, counts: countsIn(c.name, uid) })).filter((c) => isAdmin || c.counts) });
});
backupRouter.get('/health', (req, res) => res.json({ damaged: docs.damaged(req.user.id).length, notice: dbNotice() }));
backupRouter.put('/settings', (req, res) => { mustAdmin(req); const c = readConf(); const next = { auto: req.body?.auto === undefined ? c.auto : req.body.auto === true, keep: req.body?.keep === undefined ? c.keep : clampKeep(req.body.keep) }; writeConf(next); prune(); res.json(next); });
backupRouter.post('/now', (req, res) => { mustAdmin(req); try { res.json({ name: makeCopy('manual') }); } catch (e) { throw httpError(507, 'The copy could not be made: ' + String(e.message || e).slice(0, 160)); } });
backupRouter.post('/restore-copy', (req, res) => res.json(restoreCopy(req.user.id, String(req.body?.name || ''))));
backupRouter.post('/repair', (req, res) => res.json(repair(req.user.id)));
backupRouter.post('/remove-damaged', (req, res) => { const l = docs.damaged(req.user.id); for (const d of l) docs.del(req.user.id, d.kind, d.id); refreshIndex(req.user.id); res.json({ removed: l.length }); });
backupRouter.post('/export', async (req, res) => {
  const parts = (Array.isArray(req.body?.parts) ? req.body.parts : PARTS).filter((p) => PARTS.includes(p)); if (!parts.length) throw httpError(400, 'Choose what to back up');
  const pw = req.body?.password; if (pw !== undefined && (typeof pw !== 'string' || pw.length < 8 || pw.length > 200)) throw httpError(400, 'The backup password needs at least 8 characters');
  const b = buildBackup(req.user.id, parts, req.body?.prefs, pw !== undefined); const n = counts(b);
  const file = pw === undefined ? b : await lock(b, pw); res.set('X-Backup-Counts', JSON.stringify(n)).json(file);
});
backupRouter.post('/import', async (req, res) => {
  let b = req.body?.file; if (!b || typeof b !== 'object' || b.devhub !== 'backup') throw httpError(400, 'Not a Postern backup file');
  if (b.locked) b = await unlock(b, req.body.password);
  if (req.body.preview === true) return res.json({ counts: counts(b), secrets: b.secrets === true, exported: b.exported || null });
  res.json(applyBackup(req.user.id, b));
});
