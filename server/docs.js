import { Router } from 'express';
import { docs } from './db.js';
import { dropNetCache } from './netconf.js';
import { dropTxSettings } from './txengine.js';
import { httpError } from './auth.js';
import { checkMockDoc, refreshIndex } from './mock.js';
import { docs as store } from './db.js';
import crypto from 'node:crypto';
import { note, keep, versions, version as oldMock, forget, forgetAll } from './mockhistory.js';

const KINDS = new Set(['collection', 'environment', 'history', 'settings', 'mock']);
const LIMITS = { history: 200 };
const ID = /^[\w.-]{1,64}$/;

const dedupe = (d, seen) => { if (d.publicPath) { if (seen.has(d.publicPath)) d.publicPath = ''; else seen.add(d.publicPath); } return d; };

export const docsRouter = Router();

docsRouter.use('/:kind', (req, _res, next) => {
  if (!KINDS.has(req.params.kind)) return next(httpError(404, 'Unknown document type'));
  next();
});

const SECRET_FIELDS = ['proxyPass', 'clientKeyPem', 'clientKeyPass']; // never sent back to the browser; '__keep__' on save means "unchanged"
const maskSettings = (d) => { const o = { ...d }; for (const f of SECRET_FIELDS) if (o[f]) o[f] = '__keep__'; return o; };
docsRouter.get('/:kind', (req, res) => {
  if (req.params.kind === 'settings') return res.json(docs.list(req.user.id, 'settings').map(maskSettings));
  res.type('json').send(docs.listJson(req.user.id, req.params.kind, LIMITS[req.params.kind]));
});

/** The version of every item of a kind, so an open window can see cheaply whether another one changed something. */
docsRouter.get('/:kind/versions', (req, res) => res.set('Cache-Control', 'no-store').json(docs.versions(req.user.id, req.params.kind)));

/** Earlier versions of a mock. */
docsRouter.get('/mock/:id/history', (req, res) => res.set('Cache-Control', 'no-store').json(versions(req.user.id, req.params.id)));
docsRouter.post('/mock/:id/history', (req, res) => { if (!keep(req.user.id, req.params.id)) throw httpError(404, 'This mock no longer exists'); res.json({ ok: true }); });
docsRouter.get('/mock/:id/history/:at', (req, res) => { const d = oldMock(req.user.id, req.params.id, Number(req.params.at)); if (!d) throw httpError(404, 'That version is no longer kept'); res.json(d); });

docsRouter.put('/:kind/:id', (req, res) => {
  const { kind, id } = req.params;
  if (!ID.test(id)) throw httpError(400, 'Bad id');
  // A window sends the version its copy started from (0 = a new item). When the saved item moved on meanwhile, nothing is overwritten: the newer copy goes back.
  const base = req.get('x-base-version');
  if (base !== undefined && /^\d{1,16}$/.test(base) && kind !== 'settings') {
    const now = docs.version(req.user.id, kind, id);
    if (now === null && Number(base) > 0) return res.status(409).json({ error: 'This item was deleted in another window', code: 'gone' });
    if (now !== null && now !== Number(base)) { const current = docs.get(req.user.id, kind, id); if (current) return res.status(409).json({ error: 'This item was changed in another window', code: 'changed', current }); }
  }
  if (kind === 'mock') { // public URLs: ids must be long random strings and globally unique
    if (!/^[\w-]{20,64}$/.test(id)) throw httpError(400, 'Mock ids must be 20-64 random characters');
    const other = store.getAny('mock', id); if (other && other.uid !== req.user.id) throw httpError(409, 'Mock id already in use');
  }
  if (req.noBody || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw httpError(400, 'Body must be an object');
  let { _updated, ...data } = req.body;
  if (kind === 'mock') data = checkMockDoc(data, req.user.id, id);
  if (kind === 'mock') note(req.user.id, id, docs.get(req.user.id, 'mock', id), data);
  if (kind === 'settings') { const prev = docs.get(req.user.id, 'settings', id) || {}; for (const f of SECRET_FIELDS) if (data[f] === '__keep__') data[f] = prev[f] || ''; }
  const version = docs.put(req.user.id, kind, id, data); if (kind === 'settings') { dropNetCache(req.user.id); dropTxSettings(req.user.id); } if (kind === 'mock') refreshIndex(req.user.id);
  if (LIMITS[kind]) docs.trim(req.user.id, kind, LIMITS[kind]);
  res.json({ ok: true, _updated: version });
});

docsRouter.post('/:kind/bulk', (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length > 5000) throw httpError(400, 'items must be an array (max 5000)');
  const seenPaths = new Set();
  docs.tx(() => items.forEach((x) => {
    const { _updated, ...it } = x && typeof x === 'object' ? x : {};
    if (!ID.test(String(it.id ?? ''))) throw httpError(400, 'Bad id in bulk import');
    if (req.params.kind === 'mock') { const o = store.getAny('mock', it.id); if (!/^[\w-]{20,64}$/.test(it.id) || (o && o.uid !== req.user.id)) it.id = crypto.randomBytes(16).toString('base64url'); }   // never a guessable address, never someone else's
    docs.put(req.user.id, req.params.kind, it.id, req.params.kind === 'mock' ? dedupe(checkMockDoc(it, req.user.id, it.id, { onConflict: 'drop' }), seenPaths) : it);
  }));
  if (req.params.kind === 'mock') refreshIndex(req.user.id);
  res.json({ ok: true, count: items.length });
});

docsRouter.delete('/:kind', (req, res) => { docs.clear(req.user.id, req.params.kind); if (req.params.kind === 'mock') forgetAll(req.user.id); if (req.params.kind === 'mock') refreshIndex(req.user.id); res.json({ ok: true }); });
docsRouter.delete('/:kind/:id', (req, res) => { docs.del(req.user.id, req.params.kind, req.params.id); if (req.params.kind === 'mock') forget(req.user.id, req.params.id); if (req.params.kind === 'mock') refreshIndex(req.user.id); res.json({ ok: true }); });
