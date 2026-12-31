// WebSocket connections made for the Requests screen. The page itself may only talk to Postern, so Postern opens the connection and the page asks for what is new.
import { Router } from 'express';
import crypto from 'node:crypto';
import { WebSocket, Agent, ProxyAgent } from 'undici';
import { httpError } from './auth.js';
import { getNet, proxyFor } from './netconf.js';
import { guardAddress, pairsOf, tlsOptionsFor, safeLookup } from './http.js';
import * as cookies from './cookies.js';

const MAX_OPEN = 20, KEEP = 1000, KEEP_CHARS = 10_000_000, SHOW = 1_000_000, IDLE_MS = Number(process.env.POSTERN_WS_IDLE_MS) || 120_000, WAIT_MS = 20_000;
const conns = new Map();   // id -> connection
const mine = (req) => { const c = conns.get(req.params.id); if (!c || c.uid !== req.user.id) throw httpError(404, 'This connection is closed'); c.seen = Date.now(); return c; };
function push(c, e) {
  const chars = (e.text ?? e.base64 ?? '').length; c.events.push({ n: ++c.n, t: Date.now(), ...e }); c.chars += chars;
  while (c.events.length > KEEP || (c.chars > KEEP_CHARS && c.events.length > 1)) { const old = c.events.shift(); c.chars -= (old.text ?? old.base64 ?? '').length; }
  for (const w of c.waiting.splice(0)) w();
}
const shown = (data) => { if (typeof data === 'string') return { text: data.slice(0, SHOW), size: Buffer.byteLength(data), cut: data.length > SHOW || undefined }; const b = Buffer.from(data); return { base64: b.subarray(0, SHOW).toString('base64'), size: b.length, cut: b.length > SHOW || undefined }; };
function end(c) { if (c.agent) { c.agent.destroy().catch(() => {}); c.agent = null; } }
setInterval(() => { const now = Date.now(); for (const [id, c] of conns) if (now - c.seen > IDLE_MS) { try { c.ws.close(); } catch { /* closed */ } end(c); conns.delete(id); } }, Math.min(IDLE_MS / 4, 15_000)).unref();   // nobody is looking any more

export const wsRouter = Router();
wsRouter.post('/', async (req, res) => {
  const b = req.body || {}; const net0 = getNet(req.user.id); let u; try { u = new URL(String(b.url ?? '').replace(/^http/i, 'ws')); } catch { throw httpError(400, 'Invalid address. A WebSocket address starts with ws:// or wss://'); }
  if (!/^wss?:$/.test(u.protocol)) throw httpError(400, 'A WebSocket address starts with ws:// or wss://'); u.hash = '';
  if ([...conns.values()].filter((c) => c.uid === req.user.id).length >= MAX_OPEN) throw httpError(429, `At most ${MAX_OPEN} WebSockets can be open at once`);
  await guardAddress(u); const asHttp = new URL(u.href.replace(/^ws/, 'http')); let headers = {};
  for (const [k, v] of pairsOf(b.headers, 'headers')) if (!/^(connection|upgrade|host|content-length|transfer-encoding|sec-websocket-(key|version|extensions|protocol))$/i.test(k)) headers[k] = v;
  if (net0.userAgent && !Object.keys(headers).some((k) => /^user-agent$/i.test(k))) headers['User-Agent'] = net0.userAgent; if ((b.cookies ?? net0.keepCookies) === true) headers = cookies.jarOf(req.user.id).header(asHttp, headers).headers;
  const protocols = String(b.protocols ?? '').split(',').map((s) => s.trim()).filter(Boolean); if (protocols.some((p) => !/^[\w!#$%&'*+.^`|~-]{1,100}$/.test(p)) || new Set(protocols).size !== protocols.length) throw httpError(400, 'Subprotocols are words separated by commas, each one once');
  const verify = b.verifySsl ?? net0.verifySsl, tls = tlsOptionsFor(net0, verify, asHttp), proxy = proxyFor(net0, asHttp); const ms = Math.min(Number(b.timeoutMs) || net0.timeoutMs, 60_000);
  const agent = proxy ? new ProxyAgent({ uri: proxy.url, token: proxy.user ? 'Basic ' + Buffer.from(`${proxy.user}:${proxy.pass || ''}`).toString('base64') : undefined, requestTls: tls, allowH2: false }) : new Agent({ allowH2: false, connect: { timeout: ms, lookup: safeLookup, ...tls } });
  const c = { uid: req.user.id, events: [], chars: 0, n: 0, waiting: [], seen: Date.now(), state: 'connecting', agent };
  try { c.ws = new WebSocket(u.href, { protocols, headers, dispatcher: agent }); } catch (e) { end(c); throw httpError(400, e.message); } c.ws.binaryType = 'arraybuffer';
  const why = (e) => { let x = e?.error || e; while (x?.cause) x = x.cause; const m = String(x?.message || e?.message || ''); return x?.code === 'ECONNREFUSED' ? `Connection refused (${u.host})` : x?.code === 'ENOTFOUND' ? `Could not resolve host ${u.hostname}` : x?.code === 'EBLOCKED' ? m : /certificate|self.signed/i.test(m) ? `TLS error: ${m}. Set Verify SSL to No to continue.` : /101|network error|handshake/i.test(m) || !m ? 'The server did not accept a WebSocket at this address' : m; };
  await new Promise((ok, no) => {
    const t = setTimeout(() => { no(httpError(502, `No answer within ${Math.round(ms / 1000)} seconds`)); try { c.ws.close(); } catch { /* not open yet */ } end(c); }, ms); res.on('close', () => { if (c.state === 'connecting') { clearTimeout(t); c.state = 'closed'; end(c); no(httpError(499, 'Cancelled')); } });
    c.ws.onopen = () => { clearTimeout(t); if (c.state === 'closed') { try { c.ws.close(); } catch { /* gone */ } end(c); return; } c.state = 'open'; ok(); };
    c.ws.onerror = (e) => { clearTimeout(t); if (c.state === 'connecting') { c.state = 'closed'; end(c); no(httpError(502, why(e))); } else if (c.state === 'open') push(c, { dir: 'info', text: 'Error: ' + why(e) }); };
    c.ws.onmessage = (e) => push(c, { dir: 'in', ...shown(e.data) });
    c.ws.onclose = (e) => { clearTimeout(t); const was = c.state; c.state = 'closed'; end(c); if (was === 'open') push(c, { dir: 'info', closed: true, code: e.code, text: `Closed${e.code === 1000 || e.code === 1005 ? '' : ` (${e.code}${e.code === 1006 ? ', connection lost' : ''})`}${e.reason ? ': ' + e.reason : ''}` }); else if (was === 'connecting') no(httpError(502, 'The server did not accept a WebSocket at this address')); };
  });
  const id = crypto.randomBytes(16).toString('base64url'); conns.set(id, c); push(c, { dir: 'info', text: `Connected to ${u.origin.replace(/^http/, 'ws') === 'null' ? u.host : u.protocol + '//' + u.host}${c.ws.protocol ? ' · ' + c.ws.protocol : ''}` }); res.json({ id, protocol: c.ws.protocol || '' });
});
/** What is new since event `after`. Waits a while when there is nothing yet. */
wsRouter.get('/:id', async (req, res) => {
  const c = mine(req), after = Number(req.query.after) || 0; const fresh = () => c.events.filter((e) => e.n > after);
  if (!fresh().length && c.state === 'open') await new Promise((ok) => { const t = setTimeout(ok, WAIT_MS); const w = () => { clearTimeout(t); ok(); }; c.waiting.push(w); res.on('close', () => { c.waiting = c.waiting.filter((x) => x !== w); w(); }); });
  c.seen = Date.now(); const events = fresh(); if (c.state === 'closed' && !res.destroyed) conns.delete(req.params.id); res.set('Cache-Control', 'no-store').json({ state: c.state, events });
});
wsRouter.post('/:id/send', (req, res) => {
  const c = mine(req); if (c.state !== 'open') throw httpError(409, 'The connection is closed'); const { text, base64 } = req.body || {}; if (typeof text !== 'string' && typeof base64 !== 'string') throw httpError(400, 'Send text or base64');
  const data = typeof text === 'string' ? text : Buffer.from(base64, 'base64'); c.ws.send(data); push(c, { dir: 'out', ...shown(data) }); res.json({ ok: true });
});
wsRouter.delete('/:id', (req, res) => { const c = mine(req); try { c.ws.close(1000); } catch { /* closed */ } setTimeout(() => end(c), 3000).unref(); res.json({ ok: true }); });
