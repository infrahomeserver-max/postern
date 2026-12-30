// Forgot password, on the computer itself: makes a one-time code for an account. Who can run this can already read Postern's data folder.
//   npm run reset-password -- <username>        postern --reset-password <username>        (Postern may stay open)
import './env.js';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import path from 'node:path';
import { makeCode, codeHash } from './codes.js';

const MINUTES = 15;
export function resetCode(dir, name) {
  const file = path.join(dir, 'devhub.db'); if (!fs.existsSync(file)) return { error: `No Postern data in ${dir}` };
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS codes(user_id INTEGER NOT NULL, kind TEXT NOT NULL, hash BLOB NOT NULL, created INTEGER NOT NULL, expires INTEGER, PRIMARY KEY(user_id, kind));');
    const all = db.prepare('SELECT id, username FROM users ORDER BY id').all(); if (!all.length) return { error: 'There is no account yet. Open Postern and create one.' };
    const u = name ? all.find((x) => x.username === name) : all.length === 1 ? all[0] : null;
    if (!u) return { error: `${name ? `No account is called “${name}”.` : 'Say which account.'} Accounts: ${all.map((x) => x.username).join(', ')}` };
    const code = makeCode(3), now = Date.now();
    db.prepare("INSERT INTO codes(user_id,kind,hash,created,expires) VALUES(?,'reset',?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET hash=excluded.hash, created=excluded.created, expires=excluded.expires").run(u.id, codeHash(code), now, now + MINUTES * 60000);
    return { username: u.username, code, minutes: MINUTES };
  } finally { db.close(); }
}
export const say = (r) => (r.error ? r.error : `Code for ${r.username}:  ${r.code}\n\nOpen Postern, choose “Forgot password?” on the sign-in page, and type this code with a new password.\nIt works once, for ${r.minutes} minutes. Nothing you saved is lost.`);
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const r = resetCode(path.resolve(process.env.DEVHUB_DATA || process.env.POSTERN_DATA || 'data'), process.argv[2]);
  if (process.env.POSTERN_RESET_JSON) console.log(JSON.stringify({ ok: !r.error, text: say(r) })); else (r.error ? console.error : console.log)(say(r));
  process.exitCode = r.error ? 1 : 0;
}
