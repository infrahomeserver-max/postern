// Saved cookies: what servers set with Set-Cookie, sent back on the next request to the same site. One jar for each account, encrypted like everything else.
// Off until it is switched on (Settings → Network, or on one request). tough-cookie knows which sites a cookie may go to, public suffixes such as co.uk included.
import { CookieJar, Cookie } from 'tough-cookie';
import { docs } from './db.js';

const MAX = 2000, MAX_SIZE = 8192;
export class Jar {
  constructor(saved) { this.changed = false; try { this.jar = saved ? CookieJar.deserializeSync(saved) : new CookieJar(); } catch { this.jar = new CookieJar(); } }
  /** The headers with the saved cookies added. A cookie typed into the request wins over a saved one of the same name. */
  header(url, headers) {
    let saved = []; try { saved = this.jar.getCookiesSync(String(url)); } catch { /* an address without cookies */ } if (!saved.length) return { headers, names: [] };
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'cookie'); const typed = key ? String(headers[key]) : ''; const have = new Set(typed.split(';').map((x) => x.split('=')[0].trim()).filter(Boolean));
    const add = saved.filter((c) => !have.has(c.key)); const { [key ?? '']: _, ...rest } = headers;
    return { headers: { ...rest, Cookie: [typed, ...add.map((c) => c.cookieString())].filter(Boolean).join('; ') }, names: add.map((c) => c.key) };
  }
  store(url, list) {
    for (const line of list || []) { if (line.length > MAX_SIZE) continue; try { const c = Cookie.parse(line, { loose: true }); if (c && this.jar.setCookieSync(c, String(url), { ignoreError: true })) this.changed = true; } catch { /* a cookie its site may not set */ } }
    if (this.changed) { const all = this.jar.serializeSync().cookies; if (all.length > MAX) { all.sort((a, b) => String(a.lastAccessed).localeCompare(String(b.lastAccessed))); for (const c of all.slice(0, all.length - MAX)) this.drop(c); } }
  }
  drop(c) { this.jar.store.removeCookie(c.domain, c.path, c.key, () => {}); }
  raw() { return this.jar.serializeSync().cookies.map((c) => { const t = Cookie.fromJSON(c)?.expiryTime(); return { ...c, until: t === -Infinity ? 0 : Number.isFinite(t) ? t : null }; }).filter((c) => c.until === null || c.until > Date.now()); }
  list() { return this.raw().map((c) => ({ name: c.key, value: c.value, domain: c.domain, sub: !c.hostOnly, path: c.path, expires: c.until, secure: !!c.secure, httpOnly: !!c.httpOnly })).sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name)); }
  remove({ domain, path, name } = {}) { const l = this.jar.serializeSync().cookies.filter((c) => (domain === undefined || c.domain === domain) && (path === undefined || c.path === path) && (name === undefined || c.key === name)); for (const c of l) this.drop(c); if (l.length) this.changed = true; return l.length; }
  save() { return this.jar.serializeSync(); }
}
const jars = new Map(), waiting = new Map();   // account -> jar, account -> timer
export function jarOf(uid) { let j = jars.get(uid); if (!j) { j = new Jar(docs.get(uid, 'cookies', 'jar')?.jar); jars.set(uid, j); } return j; }
const write = (uid) => { clearTimeout(waiting.get(uid)); waiting.delete(uid); const j = jars.get(uid); if (j?.changed) { j.changed = false; docs.put(uid, 'cookies', 'jar', { jar: j.save() }); } };
/** Saves soon (or now): many answers in a row become one write. */
export function keep(uid, now = false) { if (now) { write(uid); return; } if (!waiting.has(uid)) { const t = setTimeout(() => write(uid), 800); t.unref(); waiting.set(uid, t); } }
export const flushCookies = () => { for (const uid of [...waiting.keys()]) write(uid); };
