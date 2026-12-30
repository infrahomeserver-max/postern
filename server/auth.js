import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from './db.js';
import { hashPassword, checkPassword, signToken, verifyToken } from './security.js';
import { makeCode, codeHash } from './codes.js';
import { ALLOW_REGISTER, SECURE_COOKIE } from './config.js';

export const httpError = (status, message) => Object.assign(new Error(message), { status });
const COOKIE = 'dh_session';
const TTL = 7 * 24 * 3600 * 1000;

const cookieOpts = () => ({ httpOnly: true, sameSite: 'strict', secure: SECURE_COOKIE, maxAge: TTL, path: '/' });
const insSession = db.prepare('INSERT INTO sessions(id,user_id,expires) VALUES(?,?,?)');
const getSession = db.prepare('SELECT 1 AS ok FROM sessions WHERE id=? AND user_id=? AND expires>?');
db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()), 3600 * 1000).unref();

// Sessions are server-side records: the cookie only carries a signed id, so logout / password change truly revoke access.
function issue(res, u) {
  const sid = crypto.randomBytes(24).toString('base64url'); const e = Date.now() + TTL;
  insSession.run(sid, u.id, e);
  res.cookie(COOKIE, signToken({ s: sid, u: u.id, n: u.username, e }), cookieOpts());
  return sid;
}
const sessionOf = (req) => { const p = verifyToken(req.cookies?.[COOKIE]); return p && p.s && getSession.get(p.s, p.u, Date.now()) ? p : null; };

export function requireAuth(req, _res, next) {
  const p = sessionOf(req);
  if (!p) return next(httpError(401, 'Not signed in'));
  req.user = { id: p.u, username: p.n, sid: p.s };
  next();
}

/* CSRF defence in depth (cookie is SameSite=Strict): state-changing calls must carry a custom header */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'devhub') return next(httpError(403, 'Missing CSRF header'));
  next();
}

const attempts = new Map(); // ip|user -> {n, until}
/** Counts the attempt before the password is checked, so many guesses sent at the same moment cannot slip through together. A correct password clears it. */
function throttle(key, max = 5, ms = 10 * 60 * 1000, msg = 'Too many failed attempts. Try again in a few minutes.') {
  const now = Date.now(); const a = attempts.get(key); const n = a && a.until > now ? a.n : 0;
  if (n >= max) throw httpError(429, msg);
  attempts.set(key, { n: n + 1, until: n ? Math.max(a.until, now + (max === 5 ? ms : 0)) : now + ms });
  if (attempts.size > 10000) for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
}

/* Forgot password, without e-mail. A password can be replaced with one of two codes:
     recovery : made with the account (or in Settings), shown once, kept by the person; works until it is used or replaced
     reset    : made by the first account, or by a command on the computer itself; works once, for 15 minutes
   Only a hash is stored. Saved data is encrypted with the key file, not with the password, so nothing is lost by a reset. */
const RESET_MS = 15 * 60 * 1000;
const getCode = db.prepare('SELECT hash, created, expires FROM codes WHERE user_id=? AND kind=?');
const setCode = db.prepare('INSERT INTO codes(user_id,kind,hash,created,expires) VALUES(?,?,?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET hash=excluded.hash, created=excluded.created, expires=excluded.expires');
const dropCodes = db.prepare('DELETE FROM codes WHERE user_id=?');
export function newRecovery(uid) { const code = makeCode(5); setCode.run(uid, 'recovery', codeHash(code), Date.now(), null); return code; }
const goodCode = (uid, given) => ['recovery', 'reset'].some((kind) => { const r = getCode.get(uid, kind); return !!r && (r.expires === null || Number(r.expires) > Date.now()) && crypto.timingSafeEqual(codeHash(given), Buffer.from(r.hash)); });
const firstAccount = () => { const r = db.prepare('SELECT MIN(id) AS id FROM users').get(); return r?.id == null ? null : Number(r.id); };

const validName = (s) => typeof s === 'string' && /^[a-zA-Z0-9_.-]{3,32}$/.test(s);

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  if (!ALLOW_REGISTER) throw httpError(403, 'Registration is disabled on this server');
  const { username, password } = req.body || {};
  if (!validName(username)) throw httpError(400, 'Username must be 3-32 characters (letters, numbers, . _ -)');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw httpError(400, 'Password must be at least 8 characters');
  throttle('new|' + req.ip, 20, 60 * 60 * 1000, 'Too many new accounts from this address. Try again in an hour.');
  const { salt, hash } = await hashPassword(password);
  try {
    const r = db.prepare('INSERT INTO users(username,salt,hash,created) VALUES(?,?,?,?)').run(username, salt, hash, Date.now());
    const user = { id: Number(r.lastInsertRowid), username };
    issue(res, user);
    res.json({ user: { username }, recovery: newRecovery(user.id) });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw httpError(409, 'That username is taken');
    throw e;
  }
});

authRouter.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  const key = req.ip + '|' + String(username).toLowerCase().slice(0, 64);
  throttle(key);
  const row = typeof username === 'string' ? db.prepare('SELECT * FROM users WHERE username=?').get(username) : null;
  // always run a hash to keep timing similar for unknown users
  const ok = row ? await checkPassword(String(password), row.salt, row.hash) : (await hashPassword(String(password)), false);
  if (!ok) { throw httpError(401, 'Invalid username or password'); }
  attempts.delete(key);
  issue(res, { id: Number(row.id), username: row.username });
  res.json({ user: { username: row.username } });
});

authRouter.post('/logout', (req, res) => {
  const p = verifyToken(req.cookies?.[COOKIE]);
  if (p?.s) db.prepare('DELETE FROM sessions WHERE id=?').run(p.s);
  res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true });
});

authRouter.get('/me', (req, res) => {
  const p = sessionOf(req);
  res.json({ user: p ? { username: p.n } : null, registration: ALLOW_REGISTER });
});

authRouter.post('/password', requireAuth, async (req, res) => {
  const { current, next } = req.body || {};
  if (typeof next !== 'string' || next.length < 8) throw httpError(400, 'New password must be at least 8 characters');
  const row = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!(await checkPassword(String(current), row.salt, row.hash))) throw httpError(401, 'Current password is incorrect');
  const { salt, hash } = await hashPassword(next);
  db.prepare('UPDATE users SET salt=?, hash=? WHERE id=?').run(salt, hash, req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').run(req.user.id, req.user.sid); // sign out every other device
  res.json({ ok: true });
});

/** Forgot password: a recovery or reset code plus a new password. Every open session of the account ends, and a new recovery code replaces the used one. */
authRouter.post('/recover', async (req, res) => {
  const { username, code, password } = req.body || {};
  const key = 'r|' + req.ip + '|' + String(username).toLowerCase().slice(0, 64);
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw httpError(400, 'Password must be at least 8 characters');
  throttle(key);
  const row = typeof username === 'string' ? db.prepare('SELECT id, username FROM users WHERE username=?').get(username) : null; const uid = row ? Number(row.id) : null;
  const given = String(code ?? '').slice(0, 100);
  const { salt, hash } = await hashPassword(password);   // always, so the time taken does not tell whether the account exists
  if (uid === null || !goodCode(uid, given)) throw httpError(401, 'The username or the code is not right, or the code has expired');
  dropCodes.run(uid);   // used up, before anything else can use it
  db.prepare('UPDATE users SET salt=?, hash=? WHERE id=?').run(salt, hash, uid);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(uid);
  attempts.delete(key); attempts.delete(req.ip + '|' + String(username).toLowerCase().slice(0, 64));
  issue(res, { id: uid, username: row.username });
  res.json({ user: { username: row.username }, recovery: newRecovery(uid) });
});

const confirmPassword = async (req) => {
  const key = 'c|' + req.user.id; throttle(key);
  const me = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!(await checkPassword(String(req.body?.password), me.salt, me.hash))) throw httpError(403, 'Your password is incorrect');
  attempts.delete(key);
};
/** What Settings shows: is there a recovery code, and (first account only) the other accounts. */
authRouter.get('/recovery', requireAuth, (req, res) => {
  const r = getCode.get(req.user.id, 'recovery'); const isAdmin = req.user.id === firstAccount();
  res.json({ created: r ? Number(r.created) : null, isAdmin, accounts: isAdmin ? db.prepare('SELECT username FROM users WHERE id<>? ORDER BY username').all(req.user.id).map((x) => x.username) : [] });
});
authRouter.post('/recovery', requireAuth, async (req, res) => { await confirmPassword(req); res.json({ recovery: newRecovery(req.user.id) }); });
/** The first account makes a one-time code for someone who forgot the password. It needs its own password again, so an unattended window is not enough. */
authRouter.post('/reset-code', requireAuth, async (req, res) => {
  if (req.user.id !== firstAccount()) throw httpError(403, 'Only the first account can do this');
  await confirmPassword(req);
  const u = db.prepare('SELECT id, username FROM users WHERE username=?').get(String(req.body?.username ?? '')); if (!u || Number(u.id) === req.user.id) throw httpError(404, 'No other account with that name');
  const code = makeCode(3); setCode.run(Number(u.id), 'reset', codeHash(code), Date.now(), Date.now() + RESET_MS);
  res.json({ username: u.username, code, minutes: RESET_MS / 60000 });
});
