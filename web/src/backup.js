/* Backup file: requests, environments, transfer sites, mocks and settings in one JSON file. The server builds and reads it (server/backups.js):
   without a password every secret is left out; with one, everything is in it and the whole file is encrypted. */
import { api, download, pickFile } from './api.js';

export const PARTS = [
  { id: 'collections', label: 'Requests', hint: 'collections and their requests' },
  { id: 'environments', label: 'Environments', hint: 'variables such as a server address' },
  { id: 'sites', label: 'Transfer sites', hint: 'saved servers' },
  { id: 'mocks', label: 'Mocks', hint: 'routes, examples and rules; sharing is off after a restore' },
  { id: 'settings', label: 'Settings', hint: 'look, request and network settings, global variables' },
];
const PREFS = ['dh.ui', 'dh.appearance', 'dh.theme', 'dh.mockRegion', 'dh.mockTree', 'dh.siteTree', 'dh.globals', 'dh.txView', 'dh.txHidden'];
const readPrefs = () => { const o = {}; for (const k of PREFS) { try { const v = localStorage.getItem(k); if (v !== null) o[k] = v; } catch { /* private mode */ } } return o; };
const MARK = '__secret_removed__';
function writePrefs(p) {
  for (const [k, v] of Object.entries(p || {})) {
    if (!PREFS.includes(k) || typeof v !== 'string') continue;
    try {
      if (k === 'dh.globals') { const now = JSON.parse(localStorage.getItem(k) || '{}'); const next = JSON.parse(v); for (const g of Object.keys(next)) if (next[g] === MARK) next[g] = now[g] ?? ''; localStorage.setItem(k, JSON.stringify({ ...now, ...next })); } else localStorage.setItem(k, v);
    } catch { /* leave that one as it is */ }
  }
}
export async function downloadBackup(parts, password) {
  const b = await api('/backup/export', { method: 'POST', body: { parts, password, prefs: readPrefs() } });
  download(`postern-backup-${new Date().toISOString().slice(0, 10)}${b.locked ? '-locked' : ''}.json`, b.locked ? JSON.stringify(b) : JSON.stringify(b, null, 2));
  return { counts: b.locked ? b.counts : countsOf(b) };
}
export const countsOf = (b) => Object.fromEntries(PARTS.map((p) => [p.id, Array.isArray(b?.[p.id]) ? b[p.id].length : 0]));
const ONE = { collections: 'request collection', environments: 'environment', sites: 'transfer site', mocks: 'mock' };
/** "2 mocks, 1 environment" from { counts } */
export const countText = (b) => { const c = b?.counts || countsOf(b); return [...Object.keys(ONE).filter((k) => c[k]).map((k) => `${c[k]} ${ONE[k]}${c[k] === 1 ? '' : 's'}`), ...(c.settings ? ['settings'] : [])].join(', ') || 'nothing'; };
export const previewBackup = (file, password) => api('/backup/import', { method: 'POST', body: { file, password, preview: true } });
export async function applyBackup(file, password) { const r = await api('/backup/import', { method: 'POST', body: { file, password } }); writePrefs(r.prefs); return { ...r, prefs: Object.keys(r.prefs || {}).length > 0 }; }
export async function readBackupFile() { const f = await pickFile('.json'); if (!f) return null; let b; try { b = JSON.parse(await f.text()); } catch { throw new Error('That file is not valid JSON'); } if (b?.devhub !== 'backup') throw new Error('Not a Postern backup file'); return b; }
