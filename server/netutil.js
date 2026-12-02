// Small, dependency-free helpers for the public mock listener: address checks, allow-lists and input validation.
import net from 'node:net';

/** Strip brackets / zone id and unwrap IPv4-mapped IPv6 ("::ffff:1.2.3.4" and the hex form). */
export function normIp(ip) {
  ip = String(ip || '').trim().replace(/^\[|\]$/g, '').split('%')[0];
  let m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (m) return m[1];
  m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (m) { const a = parseInt(m[1], 16), b = parseInt(m[2], 16); return [a >> 8, a & 255, b >> 8, b & 255].join('.'); }
  return ip;
}

const mk = (list) => { const b = new net.BlockList(); for (const [a, p, f] of list) b.addSubnet(a, p, f); return b; };
const LOOPBACK = mk([['127.0.0.0', 8, 'ipv4'], ['::1', 128, 'ipv6']]);
// RFC 1918, link-local, CGNAT (Tailscale and similar VPNs) and IPv6 unique-local / link-local.
const PRIVATE = mk([['10.0.0.0', 8, 'ipv4'], ['172.16.0.0', 12, 'ipv4'], ['192.168.0.0', 16, 'ipv4'], ['169.254.0.0', 16, 'ipv4'], ['100.64.0.0', 10, 'ipv4'], ['fc00::', 7, 'ipv6'], ['fe80::', 10, 'ipv6']]);
const fam = (ip) => (net.isIPv4(ip) ? 'ipv4' : net.isIPv6(ip) ? 'ipv6' : null);
export const isLoopback = (ip) => { ip = normIp(ip); const f = fam(ip); return !!f && LOOPBACK.check(ip, f); };
export const isPrivateIp = (ip) => { ip = normIp(ip); const f = fam(ip); return !!f && PRIVATE.check(ip, f); };
export const isLocalOrPrivate = (ip) => isLoopback(ip) || isPrivateIp(ip);

/** Parse a list of IPs / CIDRs. Refuses anything that could silently open the door to everyone (prefix shorter than /8 or /16). */
export function parseNets(list, { max = 50 } = {}) {
  if (list == null) list = [];
  if (!Array.isArray(list)) return { error: 'Allowed networks must be a list' };
  if (list.length > max) return { error: `At most ${max} entries` };
  const bl = new net.BlockList(); const clean = [];
  for (const raw of list) {
    const s = String(raw ?? '').trim(); if (!s) continue;
    const [addr, pfx, extra] = s.split('/');
    if (extra !== undefined || s.length > 64) return { error: `Not a valid address or network: ${s.slice(0, 40)}` };
    const f = fam(addr); if (!f) return { error: `Not a valid address or network: ${s.slice(0, 40)}` };
    if (pfx === undefined) { bl.addAddress(addr, f); clean.push(s); continue; }
    if (!/^\d{1,3}$/.test(pfx)) return { error: `Bad prefix length in ${s.slice(0, 40)}` };
    const n = Number(pfx), lo = f === 'ipv4' ? 8 : 16, hi = f === 'ipv4' ? 32 : 128;
    if (n < lo || n > hi) return { error: `Prefix must be /${lo} to /${hi}: ${s.slice(0, 40)}` };
    bl.addSubnet(addr, n, f); clean.push(s);
  }
  return { list: clean, bl };
}
export const inNets = (bl, ip) => { ip = normIp(ip); const f = fam(ip); return !!f && bl.check(ip, f); };

/** The caller's address. Only believes X-Forwarded-For when the TCP peer is one of the configured trusted proxies,
 *  and then takes the right-most hop that is not itself a trusted proxy (a client can't forge that one). */
export function clientIp(req, trusted) {
  const peer = normIp(req.socket?.remoteAddress);
  if (!trusted || !inNets(trusted, peer)) return peer;
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => normIp(s)).filter(Boolean);
  for (let i = xff.length - 1; i >= 0; i--) {
    if (!fam(xff[i])) return peer;              // garbage in the chain: don't trust any of it
    if (!inNets(trusted, xff[i])) return xff[i];
  }
  return peer;
}

/* ---- validators for user-supplied names ---- */
const RESERVED_FIRST = new Set(['mock', 'api', 'assets', 'sample', 'sandbox', '.well-known', 'favicon.ico', 'robots.txt']);
const SEG = /^[a-z0-9][a-z0-9._-]{0,39}$/;
/** "GlTran/Mock/Orders/" -> "gltran/mock/orders". Returns '' for empty, or throws an Error with a user-facing message. */
export function cleanPublicPath(v) {
  if (v == null) return '';
  if (typeof v !== 'string') throw new Error('Public path must be text');
  const s = v.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!s) return '';
  if (s.length > 120) throw new Error('Public path is too long (max 120 characters)');
  const parts = s.split('/');
  if (parts.length > 6) throw new Error('Public path can have at most 6 parts');
  for (const p of parts) if (!SEG.test(p) || p.includes('..')) throw new Error('Public path parts may use letters, numbers, dot, dash and underscore only');
  if (RESERVED_FIRST.has(parts[0])) throw new Error(`"${parts[0]}" is reserved; start the path with a system or project name`);
  return parts.join('/');
}
export const cleanSystem = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
const CALLER = /^[\w .@:+-]{1,40}$/;
/** Caller names arrive in a request header, so they are untrusted: keep short, printable, no markup. */
export function cleanCaller(v) {
  if (typeof v !== 'string' || /[\u0000-\u001f\u007f]/.test(v.trim())) return null; // control characters (CR, LF, tab, NUL...) are never legitimate here
  const s = v.trim().replace(/ {2,}/g, ' ');
  return CALLER.test(s) ? s : null;
}
export const cleanLabel = (v) => { const s = cleanCaller(v); if (!s) throw new Error('Key label: 1-40 letters, numbers, spaces or . @ : + -'); return s; };
