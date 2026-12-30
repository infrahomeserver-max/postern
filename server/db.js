import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { DATA_DIR } from './config.js';
import { encrypt, decrypt } from './security.js';

const FILE = path.join(DATA_DIR, 'devhub.db');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
/** The copies in the backups folder, newest first. */
export function listCopies() {
  let names = []; try { names = fs.readdirSync(BACKUP_DIR); } catch { return []; }
  return names.map((name) => { const m = /^(auto|manual|before-restore)-(\d{4}-\d{2}-\d{2})(?:-\d{6})?\.db$/.exec(name); if (!m) return null; try { const st = fs.statSync(path.join(BACKUP_DIR, name)); return { name, kind: m[1], at: st.mtimeMs, size: st.size }; } catch { return null; } })
    .filter(Boolean).sort((a, b) => b.at - a.at);
}
let notice = null; export const dbNotice = () => notice;
const isDamage = (e) => [11, 26].includes((e?.errcode ?? 0) & 0xff);   // SQLITE_CORRUPT, SQLITE_NOTADB. A locked or read-only file is not damage.
const tryOpen = (file) => {
  const d = new DatabaseSync(file);
  try { d.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=4000;'); d.exec(SCHEMA); const r = d.prepare('PRAGMA quick_check(1)').get(); if (r && Object.values(r)[0] !== 'ok') throw Object.assign(new Error('database disk image is malformed'), { errcode: 11 }); return d; }
  catch (e) { try { d.close(); } catch { /* ignore */ } throw e; }
};
/** Opens the database. If the file is damaged, the newest good copy takes its place; the damaged file is kept beside it. */
function openDb() {
  try { return tryOpen(FILE); } catch (e) {
    if (!isDamage(e)) throw e;
    for (const c of listCopies()) {
      const test = path.join(DATA_DIR, 'devhub.restoring.db');
      try {
        for (const x of ['', '-wal', '-shm']) fs.rmSync(test + x, { force: true });
        fs.copyFileSync(path.join(BACKUP_DIR, c.name), test); tryOpen(test).close(); for (const x of ['-wal', '-shm']) fs.rmSync(test + x, { force: true });
      } catch { fs.rmSync(test, { force: true }); continue; }
      const aside = `devhub.damaged-${Date.now()}.db`;
      for (const x of ['', '-wal', '-shm']) if (fs.existsSync(FILE + x)) fs.renameSync(FILE + x, path.join(DATA_DIR, aside + x));
      fs.renameSync(test, FILE); fs.chmodSync(FILE, 0o600);
      notice = { kind: 'recovered', from: c.at, aside }; console.error(`The database was damaged. Postern went back to the copy of ${new Date(c.at).toISOString()}. The damaged file is kept as ${aside}.`);
      return tryOpen(FILE);
    }
    throw new Error(`The database ${FILE} is damaged and there is no automatic backup to go back to. Put a copy of the data folder back, or move this file away to start empty.`);
  }
}
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL,
  salt BLOB NOT NULL, hash BLOB NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS docs(
  user_id INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
  data TEXT NOT NULL, updated INTEGER NOT NULL,
  PRIMARY KEY(user_id, kind, id));
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS codes(
  user_id INTEGER NOT NULL, kind TEXT NOT NULL, hash BLOB NOT NULL, created INTEGER NOT NULL, expires INTEGER,
  PRIMARY KEY(user_id, kind));
CREATE INDEX IF NOT EXISTS docs_by_id ON docs(kind, id);
CREATE INDEX IF NOT EXISTS docs_kind ON docs(user_id, kind, updated DESC);
`;
export const db = openDb();

/* Every document is encrypted at rest (AES-256-GCM, per-user key). Rows written by older versions are plaintext JSON
   and are transparently read, then encrypted by the migration below. */
const PFX = 'e1:';
const seal = (uid, text) => PFX + encrypt(uid, text);
const open = (uid, text) => text.startsWith(PFX) ? decrypt(uid, text.slice(PFX.length)) : text;
const parse = (uid, text) => JSON.parse(open(uid, text));
// One item that cannot be read (disk fault, cut-off write) must never hide the others or stop the app: it is left out and reported.
const warned = new Set();
const skip = (uid, kind, id) => { const k = `${uid}|${kind}|${id}`; if (!warned.has(k)) { warned.add(k); if (warned.size > 5000) warned.clear(); console.error(`Saved item cannot be read and was skipped: ${kind} ${id}`); } return null; };
const read = (uid, kind, id, r) => { try { return { ...parse(uid, r.data), id, _updated: r.updated }; } catch { return skip(uid, kind, id); } };

const upsertStmt = db.prepare(`INSERT INTO docs(user_id,kind,id,data,updated) VALUES(?,?,?,?,?)
  ON CONFLICT(user_id,kind,id) DO UPDATE SET data=excluded.data, updated=MAX(excluded.updated, docs.updated + 1) RETURNING updated`);   // `updated` is also the version: two saves in the same millisecond still differ
const getStmt = db.prepare('SELECT data, updated FROM docs WHERE user_id=? AND kind=? AND id=?');
const listStmt = db.prepare('SELECT id, data, updated FROM docs WHERE user_id=? AND kind=? ORDER BY updated DESC LIMIT ?');
// history: the last used first. Everything else: the newest item first, and an edit never moves it.
const listNewStmt = db.prepare('SELECT id, data, updated FROM docs WHERE user_id=? AND kind=? ORDER BY rowid DESC LIMIT ?');
const listOf = (uid, kind, limit) => (kind === 'history' ? listStmt : listNewStmt).all(uid, kind, limit);
const delStmt = db.prepare('DELETE FROM docs WHERE user_id=? AND kind=? AND id=?');
const clearStmt = db.prepare('DELETE FROM docs WHERE user_id=? AND kind=?');
const trimStmt = db.prepare(`DELETE FROM docs WHERE user_id=? AND kind=? AND id NOT IN
  (SELECT id FROM docs WHERE user_id=? AND kind=? ORDER BY updated DESC LIMIT ?)`);

const MAX = 50000;
export const docs = {
  /** Saves and returns the new version number. */
  put: (uid, kind, id, obj) => Number(upsertStmt.get(uid, kind, id, seal(uid, JSON.stringify(obj)), Date.now()).updated),
  /** The version of a saved item, or null when it does not exist. */
  version: (uid, kind, id) => { const r = db.prepare('SELECT updated FROM docs WHERE user_id=? AND kind=? AND id=?').get(uid, kind, id); return r ? Number(r.updated) : null; },
  versions: (uid, kind) => Object.fromEntries(db.prepare('SELECT id, updated FROM docs WHERE user_id=? AND kind=?').all(uid, kind).map((r) => [r.id, Number(r.updated)])),
  get: (uid, kind, id) => { const r = getStmt.get(uid, kind, id); return r ? read(uid, kind, id, r) : null; },
  list: (uid, kind, limit = MAX) => listOf(uid, kind, limit).map(r => read(uid, kind, r.id, r)).filter(Boolean),
  // Fast path for large lists: splice id/_updated into the stored JSON text instead of parse + re-stringify.
  listJson: (uid, kind, limit = MAX) => '[' + listOf(uid, kind, limit).map(r => {
    const meta = `"id":${JSON.stringify(r.id)},"_updated":${r.updated}`;
    let data; try { data = open(uid, r.data); } catch { return skip(uid, kind, r.id); }
    return data.length <= 2 ? `{${meta}}` : data.slice(0, -1) + ',' + meta + '}';
  }).filter(Boolean).join(',') + ']',
  /** Items of this account that cannot be read. */
  damaged: (uid) => db.prepare('SELECT kind, id, data FROM docs WHERE user_id=?').all(uid).filter((r) => { try { parse(uid, r.data); return false; } catch { return true; } }).map(({ kind, id }) => ({ kind, id })),
  // Public lookup (mock servers are called without a session): returns the owning user + document.
  getAny: (kind, id) => { const r = db.prepare('SELECT user_id, data, updated FROM docs WHERE kind=? AND id=? ORDER BY rowid LIMIT 1').get(kind, id); const doc = r && read(Number(r.user_id), kind, id, r); return doc ? { uid: Number(r.user_id), doc } : null; },
  del: (uid, kind, id) => delStmt.run(uid, kind, id),
  clear: (uid, kind) => clearStmt.run(uid, kind),
  trim: (uid, kind, keep) => trimStmt.run(uid, kind, uid, kind, keep),
  tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } },
};

// One-time migration of plaintext rows from earlier versions.
{
  const rows = db.prepare("SELECT user_id, kind, id, data FROM docs WHERE data NOT LIKE 'e1:%'").all();
  if (rows.length) {
    const up = db.prepare('UPDATE docs SET data=? WHERE user_id=? AND kind=? AND id=?');
    docs.tx(() => rows.forEach(r => up.run(seal(Number(r.user_id), r.data), r.user_id, r.kind, r.id)));
    console.log(`Encrypted ${rows.length} existing record(s) at rest`);
  }
}
