'use strict';
// Deliberately minimal: the page gets no Node and no native API. It only reports user activity for the idle timer.
const { ipcRenderer } = require('electron');
let last = 0;
for (const ev of ['mousemove', 'mousedown', 'wheel', 'touchstart']) {
  window.addEventListener(ev, () => { const n = Date.now(); if (n - last > 5000) { last = n; ipcRenderer.send('postern:activity'); } }, { passive: true, capture: true });
}

// Narrow bridge for the native menu: the page can say whether someone is signed in, and receive a fixed set of menu commands.
const { contextBridge } = require('electron');
const CMDS = new Set(['nav:home', 'nav:api', 'nav:sftp', 'nav:mock', 'nav:settings', 'newTab', 'closeTab', 'toggleSide', 'signout', 'shortcuts', 'focusUrl', 'nav:guide', 'tour']);
contextBridge.exposeInMainWorld('posternShell', {
  ownBar: process.argv.includes('--postern-own-bar'),
  getMenu: () => ipcRenderer.invoke('postern:menu'),
  runMenu: (path) => ipcRenderer.send('postern:menu-run', (Array.isArray(path) ? path : []).slice(0, 2).map(Number)),
  onMenuChange: (cb) => { const h = () => cb(); ipcRenderer.on('postern:menu-changed', h); return () => ipcRenderer.removeListener('postern:menu-changed', h); },
  setTheme: (t) => ipcRenderer.send('postern:theme', { mode: String(t?.mode || ''), bar: String(t?.bar || ''), text: String(t?.text || '') }),
  setAuth: (v) => ipcRenderer.send('postern:auth', v === true),
  getPort: () => ipcRenderer.invoke('postern:get-port'),
  setPort: (n) => ipcRenderer.invoke('postern:set-port', Number(n) || 0),
  checkUpdates: () => ipcRenderer.invoke('postern:update-check'),
  cancelUpdate: () => ipcRenderer.invoke('postern:update-cancel'),
  updateAction: (k) => ipcRenderer.invoke('postern:update-action', ['install', 'notes', 'skip'].includes(k) ? k : ''),
  restartNow: () => ipcRenderer.invoke('postern:update-restart'),
  getUpdateState: () => ipcRenderer.invoke('postern:update-get-state'),
  onUpdateState: (cb) => { const h = (_e, st) => { if (st && typeof st === 'object') cb({ phase: String(st.phase || ''), version: String(st.version || ''), pct: Number(st.pct) || 0, mb: Number(st.mb) || 0, totalMb: Number(st.totalMb) || 0, mbps: Number(st.mbps) || 0, restartIn: Number(st.restartIn) || 0, message: String(st.message || '').slice(0, 240), notes: String(st.notes || '').slice(0, 1000), canSelf: st.canSelf === true, fresh: st.fresh === true, command: String(st.command || '').slice(0, 300) }); }; ipcRenderer.on('postern:update-state', h); return () => ipcRenderer.removeListener('postern:update-state', h); },
  getShellPrefs: () => ipcRenderer.invoke('postern:shell-prefs'),
  setShellPrefs: (p) => ipcRenderer.invoke('postern:set-shell-prefs', { ...(p && 'autoLockMin' in p ? { autoLockMin: Number(p.autoLockMin) } : {}), ...(p && 'autoUpdate' in p ? { autoUpdate: p.autoUpdate === true } : {}), ...(p && 'systemBar' in p ? { systemBar: p.systemBar === true } : {}) }),
  appsFor: (name) => ipcRenderer.invoke('postern:apps', String(name || '').slice(0, 300)),
  openLocal: (rel, how) => ipcRenderer.invoke('postern:open-local', String(rel || ''), String(how || 'default')),
  openCopy: (name, data, how) => ipcRenderer.invoke('postern:open-copy', String(name || ''), data, String(how || 'default')),
  readCopy: (id) => ipcRenderer.invoke('postern:read-copy', String(id || '')),
  closeCopy: (id) => ipcRenderer.invoke('postern:close-copy', String(id || '')),
  onCopyChanged: (cb) => { const h = (_e, id) => cb(String(id)); ipcRenderer.on('postern:copy-changed', h); return () => ipcRenderer.removeListener('postern:copy-changed', h); },
  notify: (title, body) => ipcRenderer.send('postern:notify', String(title ?? ''), String(body ?? '')),
  onCommand: (cb) => { const h = (_e, c) => { if (CMDS.has(c)) cb(c); }; ipcRenderer.on('postern:cmd', h); return () => ipcRenderer.removeListener('postern:cmd', h); },
});
