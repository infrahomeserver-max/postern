import { getNet, proxyFor, customAgent } from './netconf.js';
import { Router } from 'express';
import dns from 'node:dns';
import dnsp from 'node:dns/promises';
import net from 'node:net';
import { rootCertificates } from 'node:tls';
import { fetch, Agent, FormData } from 'undici';
import { httpError } from './auth.js';
import { BLOCK_PRIVATE } from './config.js';
import { sign as oauth1Sign, authorizationHeader } from './oauth1.js';
import { parseChallenge, digestHeader, awsSign, jwtSign } from './authsig.js';
import { resolveMock, ownCertFor } from './publicsrv.js';
import * as usage from './usage.js';
import { secretName } from './secrets.js';
import * as recorder from './recorder.js';
import * as cookies from './cookies.js';

// Connect-time DNS with a short, *validated* cache: every address is checked against the private-range blocklist
// (when DEVHUB_BLOCK_PRIVATE=1) before it is cached, so caching can't be used to skip the check.
const dnsCache = new Map(); const DNS_TTL = 30_000;
export const safeLookup = (host, opts, cb) => {
  const key = host + '|' + (opts.family || 0); const hit = dnsCache.get(key);
  const reply = (list) => opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  if (hit && hit.exp > Date.now()) return reply(hit.list);
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    if (BLOCK_PRIVATE && list.some(a => isPrivate(a.address))) return cb(Object.assign(new Error(PRIVATE_MSG), { code: 'EBLOCKED' }));
    if (dnsCache.size > 500) dnsCache.clear();
    dnsCache.set(key, { list, exp: Date.now() + DNS_TTL });
    reply(list);
  });
};
// Keep-alive pools (TLS sessions are reused) + HTTP/2 multiplexing when the server offers it via ALPN.
const pool = { allowH2: true, connections: 64, keepAliveTimeout: 30_000, keepAliveMaxTimeout: 120_000 };
const agents = {
  verify: new Agent({ ...pool, connect: { timeout: 15000, lookup: safeLookup } }),
  insecure: new Agent({ ...pool, connect: { timeout: 15000, rejectUnauthorized: false, lookup: safeLookup } }),
};
/** The TLS settings of a call, for connections that need their own agent (WebSocket). */
export function tlsOptionsFor(net0, verifySsl, to) {
  const own = verifySsl ? ownCertFor(to) : null; const o = own ? { ca: own } : {}; if (net0.caPem && !own) o.ca = [...rootCertificates, net0.caPem];
  if (net0.clientCertPem && net0.clientKeyPem) Object.assign(o, { cert: net0.clientCertPem, key: net0.clientKeyPem, ...(net0.clientKeyPass ? { passphrase: net0.clientKeyPass } : {}) }); if (!verifySsl) o.rejectUnauthorized = false; return o;
}
const TEXT_RE = /(json|text|xml|javascript|html|x-www-form-urlencoded|csv|yaml|graphql|svg)/i;
export const looksText = (ct, buf) => TEXT_RE.test(ct) || (!ct && (!buf.subarray(0, 2048).includes(0) || /^(\xff\xfe|\xfe\xff)/.test(buf.subarray(0, 2).toString('latin1'))));
const ownAgents = new Map();   // our own mock certificate -> an agent that trusts it
const ownAgent = (ca) => { let a = ownAgents.get(ca); if (!a) { if (ownAgents.size > 3) ownAgents.clear(); a = new Agent({ ...pool, connect: { timeout: 15000, ca, lookup: safeLookup } }); ownAgents.set(ca, a); } return a; };
export const dispatcherFor = (net0, verifySsl, to) => (verifySsl && to.protocol === 'https:' && ownCertFor(to) ? ownAgent(ownCertFor(to)) : null) || customAgent(net0, verifySsl, proxyFor(net0, to), safeLookup) || (verifySsl ? agents.verify : agents.insecure);

const blocked = new net.BlockList();
for (const [n, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['192.0.0.0', 24], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(n, p, 'ipv4');
for (const [n, p] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16]]) blocked.addSubnet(n, p, 'ipv6');
function isPrivate(ip) {
  ip = ip.replace(/^\[|\]$/g, '');
  if (net.isIPv4(ip)) return blocked.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return false;
  const m = /^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(ip); // IPv4-mapped
  if (m) { const v4 = m[1] || [parseInt(m[2], 16) >> 8, parseInt(m[2], 16) & 255, parseInt(m[3], 16) >> 8, parseInt(m[3], 16) & 255].join('.'); return blocked.check(v4, 'ipv4'); }
  return blocked.check(ip, 'ipv6');
}

const PRIVATE_MSG = 'Requests to private addresses are blocked on this server';
/** With DEVHUB_BLOCK_PRIVATE=1: refuses an address inside the network. Runs for the first address and again for every redirect. */
export async function guardAddress(u) {
  if (!BLOCK_PRIVATE) return;
  const bare = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(bare) ? [{ address: bare }] : await dnsp.lookup(bare, { all: true }).catch(() => []);
  if (addrs.some((a) => isPrivate(a.address))) throw httpError(403, PRIVATE_MSG);
}
// Headers that prove who you are. They are for the site they were typed for, so a redirect to another site must not carry them along.
const PRIVATE_HEADER = /^(authorization|proxy-authorization|cookie|host)$/i;
const MAX_REDIRECTS = 20;
/** Follows redirects the way browsers do. send(url, method, headers, payload) does one call. Returns the last answer and which headers were held back. */
export async function follow(send, u, m, h, payload) {
  const dropped = new Set(); let hops = 0;
  for (;;) {
    const r = await send(u, m, h, payload); const to = [301, 302, 303, 307, 308].includes(r.status) ? r.headers.get('location') : null;
    if (!to) return { r, u, hops, dropped: [...dropped] };
    let next; try { next = new URL(Buffer.from(to, 'latin1').toString('utf8'), u); } catch { return { r, u, hops, dropped: [...dropped] }; }
    await r.body?.cancel?.().catch(() => {});
    if (!/^https?:$/.test(next.protocol)) throw httpError(502, `The server redirected to ${next.protocol} which is not http or https`);
    if (++hops > MAX_REDIRECTS) throw httpError(502, `Stopped after ${MAX_REDIRECTS} redirects. The site may be redirecting in a circle.`);
    await guardAddress(next);
    h = { ...h };
    if ((r.status === 303 && m !== 'HEAD') || ([301, 302].includes(r.status) && m === 'POST')) { if (m !== 'GET') { m = 'GET'; payload = undefined; for (const k of Object.keys(h)) if (/^content-/i.test(k)) delete h[k]; } }
    const upgrade = u.protocol === 'http:' && next.protocol === 'https:' && u.hostname === next.hostname && !u.port && !next.port;   // the same site, only safer
    if (next.origin !== u.origin && !upgrade) for (const k of Object.keys(h)) if (PRIVATE_HEADER.test(k) || secretName(k)) { delete h[k]; if (k.toLowerCase() !== 'host') dropped.add(k); }
    if (!next.hash) next.hash = u.hash;
    u = next;
  }
}

/** Text in the character set the server names (or the text itself does: XML prolog, HTML meta, byte order mark). Not UTF-8 and nothing named: read as Western European. */
export function decodeText(buf, ct = '') {
  const head = buf.subarray(0, 1024).toString('latin1');
  const named = /charset\s*=\s*["']?([\w:.-]+)/i.exec(ct)?.[1]; const bom = buf[0] === 0xff && buf[1] === 0xfe ? 'utf-16le' : buf[0] === 0xfe && buf[1] === 0xff ? 'utf-16be' : buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 'utf-8' : '';
  const inside = /^\s*<\?xml[^>]*?encoding\s*=\s*["']([\w:.-]+)/i.exec(head)?.[1] || (/html/i.test(ct) ? /<meta[^>]+charset\s*=\s*["']?([\w:.-]+)/i.exec(head)?.[1] : '');
  for (const label of [bom, named, inside]) if (label) { try { return new TextDecoder(label).decode(buf); } catch { /* unknown name: try the next */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf, { stream: true }); } catch { return new TextDecoder('windows-1252').decode(buf); }   // stream: a character cut at the end is not an error
}

const list = (v, what) => { if (v === undefined || v === null) return []; if (!Array.isArray(v)) throw httpError(400, `${what} must be a list`); return v; };
export const pairsOf = (v, what) => list(v, what).filter((p) => Array.isArray(p) && p[0] !== undefined && p[0] !== null && p[0] !== '').map((p) => [String(p[0]), String(p[1] ?? '')]);
const sentBytes = (p) => typeof p === 'string' ? Buffer.byteLength(p) : Buffer.isBuffer(p) ? p.length : 0;

/** Why a call got no answer, in words. */
export function reasonOf(e, u, timeoutMs) {
  const code = e.cause?.code || e.code;
  return e.name === 'AbortError' ? `Request timed out after ${timeoutMs} ms`
    : code === 'ECONNREFUSED' ? `Connection refused (${u.host})`
    : code === 'UND_ERR_SOCKET' && /other side closed|terminated/i.test(`${e.cause?.message} ${e.message}`) || code === 'ECONNRESET' ? 'The server closed the connection before the answer was complete'
    : /^HPE_/.test(String(code)) || /does not match the HTTP\/1\.1 protocol/.test(`${e.cause?.message} ${e.message}`) ? 'The answer is not valid HTTP. Check that this address and port really are a web server.'
    : code === 'EBLOCKED' ? PRIVATE_MSG
    : code === 'ENOTFOUND' ? `Could not resolve host ${u.hostname}`
    : /certificate|self.signed|SSL/i.test(String(e.cause?.message || code)) ? `TLS error: ${e.cause?.message || code}. Disable "Verify SSL" to continue.`
    : (e.cause?.message || e.message);
}

export const httpRouter = Router();

httpRouter.post('/send', async (req, res) => {
  const net0 = getNet(req.user.id), spec = { ...req.body }; // Settings → Network supplies every default a request leaves unset
  if (typeof spec.url === 'string' && /^mock:\/\//i.test(spec.url.trim())) { // mock://<public path> -> the real address of a mock on this machine or a peer
    spec.url = resolveMock(req.user, spec.url).url; const headers = pairsOf(spec.headers, 'headers');
    spec.headers = headers.some(([k]) => k.toLowerCase() === 'x-mock-caller') ? headers : [...headers, ['X-Mock-Caller', req.user.username]];
  }
  const ac = new AbortController(); res.on('close', () => { if (!res.writableEnded) ac.abort(); });
  const jar = (spec.cookies ?? net0.keepCookies) === true ? cookies.jarOf(req.user.id) : null;
  const out = await sendRequest(net0, spec, { ac, jar, onUsage: (u) => usage.recordOut(req.user.id, u) });
  if (jar?.changed) cookies.keep(req.user.id);
  res.json(out.answer); recorder.note(req.user.id, out.note);
});

/** One call, carried out: sign-in, body, redirects, cookies. Used by the app and by the terminal runner. Returns { answer, note }. */
export async function sendRequest(net0, spec, { ac = new AbortController(), jar = null, onUsage = () => {} } = {}) {
  let { method, url, headers, body, oauth1, sig } = spec; method ??= 'GET'; headers = pairsOf(headers, 'headers');
  if (body === undefined || body === null) body = { mode: 'none' }; if (typeof body !== 'object' || Array.isArray(body)) throw httpError(400, 'body must be an object with a mode');
  const timeoutMs = spec.timeoutMs ?? net0.timeoutMs, followRedirects = spec.followRedirects ?? net0.followRedirects, verifySsl = spec.verifySsl ?? net0.verifySsl;
  const maxBytes = net0.maxResponseMB * 1024 * 1024;
  let u;
  try { u = new URL(url); } catch { throw httpError(400, 'Invalid URL — include http:// or https://'); }
  if (!/^https?:$/.test(u.protocol)) throw httpError(400, 'Only http and https URLs are supported');
  await guardAddress(u);
  const m = String(method).toUpperCase();
  const h = {};
  if (net0.userAgent) h['User-Agent'] = net0.userAgent;
  for (const [k, v] of headers) if (k) h[k] = h[k] ? h[k] + ', ' + v : v;
  let payload;
  if (!['GET', 'HEAD'].includes(m)) {
    if (body.mode === 'raw') payload = typeof body.raw === 'string' ? body.raw : body.raw === undefined || body.raw === null ? '' : JSON.stringify(body.raw);
    else if (body.mode === 'urlencoded') {
      payload = new URLSearchParams(pairsOf(body.pairs, 'body.pairs')).toString();
      if (!Object.keys(h).some(k => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (body.mode === 'formdata') {
      const fd = new FormData();
      for (const p of list(body.parts, 'body.parts').filter((x) => x && typeof x === 'object')) {
        if (p.type === 'file') fd.append(p.key, new Blob([Buffer.from(String(p.base64 ?? ''), 'base64')]), String(p.fileName || 'file'));
        else fd.append(p.key, String(p.value ?? ''));
      }
      payload = fd;
      for (const k of Object.keys(h)) if (k.toLowerCase() === 'content-type') delete h[k];
    } else if (body.mode === 'binary') payload = Buffer.from(String(body.base64 ?? ''), 'base64');
  }

  if (oauth1 && typeof oauth1 === 'object') {
    const { params } = oauth1Sign({ method: m, url: u.href, bodyParams: body.mode === 'urlencoded' ? pairsOf(body.pairs, 'body.pairs') : [], o: oauth1 });
    if (oauth1.addTo === 'query') for (const [k, v] of params) u.searchParams.append(k, v);
    else h.Authorization = authorizationHeader(params, oauth1.realm);
  }

  // Server-side signing (needs the final URL and body): AWS SigV4 and JWT are applied now, Digest after the 401 challenge.
  const sigStr = (x) => (typeof x === 'string' ? x : '');
  if (sig && typeof sig === 'object') {
    try {
      if (sig.type === 'aws') {
        const raw = typeof payload === 'string' || Buffer.isBuffer(payload) ? payload : '';
        Object.assign(h, awsSign({ method: m, url: u.href, headers: h, payload: raw, unsignedPayload: payload instanceof FormData,
          accessKey: sigStr(sig.accessKey), secretKey: sigStr(sig.secretKey), sessionToken: sigStr(sig.sessionToken) || undefined, region: sigStr(sig.region) || 'us-east-1', service: sigStr(sig.service) }));
      } else if (sig.type === 'jwt') {
        let payloadObj; try { payloadObj = JSON.parse(sigStr(sig.payload) || '{}'); } catch { throw httpError(400, 'JWT payload is not valid JSON'); }
        const now = Math.floor(Date.now() / 1000);
        if (sig.autoIat) payloadObj.iat ??= now; if (Number(sig.expSeconds) > 0) payloadObj.exp ??= now + Number(sig.expSeconds);
        const token = jwtSign({ payload: payloadObj, secret: sigStr(sig.secret), alg: sigStr(sig.alg) || 'HS256', secretIsBase64: !!sig.secretIsBase64 });
        if (sig.addTo === 'query') u.searchParams.set(sigStr(sig.queryName) || 'token', token);
        else h[sigStr(sig.headerName) || 'Authorization'] = (sigStr(sig.prefix ?? 'Bearer') ? sigStr(sig.prefix ?? 'Bearer') + ' ' : '') + token;
      }
    } catch (e) { throw e.status ? e : httpError(400, e.message); }
  }

  const timer = setTimeout(() => ac.abort(), Math.min(Number(timeoutMs) || 30000, 300000));
  const t0 = performance.now();
  try {
    let sentCookies = [];
    const call = (to, mm, hh, data) => fetch(to, { method: mm, headers: hh, body: data, signal: ac.signal, redirect: 'manual', dispatcher: dispatcherFor(net0, verifySsl, to) });
    const send = async (to, mm, hh, data) => { // saved cookies go along and new ones are kept, for every step of a redirect
      if (!jar) return call(to, mm, hh, data); const add = jar.header(to, hh); if (add.names.length) sentCookies = [...new Set([...sentCookies, ...add.names])];
      const r = await call(to, mm, add.headers, data); jar.store(to, r.headers.getSetCookie()); return r;
    };
    const go = async (hh) => (followRedirects ? follow(send, u, m, hh, payload) : { r: await send(u, m, hh, payload), u, hops: 0, dropped: [] });
    let done = await go(h), r = done.r;
    if (sig?.type === 'digest' && r.status === 401 && done.u.origin === u.origin) {
      const ch = parseChallenge(r.headers.get('www-authenticate'));
      if (ch) {
        await r.body?.cancel?.().catch(() => {});
        const raw = typeof payload === 'string' ? payload : Buffer.isBuffer(payload) ? payload.toString('latin1') : '';
        done = await go({ ...h, Authorization: digestHeader({ challenge: ch, username: sigStr(sig.username), password: sigStr(sig.password), method: m, uri: u.pathname + u.search, body: raw }) }); r = done.r;
      }
    }
    const ttfb = performance.now() - t0;
    const chunks = []; let size = 0; let truncated = false;
    if (r.body) {
      for await (const c of r.body) {
        size += c.length;
        if (size > maxBytes) { truncated = true; break; }
        chunks.push(c);
      }
    }
    const buf = Buffer.concat(chunks);
    onUsage({ host: u.host, bytesSent: sentBytes(payload), bytesRecv: size, ok: r.status < 400 });
    const ct = r.headers.get('content-type') || '';
    const isText = looksText(ct, buf), text = isText ? decodeText(buf, ct) : undefined;
    const rh = [...r.headers].filter(([k]) => k !== 'set-cookie');
    for (const c of r.headers.getSetCookie?.() || []) rh.push(['set-cookie', c]);
    const answer = {
      status: r.status, statusText: r.statusText, url: done.u.href, redirected: done.hops > 0, notForwarded: done.dropped.length ? done.dropped : undefined,
      headers: rh, contentType: ct, size, truncated,
      timeMs: Math.round(performance.now() - t0), ttfbMs: Math.round(ttfb),
      isText,
      bodyText: text,
      bodyBase64: !isText ? buf.toString('base64') : undefined,
      cookiesSent: sentCookies.length ? sentCookies : undefined,
    };
    return { answer, note: { via: 'requests', method: m, url: u, headers: Object.entries(h), body: payload, status: r.status, ms: Math.round(performance.now() - t0), answer: { headers: rh, ct, text, size, isText, truncated } } };
  } catch (e) {
    if (e.status) { onUsage({ host: u.host, bytesSent: sentBytes(payload), bytesRecv: 0, ok: false }); throw e; }
    const msg = reasonOf(e, u, timeoutMs);
    onUsage({ host: u.host, bytesSent: sentBytes(payload), bytesRecv: 0, ok: false });
    throw httpError(502, msg);
  } finally { clearTimeout(timer); }
}

/* ---- saved cookies ---- */
httpRouter.get('/cookies', (req, res) => res.set('Cache-Control', 'no-store').json({ on: getNet(req.user.id).keepCookies === true, cookies: cookies.jarOf(req.user.id).list() }));
httpRouter.delete('/cookies', (req, res) => { const q = (k) => (typeof req.query[k] === 'string' ? req.query[k] : undefined); const n = cookies.jarOf(req.user.id).remove({ domain: q('domain'), path: q('path'), name: q('name') }); cookies.keep(req.user.id, true); res.json({ removed: n }); });
