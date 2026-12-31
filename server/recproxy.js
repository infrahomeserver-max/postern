// /mock/rec/<token>/…: passes a call on to the API that is being recorded and hands its answer back.
// The token only ever leads to the one address its owner chose.
import express, { Router } from 'express';
import { fetch } from 'undici';
import * as rec from './recorder.js';
import { getNet } from './netconf.js';
import { guardAddress, dispatcherFor, looksText, decodeText, reasonOf } from './http.js';
import * as usage from './usage.js';

const HOP = /^(connection|keep-alive|proxy-connection|proxy-authenticate|proxy-authorization|te|trailer|transfer-encoding|upgrade|expect|host|content-length|accept-encoding|x-postern-token|referer|x-forwarded-\w+|forwarded|sec-fetch-\w+)$/i;
const NOT_BACK = /^(connection|keep-alive|proxy-authenticate|trailer|transfer-encoding|upgrade|content-length|content-encoding|set-cookie|content-security-policy(-report-only)?|strict-transport-security|access-control-[\w-]+|cross-origin-[\w-]+|x-frame-options|alt-svc|clear-site-data|service-worker-allowed|refresh)$/i;
const OWN_COOKIE = /^\s*dh_session\s*=/i;   // Postern's own sign-in: never sent to the recorded API, never taken from it

export const recordProxy = Router();
recordProxy.use(express.raw({ type: () => true, limit: '25mb' }));
recordProxy.use(async (req, res) => {
  // what comes back is somebody else's content on our address: it may not run anything
  res.set({ 'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' });
  const m = /^\/([\w-]{10,64})(\/[^?]*)?(\?.*)?$/.exec(req.url); const s = m && rec.withToken(m[1]);
  if (!s) return res.status(404).json({ error: 'There is no recording at this address' });
  if (req.method === 'OPTIONS' && req.get('access-control-request-method')) return res.set({ 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS', 'Access-Control-Allow-Headers': req.get('access-control-request-headers') || '*' }).status(204).end();
  if (!s.on) return res.status(503).json({ error: 'The recording is stopped. Press Record again in Postern, or call the real API.' });
  let u; try { u = new URL(s.target + (m[2] || '') + (m[3] || '')); } catch { return res.status(400).json({ error: 'That address cannot be passed on' }); }
  if (rec.below(s.target, u) === null) return res.status(400).json({ error: 'That address is outside the recorded API' });
  await guardAddress(u);
  const headers = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const k = req.rawHeaders[i]; let v = req.rawHeaders[i + 1]; if (HOP.test(k)) continue;
    if (/^cookie$/i.test(k)) { v = v.split(';').filter((c) => !OWN_COOKIE.test(c)).join(';').trim(); if (!v) continue; }
    if (/^origin$/i.test(k)) v = u.origin;
    headers.push([k, v]);
  }
  const net = getNet(s.uid); const body = ['GET', 'HEAD'].includes(req.method) || !Buffer.isBuffer(req.body) || !req.body.length ? undefined : req.body;
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), net.timeoutMs); res.on('close', () => { if (!res.writableEnded) ac.abort(); });
  const t0 = performance.now(); const sent = body?.length || 0;
  try {
    const r = await fetch(u, { method: req.method, headers, body, signal: ac.signal, redirect: 'manual', dispatcher: dispatcherFor(net, s.verifySsl ?? net.verifySsl, u) });
    const max = net.maxResponseMB * 1048576; const chunks = []; let size = 0;
    if (r.body) for await (const c of r.body) { size += c.length; if (size > max) { ac.abort(); throw Object.assign(new Error(`The answer is larger than ${net.maxResponseMB} MB (Settings → Network)`), { status: 502 }); } chunks.push(c); }
    const buf = Buffer.concat(chunks); const ct = r.headers.get('content-type') || ''; const isText = !buf.length || looksText(ct, buf);
    usage.recordOut(s.uid, { host: u.host, bytesSent: sent, bytesRecv: size, ok: r.status < 400 });
    rec.note(s.uid, { via: 'program', method: req.method, url: u, headers, body, status: r.status, ms: Math.round(performance.now() - t0), answer: { headers: [...r.headers], ct, text: isText ? decodeText(buf, ct) : '', size, isText } });
    const here = `${req.protocol}://${req.get('host')}/mock/rec/${s.token}`;
    for (const [k, v] of r.headers) { if (NOT_BACK.test(k)) continue; try { res.set(k, /^location$/i.test(k) ? backHere(v, u, s.target, here) : v); } catch { /* a header Node refuses to send */ } }
    const own = (r.headers.getSetCookie?.() || []).filter((c) => !OWN_COOKIE.test(c)).map((c) => c.split(';').filter((x, i) => i === 0 || !/^\s*(domain=|path=|secure\s*$|samesite=none)/i.test(x)).join(';') + `; Path=/mock/rec/${s.token}`);
    if (own.length) res.set('Set-Cookie', own);
    res.set({ 'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff' });
    res.status(r.status).end(req.method === 'HEAD' ? undefined : buf);
  } catch (e) {
    const msg = e.status ? e.message : reasonOf(e, u, net.timeoutMs); usage.recordOut(s.uid, { host: u.host, bytesSent: sent, bytesRecv: 0, ok: false });
    if (!res.destroyed) rec.note(s.uid, { via: 'program', method: req.method, url: u, headers, body, ms: Math.round(performance.now() - t0), error: msg });
    if (!res.headersSent) res.status(502).json({ error: 'Postern could not reach the real API: ' + msg });
  } finally { clearTimeout(timer); }
});
/** A redirect inside the recorded API keeps going through the recording. */
function backHere(to, from, target, here) { let n; try { n = new URL(to, from); } catch { return to; } const rest = rec.below(target, n); return rest === null ? to : here + (rest === '/' && !n.pathname.endsWith('/') ? '' : rest) + n.search + n.hash; }

/* ---- owner API (signed in) ---- */
export const recordApi = Router();
recordApi.get('/', (req, res) => res.json(rec.view(rec.of(req.user.id), req.query.full === '1')));
recordApi.post('/start', async (req, res) => { const target = rec.cleanTarget(req.body?.url); await guardAddress(new URL(target)); res.json(rec.view(rec.start(req.user.id, { url: target, verifySsl: req.body?.verifySsl }))); });
recordApi.post('/stop', (req, res) => res.json(rec.view(rec.setOn(req.user.id, false))));
recordApi.post('/resume', (req, res) => res.json(rec.view(rec.setOn(req.user.id, true))));
recordApi.delete('/', (req, res) => { rec.discard(req.user.id); res.json({ ok: true }); });
