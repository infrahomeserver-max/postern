/* Backup and restore of everything you saved: requests (collections), environments, Transfer sites and mocks.
   One JSON file in Postern's own format. Secrets stay out: saved SFTP passwords/keys and mock access keys are never written,
   and restored mocks start private (sharing is switched on again by you). */
import { api, download, pickFile } from './api.js';

export const PARTS = [
  { id: 'collections', label: 'Requests', hint: 'collections and their requests' },
  { id: 'environments', label: 'Environments', hint: 'variables such as server address or token' },
  { id: 'sites', label: 'Transfer sites', hint: 'SFTP servers (no passwords or keys)' },
  { id: 'mocks', label: 'Mocks', hint: 'routes, examples and rules (no access keys, sharing off)' },
];

const strip = ({ _updated, ...x }) => x;
const cleanSite = ({ hasPassword, hasKey, hasPassphrase, _updated, hostKey, ...s }) => s;
const cleanMock = ({ _updated, keys, key, requireKey, ...m }) => ({ ...m, reach: 'me', shared: false });

/** Build the backup object for the chosen parts (default: all). */
export async function buildBackup(parts = PARTS.map((p) => p.id)) {
  const want = new Set(parts);
  const [collections, environments, sites, mocks] = await Promise.all([
    want.has('collections') ? api('/docs/collection') : [], want.has('environments') ? api('/docs/environment') : [],
    want.has('sites') ? api('/sites') : [], want.has('mocks') ? api('/docs/mock') : []]);
  const out = { devhub: 'backup', version: 2, app: 'Postern', exported: new Date().toISOString() };
  if (want.has('collections')) out.collections = collections.map(strip);
  if (want.has('environments')) out.environments = environments.map(strip);
  if (want.has('sites')) out.sites = sites.map(cleanSite);
  if (want.has('mocks')) out.mocks = mocks.map(strip).map(cleanMock);
  return out;
}
export async function downloadBackup(parts) {
  const b = await buildBackup(parts);
  download(`postern-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b, null, 2));
  return b;
}
export const countsOf = (b) => PARTS.map((p) => ({ ...p, n: Array.isArray(b?.[p.id]) ? b[p.id].length : 0 })).filter((p) => p.n);
const ONE = { collections: 'request collection', environments: 'environment', sites: 'transfer site', mocks: 'mock' };
export const countText = (b) => countsOf(b).map((p) => `${p.n} ${ONE[p.id]}${p.n === 1 ? '' : 's'}`).join(', ') || 'nothing';

/** Put a backup's contents back. Items with the same id are replaced. */
export async function applyBackup(b, parts) {
  const want = new Set(parts || PARTS.map((p) => p.id));
  if (!b || b.devhub !== 'backup') throw new Error('Not a Postern backup file');
  const post = (path, items) => items?.length ? api(path, { method: 'POST', body: { items } }) : null;
  if (want.has('collections')) await post('/docs/collection/bulk', b.collections);
  if (want.has('environments')) await post('/docs/environment/bulk', b.environments);
  if (want.has('sites')) await post('/sites/bulk', b.sites);
  if (want.has('mocks')) await post('/docs/mock/bulk', (b.mocks || []).map(cleanMock));
}
export async function readBackupFile() { const f = await pickFile('.json'); if (!f) return null; try { return JSON.parse(await f.text()); } catch { throw new Error('That file is not valid JSON'); } }
