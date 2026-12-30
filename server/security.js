import './env.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from './config.js';

const scrypt = promisify(crypto.scrypt);

function loadMaster() {
  const env = process.env.DEVHUB_MASTER_KEY;
  if (env) { // Buffer.from(…, 'hex') silently drops what is not hexadecimal: a mistyped key would be short or even empty, and easy to guess
    const k = Buffer.from(env, 'hex'); if (/^[0-9a-f]{32,}$/i.test(env.trim()) && env.trim().length % 2 === 0) return Buffer.from(env.trim(), 'hex');
    if (process.env.DEVHUB_ALLOW_WEAK_KEY === '1') { console.error('DEVHUB_MASTER_KEY is not a proper key. Everything saved is only weakly protected.'); return k; }
    throw new Error('DEVHUB_MASTER_KEY must be at least 32 hexadecimal characters (openssl rand -hex 32). If this server already has data saved with the current value, start it with DEVHUB_ALLOW_WEAK_KEY=1, make a backup file, then set a proper key on a fresh data folder and restore the file.');
  }
  const f = path.join(DATA_DIR, 'master.key'), spare = path.join(DATA_DIR, 'backups', 'master.key');
  const read = (p) => { try { const t = fs.readFileSync(p, 'utf8').trim(); return /^[0-9a-f]{32,}$/i.test(t) && t.length % 2 === 0 ? Buffer.from(t, 'hex') : null; } catch { return null; } };
  const k0 = read(f); if (k0) return k0;
  let hasData = false; try { hasData = fs.statSync(path.join(DATA_DIR, 'devhub.db')).size > 0; } catch { /* first start */ }
  if (hasData) { // never make a new key while there is data: that would lock everything saved for good
    const k1 = read(spare);
    if (k1) { fs.writeFileSync(f, k1.toString('hex'), { mode: 0o600 }); console.error('The key file was missing or damaged and was brought back from the backups folder.'); return k1; }
    throw new Error(`The key file ${f} is missing or damaged. Everything you saved is encrypted with it. Put the original master.key back (it is in any full copy of this folder), then start Postern again.`);
  }
  const k = crypto.randomBytes(32);
  fs.writeFileSync(f, k.toString('hex'), { mode: 0o600 });
  return k;
}
const master = loadMaster();
const keyCache = new Map();
const derive = (label) => {
  let k = keyCache.get(label);
  if (!k) { k = Buffer.from(crypto.hkdfSync('sha256', master, Buffer.alloc(0), label, 32)); keyCache.set(label, k); }
  return k;
};

/* Passwords: scrypt with per-user salt */
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
export async function hashPassword(password, salt = crypto.randomBytes(16)) {
  return { salt, hash: await scrypt(password, salt, 64, SCRYPT) };
}
export async function checkPassword(password, salt, hash) {
  const { hash: h } = await hashPassword(password, Buffer.from(salt));
  return crypto.timingSafeEqual(h, Buffer.from(hash));
}

/* Session tokens: HMAC-signed, httpOnly cookie */
const mac = (body) => crypto.createHmac('sha256', derive('sign')).update(body).digest();
export function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + mac(body).toString('base64url');
}
export function verifyToken(t) {
  if (typeof t !== 'string') return null;
  const [body, sig] = t.split('.');
  if (!body || !sig) return null;
  const got = Buffer.from(sig, 'base64url'); const exp = mac(body);
  if (got.length !== exp.length || !crypto.timingSafeEqual(got, exp)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.e > Date.now() ? p : null; } catch { return null; }
}

/* Per-user AES-256-GCM encryption for stored credentials */
export function encrypt(uid, text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive('enc:' + uid), iv);
  const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
export function decrypt(uid, b64) {
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', derive('enc:' + uid), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
