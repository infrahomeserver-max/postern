import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PORT } from './config.js';
import { authRouter, requireAuth, csrfGuard } from './auth.js';
import { docsRouter } from './docs.js';
import { httpRouter } from './http.js';
import { wsRouter } from './wsclient.js';
import { flushCookies } from './cookies.js';
import { sftpRouter, sitesRouter, localRouter } from './sftp.js';
import { mockRouter, mockApi, rebuildIndex } from './mock.js';
import { publicApi, usageApi, startPublic, stopPublic } from './publicsrv.js';
import * as usage from './usage.js';
import { backupRouter, scheduleCopies } from './backups.js';
import { recordProxy, recordApi } from './recproxy.js';
import { workdayRouter } from './samples/workday.js';

const app = express();
app.disable('x-powered-by');
// The number of reverse proxies in front of Postern (normally 1). Only the address the nearest proxies added is believed; anything a caller puts in X-Forwarded-For is ignored.
const hops = Math.trunc(Number(process.env.DEVHUB_TRUST_PROXY)); app.set('trust proxy', hops >= 1 && hops <= 5 ? hops : false);

// Desktop-app hardening: only the app window (which holds a random per-launch token) may use the UI/API, and the
// Host header must be loopback (blocks DNS-rebinding). Mocks, sample ERP and /api/ping stay open for test clients.
const APP_TOKEN = process.env.POSTERN_TOKEN || '';
if (APP_TOKEN) {
  const want = Buffer.from(APP_TOKEN);
  const open = /^\/(mock|sample)(\/|$)|^\/api\/ping$/;
  const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
  app.use((req, res, next) => {
    if (!loopbackHost.test(req.headers.host || '')) return res.status(403).type('text').send('Forbidden host');
    if (open.test(req.path)) return next();
    const got = Buffer.from(String(req.get('x-postern-token') || ''));
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(403).type('text').send('Forbidden');
    next();
  });
}

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  });
  next();
});
app.use(compression({ level: 4, threshold: 1024 })); // level 4: ~3x less CPU than default for a few % larger output
app.use(cookieParser());

app.use('/sample/workday', workdayRouter); // dummy ERP for testing extractors (public, fake data)
app.use('/mock/rec', recordProxy); // an API being recorded: unguessable token, only leads to the address its owner chose
app.use('/mock', mockRouter); // public, unguessable-URL mock endpoints (no session, no CSRF header)

const api = express.Router();
const KNOWN = /^\/(docs|http|ws|sites|sftp|local|mocks|record|public|usage)(\/|$)/;
// Liveness ping (no session). In desktop mode the page pings while it is open; see the idle exit below.
let lastPing = Date.now();
api.get('/ping', (_req, res) => { lastPing = Date.now(); res.set('Cache-Control', 'no-store').json({ app: 'postern' }); });
api.use(csrfGuard);
api.use('/backup', requireAuth, backupRouter);   // before the 25 MB parser: a backup file can be larger
// Before sign-in only small bodies are read; the large limit is for people who are signed in.
const bodyOrEmpty = (req, _res, next) => { req.noBody = req.body === undefined; req.body ??= {}; next(); };
api.use('/auth', express.json({ limit: '20kb' }), bodyOrEmpty, authRouter);
api.use((req, res, next) => (KNOWN.test(req.path) ? requireAuth(req, res, next) : next(Object.assign(new Error('Not found'), { status: 404 }))));
// Raw streaming uploads are not JSON, so this parser leaves them alone.
api.use(express.json({ limit: '25mb' }), bodyOrEmpty);
api.use('/docs', requireAuth, docsRouter);
api.use('/http', requireAuth, httpRouter);
api.use('/ws', requireAuth, wsRouter);
api.use('/sites', requireAuth, sitesRouter);
api.use('/sftp', requireAuth, sftpRouter);
api.use('/local', requireAuth, localRouter);
api.use('/mocks', requireAuth, mockApi);
api.use('/record', requireAuth, recordApi);
api.use('/public', requireAuth, publicApi);
api.use('/usage', requireAuth, usageApi);
api.use((_req, _res, next) => next(Object.assign(new Error('Not found'), { status: 404 })));
app.use('/api', api);

// The script sandbox page gets its own, stricter CSP: no network, inline script + eval only.
app.use('/sandbox', (_req, res, next) => {
  res.set({ 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'", 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist, { maxAge: 0, index: false }));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.type === 'entity.too.large' ? 413 : err.status || 500;
  if (status >= 500 && status !== 502) console.error(err);
  if (res.headersSent) return res.destroy();
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message, code: err.code });
});

rebuildIndex(); scheduleCopies();
const host = process.env.HOST || '127.0.0.1';
const server = app.listen(PORT, host, () => console.log(`Postern listening on http://${host}:${server.address().port}`));
server.keepAliveTimeout = 65_000;   // a client that pauses for some seconds can go on with the same connection; the usual 5 s made some of them fail with "connection reset"
const shutdown = () => { try { flushCookies(); } catch { /* ignore */ } try { usage.flush(); } catch { /* ignore */ } stopPublic().catch(() => {}); server.close(() => process.exit(0)); server.closeAllConnections?.(); setTimeout(() => process.exit(0), 1500).unref(); };
startPublic().catch((e) => console.error('mock listener:', e.message));
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
// Desktop fallback (no app window to wait on): exit once the page has stopped pinging for DEVHUB_IDLE_EXIT seconds.
const idle = Number(process.env.DEVHUB_IDLE_EXIT || 0);
if (idle > 0) setInterval(() => { if (Date.now() - lastPing > idle * 1000) { console.log('No open window: shutting down'); shutdown(); } }, Math.min(idle * 250, 15000)).unref();
