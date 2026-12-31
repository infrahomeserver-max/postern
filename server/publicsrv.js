// The public mock listener: a second, small HTTP server on a fixed port that serves ONLY mocks (never the app or its API).
//   - loopback only until "Share on LAN" is switched on; remote callers must pass the gate (private range / allow-list) and
//     can only reach mocks that were explicitly marked shared
//   - GET /                      listing of shared mocks (HTML), GET /.well-known/postern   the same as JSON
//   - /<public path>/...         a mock's friendly address, /mock/<id>/...   the classic address
// Also here: machine-level settings, "my network" info, peers (other Posterns) and the Usage API.
import express, { Router } from 'express';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, PORT as APP_PORT, BLOCK_PRIVATE } from './config.js';
import { db, docs } from './db.js';
import { httpError } from './auth.js';
import { serveMock, rawBody, findByPath, calls, reachOf } from './mock.js';
import * as usage from './usage.js';
import * as mocktls from './mocktls.js';
import { brief as recordingOf } from './recorder.js';
import { parseNets, inNets, clientIp, isLoopback, isPrivateIp, isLocalOrPrivate, cleanPublicPath, normIp, macFor } from './netutil.js';

const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version; } catch { return ''; } })();
const FILE = path.join(DATA_DIR, 'public.json');
const DEFAULTS = { https: false, httpsPort: Number(process.env.POSTERN_MOCK_HTTPS_PORT) || 18443, port: Number(process.env.POSTERN_MOCK_PORT) || 18080, listen: true, shareOnLan: false, allowedNets: [], internetExposure: false, trustProxy: [], announce: false, discover: false, recordMac: false, internetKeep: false, rememberLevel: process.env.POSTERN_MOCK_REMEMBER === '1', publicHost: '', publicPort: 0, peers: [] };
const HOUR_MS = Number(process.env.POSTERN_INTERNET_UNIT_MS) > 0 ? Number(process.env.POSTERN_INTERNET_UNIT_MS) : 3_600_000; // overridable for tests only

/* ---------------- settings (machine-level, one JSON file) ---------------- */
function readFile() { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return { ...DEFAULTS }; } }
function writeFile(cfg) { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 }); fs.renameSync(tmp, FILE); }
const bool = (v) => v === true;
export function validateSettings(inp, cur = DEFAULTS) {
  if (!inp || typeof inp !== 'object' || Array.isArray(inp)) throw httpError(400, 'Settings must be an object');
  const port = inp.port === undefined ? cur.port : Number(inp.port);
  if (!Number.isInteger(port) || !(port === 80 || (port >= 1024 && port <= 65535))) throw httpError(400, 'Mock port must be 80 or between 1024 and 65535');
  if (port === APP_PORT) throw httpError(400, `Port ${port} is used by the app itself; pick another one`);
  const httpsPort = inp.httpsPort === undefined ? cur.httpsPort : Number(inp.httpsPort), useHttps = inp.https === undefined ? cur.https === true : bool(inp.https);
  if (!Number.isInteger(httpsPort) || !(httpsPort === 443 || (httpsPort >= 1024 && httpsPort <= 65535))) throw httpError(400, 'HTTPS port must be 443 or between 1024 and 65535');
  if (useHttps && (httpsPort === port || httpsPort === APP_PORT)) throw httpError(400, `Port ${httpsPort} is already used by ${httpsPort === port ? 'the mock server without HTTPS' : 'the app itself'}; pick another one for HTTPS`);
  const nets = parseNets(inp.allowedNets ?? cur.allowedNets); if (nets.error) throw httpError(400, nets.error);
  const trust = parseNets(inp.trustProxy ?? cur.trustProxy, { max: 10 }); if (trust.error) throw httpError(400, 'Trusted proxies: ' + trust.error);
  const out = { https: useHttps, httpsPort, port, listen: inp.listen === undefined ? cur.listen !== false : bool(inp.listen), shareOnLan: inp.shareOnLan === undefined ? cur.shareOnLan : bool(inp.shareOnLan), allowedNets: nets.list, internetExposure: inp.internetExposure === undefined ? cur.internetExposure : bool(inp.internetExposure),
    trustProxy: trust.list, announce: inp.announce === undefined ? cur.announce : bool(inp.announce), discover: inp.discover === undefined ? cur.discover : bool(inp.discover), recordMac: inp.recordMac === undefined ? cur.recordMac : bool(inp.recordMac), internetKeep: cur.internetKeep, rememberLevel: inp.rememberLevel === undefined ? cur.rememberLevel === true : bool(inp.rememberLevel), publicHost: inp.publicHost === undefined ? cur.publicHost : cleanHost(inp.publicHost), publicPort: inp.publicPort === undefined ? cur.publicPort : cleanPort(inp.publicPort), peers: cur.peers };
  if (out.internetExposure && !out.shareOnLan) throw httpError(400, 'Internet exposure needs Share on LAN to be on first');
  if (!out.listen && (out.shareOnLan || out.internetExposure)) throw httpError(400, 'The mock server is switched off. Turn it on first.');
  return out;
}
/** The name or IP people outside your network use to reach this computer (shown in the shareable address). Empty = not set. */
export function cleanHost(v) {
  const h = String(v ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return '';
  if (h.length > 253 || /[\s/\\@?#<>"'`]/.test(h) || h.includes('://')) throw httpError(400, 'Public address must be a plain host name or IP address (no http://, port or path)');
  if (net.isIP(h)) return h;
  if (h.includes(':')) throw httpError(400, 'Put the port in the Port box, not in the address');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(h)) throw httpError(400, 'That is not a valid host name or IP address');
  return h;
}
export function cleanPort(v) {
  if (v === '' || v === null || v === 0 || v === '0') return 0;
  const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 65535) throw httpError(400, 'Public port must be between 1 and 65535 (or empty to use the mock port)');
  return n;
}
export const publicBase = (c = cfg) => (c.publicHost ? `http://${net.isIPv6(c.publicHost) ? `[${c.publicHost}]` : c.publicHost}${(c.publicPort || c.port) === 80 ? '' : ':' + (c.publicPort || c.port)}` : null);

const IPDETECT = process.env.POSTERN_IPDETECT_URL || 'https://api.ipify.org';
/** Asks one public service for the address the internet sees. Only ever runs when the person asks for it. */
export async function detectPublicIp() {
  let r; try { r = await fetch(IPDETECT, { signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'text/plain' } }); } catch { throw httpError(502, 'Could not reach the lookup service. Check your internet connection, or type the address yourself.'); }
  if (!r.ok) throw httpError(502, 'The lookup service did not answer. Type the address yourself.');
  const t = (await r.text()).slice(0, 100).trim();
  if (!net.isIP(t)) throw httpError(502, 'The lookup service gave an unexpected answer. Type the address yourself.');
  return t;
}

function normalizePeerUrl(u) {
  if (BLOCK_PRIVATE) throw httpError(403, 'Peers are disabled on this server (private addresses are blocked)');
  let x; try { x = new URL(String(u).trim()); } catch { throw httpError(400, 'Not a valid address (use http://host:port)'); }
  if (!/^https?:$/.test(x.protocol)) throw httpError(400, 'Peer addresses must start with http:// or https://');
  if (x.username || x.password) throw httpError(400, 'Peer addresses cannot contain a user name or password');
  if (!x.hostname) throw httpError(400, 'Peer address has no host');
  return x.origin;
}

let cfg = readFile();
let compiled = compile(cfg);
function compile(c) { return { allow: parseNets(c.allowedNets).bl, allowAny: !c.allowedNets.length, trusted: c.trustProxy.length ? parseNets(c.trustProxy).bl : null }; }
export const getSettings = () => ({ ...cfg });
export const modeOf = (c = cfg) => (c.listen === false ? 'off' : !c.shareOnLan ? 'local' : c.internetExposure ? 'internet' : 'lan');
const MODES = { off: { listen: false, shareOnLan: false, internetExposure: false, announce: false }, local: { listen: true, shareOnLan: false, internetExposure: false, announce: false }, lan: { listen: true, shareOnLan: true, internetExposure: false }, internet: { listen: true, shareOnLan: true, internetExposure: true } };

/* ---------------- helpers ---------------- */
const adminId = () => { const r = db.prepare('SELECT MIN(id) AS id FROM users').get(); return r?.id == null ? null : Number(r.id); };
const machine = () => (String(os.hostname()).split('.')[0].replace(/[^\w-]/g, '').slice(0, 63) || 'postern');
const s = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, n);
export function lanAddresses() {
  const out = [];
  for (const [iface, list] of Object.entries(os.networkInterfaces())) for (const i of list || []) if ((i.family === 'IPv4' || i.family === 4) && !i.internal) out.push({ iface, ip: i.address, private: isPrivateIp(i.address) });
  return out;
}
let sharedCache = { at: 0, list: [] };
function sharedMocks() {
  if (Date.now() - sharedCache.at < 3000) return sharedCache.list;
  const list = [];
  for (const u of db.prepare('SELECT id, username FROM users').all()) {
    for (const m of docs.list(Number(u.id), 'mock')) {
      if (reachOf(m) === 'me' || m.enabled === false || !m.publicPath) continue;
      list.push({ name: s(m.name || m.publicPath, 60), system: s(m.system, 40), owner: u.username, path: m.publicPath, requireKey: !!m.requireKey, reach: reachOf(m), routes: (m.routes || []).length });
    }
  }
  list.sort((a, b) => a.owner.localeCompare(b.owner) || a.path.localeCompare(b.path));
  sharedCache = { at: Date.now(), list }; return list;
}
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- the listener ---------------- */
const ipRate = new Map();
setInterval(() => { const sec = Math.floor(Date.now() / 1000); for (const [k, v] of ipRate) if (v.sec < sec - 5) ipRate.delete(k); }, 30_000).unref();

function gate(req, res, next) {
  const ip = clientIp(req, compiled.trusted); req.mockIp = ip;
  let scope = null;
  if (isLoopback(ip)) scope = 'local';
  else if (cfg.shareOnLan) {
    const listed = compiled.allowAny || inNets(compiled.allow, ip);
    if (isPrivateIp(ip)) { if (listed) scope = 'lan'; }
    else if (cfg.internetExposure && listed) scope = 'internet';
  }
  if (!scope) { blocked.push(Date.now()); if (blocked.length > 200) blocked.shift(); const a = adminId(); if (a) usage.recordBlocked(a); return res.status(403).type('json').send('{"error":"Not allowed from this address"}'); }
  req.mockScope = scope;
  const sec = Math.floor(Date.now() / 1000); const r = ipRate.get(ip) || { sec, n: 0 };
  if (r.sec !== sec) { r.sec = sec; r.n = 0; } r.n++; ipRate.set(ip, r); if (ipRate.size > 20000) ipRate.clear();
  if (r.n > 300) return res.status(429).type('json').send('{"error":"Too many requests from this address"}');
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  // Device address only for callers on this network segment that connected to us directly (not via a proxy), and only if switched on.
  if (cfg.recordMac && scope === 'lan' && ip === normIp(req.socket.remoteAddress)) return macFor(ip).then((m) => { req.mockMac = m; }, () => {}).finally(next);
  next();
}
const wellKnown = () => ({ app: 'postern', version: VERSION, name: machine(), port: cfg.port, mocks: sharedMocks() });

function buildApp() {
  const app = express(); app.disable('x-powered-by'); app.set('etag', false);
  app.use(gate);
  app.get('/.well-known/postern', (_req, res) => res.set('Cache-Control', 'no-store').json(wellKnown()));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/', (req, res) => {
    const list = sharedMocks(); const host = esc(req.headers.host || `${machine()}:${cfg.port}`);
    const byOwner = new Map(); for (const m of list) (byOwner.get(m.owner) || byOwner.set(m.owner, []).get(m.owner)).push(m);
    const body = byOwner.size ? [...byOwner].map(([o, ms]) => `<h2>${esc(o)}</h2>` + ms.map(m => `<div class="r"><b>${esc(m.name)}</b>${m.system ? ` <span class="c">${esc(m.system)}</span>` : ''}${m.requireKey ? ' <span class="c">key required</span>' : ''}<br><code>${req.protocol}://${host}/${esc(m.path)}</code></div>`).join('')).join('') : '<p>No shared mocks on this machine.</p>';
    res.set({ 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': 'no-store' }).type('html').send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Postern mocks on ${esc(machine())}</title><style>body{font:15px system-ui,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;color:#222}h1{font-size:20px}h2{font-size:16px;margin:1.4rem 0 .4rem}.r{padding:8px 0;border-top:1px solid #ddd}code{font-size:13px;word-break:break-all}.c{font-size:12px;background:#eee;border-radius:4px;padding:1px 6px;margin-left:4px}@media(prefers-color-scheme:dark){body{background:#151515;color:#ddd}.r{border-color:#333}.c{background:#333}}</style><h1>Postern mocks on ${esc(machine())}</h1>${body}`);
  });
  app.all(['/mock/:id', '/mock/:id/*rest'], rawBody, (req, res) => serveMock(req, res, { id: req.params.id, rest: req.params.rest, ip: req.mockIp, scope: req.mockScope, mac: req.mockMac }));
  app.all('/*path', rawBody, (req, res) => {
    const segs = req.path.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    const hit = segs.length ? findByPath(segs) : null;
    if (!hit) return res.status(404).json({ error: 'Not found' });
    // Friendly addresses are only ever served for shared mocks (the classic /mock/<id> address stays open to the local machine).
    return serveMock(req, res, { id: hit.id, rest: hit.rest, ip: req.mockIp, scope: req.mockScope === 'local' ? 'lan' : req.mockScope, quiet: true, mac: req.mockMac });
  });
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => { const st = err.type === 'entity.too.large' ? 413 : err.status || 400; if (!res.headersSent) res.status(st).json({ error: st === 413 ? 'Payload too large' : 'Bad request' }); else res.destroy(); });
  return app;
}
let srv = null; let status = { listening: false, host: null, port: null, error: null };
function listen(c, tlsPair) {
  return new Promise((resolve, reject) => {
    const server = tlsPair ? https.createServer({ maxHeaderSize: 16384, cert: tlsPair.cert, key: tlsPair.key, minVersion: 'TLSv1.2' }, buildApp()) : http.createServer({ maxHeaderSize: 16384 }, buildApp());
    server.headersTimeout = 15_000; server.requestTimeout = 30_000; server.keepAliveTimeout = 5_000; server.maxConnections = 1000;
    const host = c.shareOnLan ? '0.0.0.0' : '127.0.0.1';
    server.once('error', reject);
    server.listen(tlsPair ? c.httpsPort : c.port, host, () => { server.off('error', reject); server.on('error', (e) => console.error('mock listener:', e.message)); resolve({ server, host }); });
  });
}
/* ---- the same mocks over https, on a second port. It follows the first listener: on when that is on, for the same callers. ---- */
let srvTls = null; let tlsStatus = { listening: false, port: null, error: null }; let tlsKey = '';
/** The names people reach this computer by: they go into the certificate. */
const certNames = () => [...new Set(['localhost', machine().toLowerCase(), machine().toLowerCase() + '.local', ...(cfg.publicHost ? [cfg.publicHost] : []), '127.0.0.1', '::1', ...lanAddresses().map((a) => a.ip)])].filter((n) => net.isIP(n) || /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(n));
async function syncTls(force = false) {
  const want = cfg.https === true && cfg.listen !== false && status.listening; const key = want ? `${status.host}:${cfg.httpsPort}` : '';
  if (!force && key === tlsKey && (!want || tlsStatus.listening)) return;
  await closeServer(srvTls); srvTls = null; tlsKey = key; tlsStatus = { listening: false, port: cfg.httpsPort, error: null }; if (!want) return;
  try { srvTls = (await listen(cfg, mocktls.pair(certNames()))).server; tlsStatus = { listening: true, port: cfg.httpsPort, error: null }; console.log(`Mock listener on https://${status.host}:${cfg.httpsPort}`); }
  catch (e) { tlsStatus.error = niceErr(e); console.error('Mock listener (https) could not start:', tlsStatus.error); }
}
/** For the request sender: Postern trusts its own mock certificate at its own addresses, and only there. */
export const ownCertFor = (u) => (tlsStatus.listening && u.protocol === 'https:' && Number(u.port || 443) === tlsStatus.port && own().has(u.hostname.replace(/^\[|\]$/g, '').toLowerCase()) ? mocktls.describe()?.pem : null);
const tlsInfo = () => ({ on: cfg.https === true, ...tlsStatus, cert: mocktls.describe() });
const closeServer = (server) => new Promise((r) => { if (!server) return r(); server.close(() => r()); server.closeAllConnections?.(); setTimeout(r, 1000).unref(); });
const niceErr = (e) => e.code === 'EADDRINUSE' ? 'That port is already in use by another program' : e.code === 'EACCES' ? 'Not allowed to use that port (ports below 1024 need extra rights)' : e.message;

export async function startPublic() {
  if (cfg.rememberLevel !== true && (cfg.listen !== false || cfg.shareOnLan || cfg.internetExposure)) { // unless you asked it to remember, every start begins at "Nobody"
    cfg = { ...cfg, listen: false, shareOnLan: false, internetExposure: false, internetKeep: false, announce: false }; compiled = compile(cfg); writeFile(cfg); console.log('Mock sharing starts switched off (Settings → Mock sharing: "Remember the sharing level when Postern restarts" keeps it).');
  }
  if (cfg.internetExposure && !cfg.internetKeep) { cfg = { ...cfg, internetExposure: false }; compiled = compile(cfg); writeFile(cfg); console.log('Internet access was switched off at startup (it only lasts until Postern quits unless you chose to keep it).'); }
  if (cfg.listen === false) { status = { listening: false, host: null, port: cfg.port, error: null }; console.log('Mock server is switched off (Settings → Mock sharing).'); await applyMdns().catch(() => {}); schedulePeers(); return; }
  try { const { host, server } = await listen(cfg); srv = server; status = { listening: true, host, port: cfg.port, error: null }; console.log(`Mock listener on http://${host}:${cfg.port}`); }
  catch (e) { status = { listening: false, host: null, port: cfg.port, error: niceErr(e) }; console.error('Mock listener could not start:', status.error); }
  await syncTls(); await applyMdns().catch(() => {}); schedulePeers();
}
export async function stopPublic() { await closeServer(srvTls); srvTls = null; await closeServer(srv); srv = null; await stopMdns(); clearInterval(peerTimer); }

/** Admin applies new settings. The old listener keeps running until the new one is really up; on failure nothing changes. */
/* ---- internet exposure is time-limited unless the owner asks to keep it: 1 hour (default), 8 hours, or until switched off ---- */
let internetUntil = null, internetTimer = null, lastExpired = 0;
const disarmInternet = () => { clearTimeout(internetTimer); internetTimer = null; internetUntil = null; };
function armInternet(hours) {
  disarmInternet(); if (!hours) return;
  internetUntil = Date.now() + hours * HOUR_MS;
  internetTimer = setTimeout(() => { lastExpired = Date.now(); applySettings({ internetExposure: false }).catch(() => {}); }, hours * HOUR_MS); internetTimer.unref();
}
function parseHours(h) {
  if (h === undefined || h === null) return 1;
  if (h !== 0 && h !== 1 && h !== 8) throw httpError(400, 'hours must be 1, 8 or 0 (until switched off)');
  return h;
}
export async function applySettings(inp) {
  const next = validateSettings(inp, cfg);
  const turningOn = next.internetExposure && !cfg.internetExposure; const hours = turningOn ? parseHours(inp?.hours) : null;
  const wantListen = next.listen !== false;
  const same = next.port === cfg.port && next.shareOnLan === cfg.shareOnLan && wantListen === (cfg.listen !== false) && (!wantListen || status.listening);
  if (!same) {
    const old = srv; const before = status;
    if (!wantListen) { srv = null; await closeServer(old); status = { listening: false, host: null, port: next.port, error: null }; }
    else if (!old) { // coming from Off, or the listener never came up
      try { const f = await listen(next); srv = f.server; status = { listening: true, host: f.host, port: next.port, error: null }; }
      catch (e) { status = before; throw httpError(409, niceErr(e)); }
    } else if (status.port === next.port) { // same port, different bind address: the old socket must go first
      await closeServer(old); srv = null;
      try { const f = await listen(next); srv = f.server; status = { listening: true, host: f.host, port: next.port, error: null }; }
      catch (e) { try { const f = await listen(cfg); srv = f.server; status = { listening: true, host: f.host, port: cfg.port, error: null }; } catch { status = { listening: false, host: null, port: cfg.port, error: niceErr(e) }; } throw httpError(409, niceErr(e)); }
    } else {
      let fresh; try { fresh = await listen(next); } catch (e) { throw httpError(409, niceErr(e)); }
      srv = fresh.server; status = { listening: true, host: fresh.host, port: next.port, error: null }; await closeServer(old);
    }
  }
  if (!next.internetExposure) { next.internetKeep = false; disarmInternet(); }
  else if (turningOn) { next.internetKeep = hours === 0; armInternet(hours); }
  cfg = next; compiled = compile(cfg); writeFile(cfg); sharedCache.at = 0; await syncTls();
  await applyMdns().catch(() => {}); schedulePeers();
  return { settings: getSettings(), status };
}

/* ---------------- peers: other Posterns on the network ---------------- */
const peerState = new Map();   // origin -> { ok, ms, error, at, data }
const found = new Map();       // origin -> { name, at }  (mDNS)
let peerTimer = null;
const own = () => new Set(['127.0.0.1', 'localhost', '::1', ...lanAddresses().map(a => a.ip), machine().toLowerCase() + '.local']);
const isSelf = (origin) => { try { const u = new URL(origin); return Number(u.port || 80) === cfg.port && own().has(u.hostname.replace(/^\[|\]$/g, '').toLowerCase()); } catch { return false; } };

function sanitizePeer(d) {
  if (!d || d.app !== 'postern' || !Array.isArray(d.mocks)) throw new Error('Not a Postern mock server');
  const mocks = [];
  for (const m of d.mocks.slice(0, 300)) { let p; try { p = cleanPublicPath(m?.path); } catch { continue; } if (p) mocks.push({ name: s(m.name, 60), system: s(m.system, 40), owner: s(m.owner, 32), path: p, requireKey: !!m.requireKey }); }
  return { name: s(d.name, 60), version: s(d.version, 20), port: Number(d.port) || null, mocks };
}
export async function fetchPeer(origin) {
  const t0 = Date.now();
  try {
    const r = await fetch(origin + '/.well-known/postern', { redirect: 'manual', signal: AbortSignal.timeout(3000), headers: { accept: 'application/json' } });
    if (r.status !== 200) throw new Error(r.status === 403 ? 'That machine refused this address (its allow-list)' : `Unexpected answer (${r.status})`);
    const chunks = []; let size = 0;
    for await (const c of r.body) { size += c.length; if (size > 262144) throw new Error('Answer too large'); chunks.push(c); }
    const data = sanitizePeer(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    return { ok: true, ms: Date.now() - t0, at: Date.now(), data };
  } catch (e) {
    const code = e.cause?.code || e.code; const msg = e.name === 'TimeoutError' ? 'No answer within 3 seconds' : code === 'ECONNREFUSED' ? 'Connection refused (is Share on LAN on there?)' : code === 'ENOTFOUND' ? 'Name not found' : String(e.message || e).slice(0, 120);
    return { ok: false, ms: Date.now() - t0, at: Date.now(), error: msg };
  }
}
export async function refreshPeers() {
  if (BLOCK_PRIVATE) return;
  const origins = new Set([...cfg.peers.map(p => p.url), ...found.keys()]); origins.delete(undefined);
  const list = [...origins].filter(o => !isSelf(o)).slice(0, 40);
  await Promise.all(list.map(async (o) => { peerState.set(o, await fetchPeer(o)); }));
  for (const k of [...peerState.keys()]) if (!origins.has(k)) peerState.delete(k);
}
function schedulePeers() {
  clearInterval(peerTimer); peerTimer = null;
  if (!cfg.peers.length && !cfg.discover) return;
  refreshPeers().catch(() => {}); peerTimer = setInterval(() => refreshPeers().catch(() => {}), 60_000); peerTimer.unref();
}
export function peerList() {
  const rows = [];
  for (const p of cfg.peers) rows.push({ url: p.url, source: 'manual', ...(peerState.get(p.url) || { ok: null }) });
  for (const [o, f] of found) if (!cfg.peers.some(p => p.url === o) && !isSelf(o)) rows.push({ url: o, source: 'discovered', ...(peerState.get(o) || { ok: null }), name: f.name });
  return rows;
}

/* ---------------- mDNS (optional): announce this machine and find others ---------------- */
let bonjour = null, browser = null, mdnsError = null;
async function stopMdns() { try { browser?.stop?.(); } catch { /* ignore */ } try { await new Promise(r => { if (!bonjour) return r(); bonjour.unpublishAll(() => { try { bonjour.destroy(); } catch { /* ignore */ } r(); }); setTimeout(r, 800).unref(); }); } catch { /* ignore */ } bonjour = null; browser = null; found.clear(); }
async function applyMdns() {
  await stopMdns(); mdnsError = null;
  if (!(cfg.announce && cfg.shareOnLan) && !cfg.discover) return;
  try {
    const { Bonjour } = await import('bonjour-service');
    bonjour = new Bonjour();
    if (cfg.announce && cfg.shareOnLan) bonjour.publish({ name: `Postern on ${machine()}`.slice(0, 63), type: 'postern-mock', protocol: 'tcp', port: cfg.port, txt: { v: '1' } });
    if (cfg.discover) {
      browser = bonjour.find({ type: 'postern-mock', protocol: 'tcp' });
      const key = (sv) => { const addr = (sv.addresses || []).find(a => /^\d+\.\d+\.\d+\.\d+$/.test(a) && isLocalOrPrivate(a)); const port = Number(sv.port); return addr && Number.isInteger(port) && port >= 80 && port <= 65535 ? `http://${addr}:${port}` : null; };
      browser.on('up', (sv) => { const k = key(sv); if (k && !isSelf(k)) { found.set(k, { name: s(sv.name, 60), at: Date.now() }); if (found.size > 60) found.delete(found.keys().next().value); refreshPeers().catch(() => {}); } });
      browser.on('down', (sv) => { const k = key(sv); if (k) found.delete(k); });
    }
  } catch (e) { mdnsError = String(e.message || e).slice(0, 120); }
}

/* ---------------- mock:// addresses (used by the request sender) ---------------- */
/** mock://<public path>[/sub][?query]  or  mock://<machine>@<public path>...  ->  a real URL for the signed-in user. */
export function resolveMock(user, raw) {
  if (!status.listening) throw httpError(503, cfg.listen === false ? 'The mock server is switched off. Turn it on under Who can connect.' : 'The mock listener is not running' + (status.error ? ': ' + status.error : ''));
  const m = /^mock:\/\/([^?#]*)(\?[^#]*)?$/i.exec(String(raw).trim()); if (!m) throw httpError(400, 'Bad mock:// address');
  let rest = m[1]; let want = null;
  const at = rest.indexOf('@'); const slash = rest.indexOf('/');
  if (at >= 0 && (slash < 0 || at < slash)) { want = rest.slice(0, at).toLowerCase(); rest = rest.slice(at + 1); }
  const segs = rest.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  if (!segs.length) throw httpError(400, 'mock:// needs a public path, for example mock://acme/mock/orders');
  const q = m[2] || '';
  const enc = (a) => a.map(encodeURIComponent).join('/');
  const here = machine().toLowerCase();
  const hit = findByPath(segs);
  if (hit && (!want || want === here || want === 'local' || want === 'localhost')) {
    if (hit.uid === user.id) return { url: `http://127.0.0.1:${cfg.port}/mock/${hit.id}${hit.rest.length ? '/' + enc(hit.rest) : ''}${q}`, via: 'local' };
    const doc = docs.get(hit.uid, 'mock', hit.id);
    if (doc && reachOf(doc) !== 'me' && doc.enabled !== false) return { url: `http://127.0.0.1:${cfg.port}/${enc(segs)}${q}`, via: 'local' };
  }
  const cands = [];
  for (const p of peerList()) {
    if (!p.ok || !p.data) continue;
    const pname = (p.data.name || '').toLowerCase();
    if (want && want !== pname) continue;
    for (let k = Math.min(segs.length, 6); k >= 1; k--) {
      const pp = segs.slice(0, k).join('/').toLowerCase();
      if (p.data.mocks.some(x => x.path === pp)) { cands.push({ p, k }); break; }
    }
  }
  if (cands.length > 1) throw httpError(409, `That address exists on ${cands.map(c => c.p.data.name || c.p.url).join(', ')}. Say which with mock://<machine>@${segs.join('/')}`);
  if (cands.length === 1) { const { p } = cands[0]; return { url: `${p.url}/${enc(segs)}${q}`, via: p.data.name || p.url }; }
  throw httpError(404, `No shared mock found for "${segs.join('/')}"${want ? ' on ' + want : ''}. Check Mocks → On the network.`);
}

/* ---------------- HTTP API for the app (signed in) ---------------- */
export const publicApi = Router();
const mustAdmin = (req) => { if (req.user.id !== adminId()) throw httpError(403, 'Only the first account on this machine can change sharing settings'); };
publicApi.get('/settings', (req, res) => res.json({ tls: tlsInfo(), mode: modeOf(), internetUntil, settings: getSettings(), status, isAdmin: req.user.id === adminId(), mdnsError, defaults: DEFAULTS, appPort: APP_PORT }));
publicApi.put('/settings', async (req, res) => { mustAdmin(req); const r = await applySettings(req.noBody ? undefined : req.body); res.json({ ...r, tls: tlsInfo(), mode: modeOf(), internetUntil, isAdmin: true, mdnsError }); });
publicApi.post('/tls/renew', async (req, res) => { mustAdmin(req); mocktls.renew(certNames()); await syncTls(true); res.json({ tls: tlsInfo() }); });
publicApi.put('/tls/own', async (req, res) => { mustAdmin(req); mocktls.useOwn(req.body); await syncTls(true); res.json({ tls: tlsInfo() }); });
/* ---- live activity for the status indicator (counts only; callers' names only for your own mocks, or all for the admin) ---- */
const ring = [], blocked = [];
calls.on('call', (e) => { if (e.scope === 'app' || isLoopback(e.ip)) return; ring.push(e); if (ring.length > 300) ring.shift(); });
publicApi.get('/activity', (req, res) => {
  const uid = req.user.id, admin = uid === adminId(), since = Date.now() - 300_000;
  const mine = docs.list(uid, 'mock'); const mode = modeOf();
  const eligible = mine.filter((m) => reachOf(m) !== 'me' && m.enabled !== false && m.publicPath);
  const hasKey = (m) => (Array.isArray(m.keys) ? m.keys.length : 0) + (m.key ? 1 : 0) > 0 && m.requireKey === true;
  const exposed = mode === 'internet' ? eligible.filter((m) => hasKey(m) && reachOf(m) === 'internet').length : mode === 'lan' ? eligible.length : 0;
  const recent = ring.filter((e) => e.t >= since && (admin || e.uid === uid));
  const last = recent[recent.length - 1];
  res.json({
    recording: recordingOf(uid), mode, listening: status.listening, port: status.port, host: status.host, error: status.error, internetUntil, expiredAt: lastExpired || null, isAdmin: admin,
    shared: eligible.length, exposed, unkeyed: mode === 'internet' ? eligible.filter((m) => reachOf(m) === 'internet').length - eligible.filter((m) => reachOf(m) === 'internet' && hasKey(m)).length : 0,
    recent: { calls: recent.length, callers: new Set(recent.map((e) => e.caller || e.ip)).size, blocked: admin ? blocked.filter((t) => t >= since).length : 0,
      last: last ? { t: last.t, ip: last.ip, caller: last.caller, scope: last.scope } : null },
    callers: [...new Set(recent.map((e) => e.caller || e.ip))].slice(0, 20),
  });
});
/** One switch for who may connect: this computer only, the local network, or the internet. */
publicApi.put('/mode', async (req, res) => {
  mustAdmin(req); const m = req.body?.mode;
  if (typeof m !== 'string' || !Object.hasOwn(MODES, m)) throw httpError(400, 'mode must be off, local, lan or internet');
  let r = await applySettings(m === 'internet' ? { ...MODES[m], hours: req.body.hours } : MODES[m]);
  let detected = null;
  if (m === 'internet' && req.body.detectAddress === true && !cfg.publicHost) { // the person ticked the box: look up the public address once
    try { const ip = await detectPublicIp(); if (!isPrivateIp(ip) && !isLoopback(ip)) { r = await applySettings({ publicHost: ip }); detected = ip; } } catch { /* optional; the address can be typed in later */ }
  }
  res.json({ ...r, mode: modeOf(), internetUntil, isAdmin: true, mdnsError, detected });
});
publicApi.get('/info', (req, res) => {
  const addrs = lanAddresses(); const host = machine();
  res.json({ httpsPort: tlsStatus.listening ? tlsStatus.port : null, machine: host, mdnsName: /^[a-z0-9-]+$/i.test(host) ? host.toLowerCase() + '.local' : null, addresses: addrs, port: cfg.port, status, mode: modeOf(), internetUntil, isAdmin: req.user.id === adminId(), shareOnLan: cfg.shareOnLan, announce: cfg.announce && cfg.shareOnLan, sharedCount: sharedMocks().length, publicHost: cfg.publicHost, publicPort: cfg.publicPort, publicBase: publicBase(), rememberLevel: cfg.rememberLevel === true, version: VERSION });
});
publicApi.post('/detect-ip', async (req, res) => {
  mustAdmin(req); const ip = await detectPublicIp();
  const shared = !isPrivateIp(ip) && !isLoopback(ip);
  res.json({ ip, source: new URL(IPDETECT).host, usable: shared });
});
publicApi.post('/test', async (_req, res) => {
  const targets = [{ label: 'This computer', ip: '127.0.0.1' }, ...lanAddresses().map(a => ({ label: a.iface, ip: a.ip }))];
  res.json({ results: await Promise.all(targets.map(async (t) => { const r = await fetchPeer(`http://${t.ip}:${cfg.port}`); return { ...t, ok: r.ok, ms: r.ms, error: r.error }; })) });
});
publicApi.get('/peers', (_req, res) => res.json({ peers: peerList(), discover: cfg.discover }));
publicApi.put('/peers', (req, res) => {
  mustAdmin(req); const list = req.body?.peers; if (!Array.isArray(list) || list.length > 30) throw httpError(400, 'peers must be a list (max 30)');
  const urls = [...new Set(list.map(u => normalizePeerUrl(typeof u === 'string' ? u : u?.url)))];
  cfg = { ...cfg, peers: urls.map(url => ({ url })) }; writeFile(cfg); schedulePeers(); res.json({ peers: peerList() });
});
publicApi.post('/peers/check', async (req, res) => { const o = normalizePeerUrl(req.body?.url); const r = await fetchPeer(o); res.json({ url: o, ok: r.ok, ms: r.ms, error: r.error, mocks: r.data?.mocks?.length ?? null, name: r.data?.name }); });
publicApi.post('/peers/refresh', async (_req, res) => { await refreshPeers(); res.json({ peers: peerList() }); });
publicApi.get('/shared', (req, res) => {
  const mine = [];
  for (const m of docs.list(req.user.id, 'mock')) if (m.publicPath) mine.push({ name: s(m.name || m.publicPath, 60), system: s(m.system, 40), owner: req.user.username, path: m.publicPath, shared: reachOf(m) !== 'me', reach: reachOf(m), requireKey: !!m.requireKey });
  res.json({ machine: machine(), port: cfg.port, shareOnLan: cfg.shareOnLan, local: mine, others: sharedMocks().filter(x => x.owner !== req.user.username), peers: peerList().filter(p => p.ok && p.data) });
});

export const usageApi = Router();
usageApi.get('/', (req, res) => {
  const out = usage.summary(req.user.id, req.query.days);
  const names = new Map(docs.list(req.user.id, 'mock').map(m => [m.id, m.name || m.id]));
  out.byMock = out.byMock.map(r => ({ ...r, name: names.get(r.key) || (r.key === 'other' ? 'Other' : 'Deleted mock') }));
  res.json(out);
});
usageApi.delete('/', (req, res) => { usage.clear(req.user.id); res.json({ ok: true }); });
usageApi.put('/keep', (req, res) => { usage.setKeep(req.user.id, req.body?.keep !== false); res.json({ keep: usage.keepsUsage(req.user.id) }); });
export const _test = { gate, compile, buildApp, sanitizePeer, normalizePeerUrl, peerState, found, setCfg: (c) => { cfg = { ...cfg, ...c }; compiled = compile(cfg); } };
