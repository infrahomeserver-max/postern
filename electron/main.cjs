'use strict';
// Postern desktop shell. The window is a locked-down Chromium that can only talk to the bundled local server.
const { app, BrowserWindow, Menu, nativeTheme, shell, session, dialog, powerMonitor, ipcMain, Notification, net: enet } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

const APP_DIR = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.resolve(__dirname, '..');
// Same data folder as the lite build, so switching between them keeps your data.
const os = require('node:os');
const dataRoot = process.platform === 'win32' ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
  : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support')
  : (process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'));
app.setPath('userData', process.env.POSTERN_DATA || path.join(dataRoot, process.platform === 'linux' ? 'postern' : 'Postern'));
const DATA = app.getPath('userData');
const CONF = path.join(DATA, 'shell.json');
const readConf = () => { try { return JSON.parse(fs.readFileSync(CONF, 'utf8')); } catch { return {}; } };
const writeConf = (c) => { fs.mkdirSync(DATA, { recursive: true, mode: 0o700 }); fs.writeFileSync(CONF, JSON.stringify(c), { mode: 0o600 }); };

// postern run <file> and postern mock <file>: the terminal runner (server/cli). No window, no single-instance lock: it works while Postern is open.
const words = process.argv.slice(app.isPackaged ? 1 : 2).filter((a) => a !== '--no-sandbox');
if (['run', 'mock', 'help', '--help', '--version'].includes(words[0])) {
  const r = require('node:child_process').spawnSync(process.execPath, [path.join(APP_DIR, 'server', 'cli', 'postern.js'), ...words], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  process.exit(r.status ?? 1);
}

// postern --reset-password <username>: a one-time code for a forgotten password, printed and shown in a box (a Windows app has no console). Works while Postern is open.
const RESET = process.argv.indexOf('--reset-password');
if (RESET > 0) {
  const { spawnSync } = require('node:child_process'); const name = process.argv.slice(RESET + 1).find((a) => !a.startsWith('-'));
  const r = spawnSync(process.execPath, [path.join(APP_DIR, 'server', 'reset-password.js'), ...(name ? [name] : [])], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DEVHUB_DATA: DATA, POSTERN_RESET_JSON: '1', NODE_OPTIONS: '--disable-warning=ExperimentalWarning' } });
  let out = { ok: false, text: 'Could not read the accounts. ' + String(r.stderr || r.error || '').slice(0, 300) }; try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* keep the message */ }
  (out.ok ? console.log : console.error)(out.text);
  app.whenReady().then(async () => { if (!process.env.POSTERN_NO_BOX) await dialog.showMessageBox({ type: out.ok ? 'info' : 'warning', title: 'Postern', message: 'Forgot password', detail: out.text }); app.exit(out.ok ? 0 : 1); });
} else if (!app.requestSingleInstanceLock()) { app.quit(); }

const token = crypto.randomBytes(32).toString('hex');
let port = 0, srv = null, win = null, origin = '', fixedBusy = 0;

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
// Reuse the port of the last run when it is free: the sample ERP's URLs and the window's saved settings (localStorage is per address) then survive a restart.
const tryPort = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.listen(p, '127.0.0.1', () => s.close(() => res(true))); });
async function pickPort() {
  const fixed = Number(readConf().fixedPort || 0);
  if (fixed >= 1024 && await tryPort(fixed)) { writeConf({ ...readConf(), port: fixed }); return fixed; }
  if (fixed >= 1024) fixedBusy = fixed;   // wanted a fixed port but something else is using it: say so once the window is up
  const last = Number(readConf().port || 0); const p = last >= 1024 && await tryPort(last) ? last : await freePort(); if (p !== last) writeConf({ ...readConf(), port: p }); return p;
}
const ping = (p) => new Promise((res) => { const r = http.get({ host: '127.0.0.1', port: p, path: '/api/ping', timeout: 800 }, (x) => { x.resume(); res(x.statusCode === 200); }); r.on('error', () => res(false)); r.on('timeout', () => { r.destroy(); res(false); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer() {
  port = await pickPort(); origin = `http://127.0.0.1:${port}`;
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const log = fs.openSync(path.join(DATA, 'postern.log'), 'a');
  srv = spawn(process.execPath, [path.join(APP_DIR, 'server', 'index.js')], {
    cwd: APP_DIR, stdio: ['ignore', log, log], windowsHide: true,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK,
      HTTP_PROXY: process.env.HTTP_PROXY, HTTPS_PROXY: process.env.HTTPS_PROXY, NO_PROXY: process.env.NO_PROXY,
      ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1', DEVHUB_DATA: DATA, DEVHUB_DESKTOP: '1', DEVHUB_LOCAL_ROOT: os.homedir(), DEVHUB_IDLE_EXIT: '240', POSTERN_TOKEN: token, // engine also self-exits if the window stops pinging (shell crashed / was killed)
     
      NODE_OPTIONS: '--disable-warning=ExperimentalWarning' },
  });
  srv.on('exit', (code) => { srv = null; if (!quitting) { dialog.showErrorBox('Postern', `The local engine stopped unexpectedly (code ${code}). See ${path.join(DATA, 'postern.log')}`); app.quit(); } });
  for (let i = 0; i < 80; i++) { if (await ping(port)) return; await sleep(150); }
  throw new Error('Engine did not start. See ' + path.join(DATA, 'postern.log'));
}

let quitting = false;
const stopServer = () => { if (srv) { try { srv.kill(); } catch { /* gone */ } } };

function hardenSession(ses) {
  // Inject the app token only on requests to our own origin; nothing else is ever allowed from the window.
  ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (d, cb) => {
    if (d.url.startsWith(origin + '/')) d.requestHeaders['X-Postern-Token'] = token;
    cb({ requestHeaders: d.requestHeaders });
  });
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*', 'ws://*/*', 'wss://*/*', 'ftp://*/*'] }, (d, cb) => {
    const ok = d.url.startsWith(origin + '/') || d.url.startsWith('devtools://') ;
    if (!ok && process.env.POSTERN_DEBUG) console.error('[blocked]', d.url);
    cb({ cancel: !ok });
  });
  // Everything is denied except writing text to the clipboard, and only for our own pages (the Copy buttons need it).
  ses.setPermissionRequestHandler((_wc, perm, cb, details) => cb(perm === 'clipboard-sanitized-write' && String(details?.requestingUrl || '').startsWith(origin + '/')));
  ses.setPermissionCheckHandler((_wc, perm, reqOrigin) => perm === 'clipboard-sanitized-write' && reqOrigin === origin);
  ses.setDevicePermissionHandler?.(() => false);
  ses.on('will-download', (_e, item) => { /* downloads stay user-initiated (Save As) */ item.setSaveDialogOptions?.({ title: 'Save file' }); });
}

// The strip with the menu. On Linux and Windows Postern draws it itself (web/src/WinBar.jsx), because the system's strip ignores the theme; the system only adds its window buttons.
const BAR_H = 34; const HEX = /^#[0-9a-f]{6}$/i;
const ownBar = process.platform !== 'darwin' && readConf().systemBar !== true;
const barColors = () => { const t = readConf().theme || {}; return { color: HEX.test(t.bar) ? t.bar : '#16171c', symbolColor: HEX.test(t.text) ? t.text : '#eceef2', height: BAR_H - 1 }; };
function createWindow() {
  const b = readConf().bounds || { width: 1360, height: 860 };
  nativeTheme.themeSource = readConf().theme?.mode === 'light' ? 'light' : 'dark';
  win = new BrowserWindow({
    ...b, minWidth: 900, minHeight: 600, title: 'Postern', backgroundColor: readConf().theme?.mode === 'light' ? '#eef0f4' : '#14161a', show: false,
    ...(ownBar ? { titleBarStyle: 'hidden', titleBarOverlay: barColors() } : {}),
    webPreferences: { additionalArguments: ownBar ? ['--postern-own-bar'] : [], preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      allowRunningInsecureContent: false, spellcheck: false, devTools: !app.isPackaged || process.env.POSTERN_DEVTOOLS === '1', webviewTag: false, navigateOnDragDrop: false },
  });
  win.once('ready-to-show', () => win.show());
  const wc = win.webContents;
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(origin + '/')) { e.preventDefault(); openExternal(url); } });
  wc.on('will-redirect', (e, url) => { if (!url.startsWith(origin + '/')) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  // A page that says "wait, there are unsaved changes" (request tabs with changes) used to make the close button do nothing at all, with no message. Ask, and let the person choose.
  wc.on('will-prevent-unload', (e) => { const r = dialog.showMessageBoxSync(win, { type: 'question', message: 'Close Postern?', detail: 'Some request tabs have changes that are not saved. Closing now loses them.', buttons: ['Keep open', 'Close without saving'], defaultId: 0, cancelId: 0 }); if (r === 1) e.preventDefault(); });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.on('render-process-gone', () => { win && win.reload(); });
  win.on('close', () => { if (!win.isMinimized() && !win.isMaximized()) writeConf({ ...readConf(), bounds: win.getBounds() }); });
  win.on('closed', () => { win = null; });
  win.loadURL(origin + '/');
}

function openExternal(url) { try { const u = new URL(url); if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href); } catch { /* ignore */ } }

// ---- auto-lock: sign the user out after N idle minutes (0 = off) ----
let lockTimer = null;
const lockMinutes = () => Number(readConf().autoLockMin || 0);
async function lockNow() {
  if (!win) return;
  // net.fetch uses the window's session, so the sign-in cookie is sent and the server ends that session.
  try { await enet.fetch(origin + '/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'devhub' } }); } catch { /* ignore */ }
  try { await session.defaultSession.clearStorageData({ storages: ['cookies'] }); } catch { /* ignore */ }
  signedIn = false; buildMenu();
  win.webContents.reload();
}
function armLock() {
  clearTimeout(lockTimer); const m = lockMinutes(); if (!m) return;
  lockTimer = setTimeout(lockNow, m * 60 * 1000);
}
function setAutoLock(m) { writeConf({ ...readConf(), autoLockMin: m }); armLock(); buildMenu(); }

let signedIn = false;
const send = (c) => { if (win && !win.isDestroyed()) win.webContents.send('postern:cmd', c); };
const REPO = 'https://github.com/infrahomeserver-max/postern';
const diagText = () => [`Postern ${app.getVersion()}`, `Electron ${process.versions.electron} / Chromium ${process.versions.chrome} / Node ${process.versions.node}`, `OS ${process.platform} ${process.arch} ${require('os').release()}`].join('\n');
function copyDiagnostics() { require('electron').clipboard.writeText(diagText() + `\nData folder ${DATA}`); }
async function about() {
  const r = await dialog.showMessageBox(win || undefined, { type: 'info', title: 'About Postern', message: `Postern ${app.getVersion()}`, buttons: ['OK', 'Copy details'], defaultId: 0, cancelId: 0,
    detail: `API, SOAP and SFTP workspace.\nSelf-hosted; everything you save is encrypted at rest.\n\n${diagText()}\n\n${REPO}` });
  if (r.response === 1) copyDiagnostics();
}

// ---- updates: Help > Check for updates, Settings > About and updates, and a quiet check once a day at start ----
const upd = require('./update.cjs');
// Test hooks (env only): answer dialogs automatically and log them, and allow the self-update path without being under /opt/Postern.
if (process.env.POSTERN_TEST_DIALOG) {
  const ans = (process.env.POSTERN_TEST_ANSWER || '0').split(',').map(Number); let n = 0;
  process.on('SIGUSR2', () => { if (win) win.close(); });   // test only: press the window's close button
  const closeAns = [0, 1]; let cn = 0;   // first the close button is answered "Keep open", then "Close without saving"
  dialog.showMessageBoxSync = (...a) => { const o = a.find((x) => x && typeof x === 'object' && 'message' in x) || {}; fs.appendFileSync(process.env.POSTERN_TEST_DIALOG, JSON.stringify({ message: o.message, buttons: o.buttons, detail: o.detail }) + '\n'); return closeAns[Math.min(cn++, 1)]; };
  dialog.showMessageBox = async (...a) => { const o = a.find((x) => x && typeof x === 'object' && 'message' in x) || {}; fs.appendFileSync(process.env.POSTERN_TEST_DIALOG, JSON.stringify({ message: o.message, buttons: o.buttons, detail: o.detail }) + '\n'); return { response: ans[Math.min(n++, ans.length - 1)], checkboxChecked: false }; };
}
const canSelf = () => upd.canSelfUpdate() || (!!process.env.POSTERN_UPDATE_DRYRUN && process.env.POSTERN_TEST_SELF === '1');
const updBase = process.env.POSTERN_UPDATE_BASE || '';            // tests point this at a local server
const updFetch = (url, init = {}) => session.fromPartition('postern-update').fetch(url, { ...init, headers: { 'User-Agent': 'Postern/' + app.getVersion(), Accept: 'application/vnd.github+json, */*' } });
let updating = false;
// What the update is doing right now, shown inside the app (Settings → About and the status bar). Text only.
let updState = { phase: 'idle' };
function setUpdState(st) { updState = { ...st }; try { if (win && !win.isDestroyed()) win.webContents.send('postern:update-state', updState); } catch { /* window gone */ } }
// The newer version found by the last check. It is shown inside the app (a dot on Settings, a card in Settings > About), never in a separate window.
let availRel = null; let stateTimer = null;
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://github.com/') ? u : `https://github.com/${upd.REPO}/releases`);
function showAvailable(fresh) {
  if (!availRel) { setUpdState({ phase: 'idle' }); return; }
  const notes = String(availRel.notes || '').split('\n').filter((l) => l.trim() && !/CHANGELOG/i.test(l)).join('\n').slice(0, 1000);
  setUpdState({ phase: 'available', version: availRel.version, notes, canSelf: canSelf(), fresh: !!fresh });
}
// After a short while a passing message ("up to date", "could not check", a failure) goes back to showing the available version, if there is one.
function backToAvailable(ms) { clearTimeout(stateTimer); stateTimer = setTimeout(() => { if (!updating && ['uptodate', 'checkfailed', 'failed', 'cancelled'].includes(updState.phase)) showAvailable(false); }, ms); }
async function checkForUpdates(manual) {
  if (updating) return { status: 'busy' }; let rel;
  try { rel = await upd.latest(updFetch, updBase); } catch (e) {
    if (manual) { setUpdState({ phase: 'checkfailed', message: String(e.message || e).split('\n')[0].slice(0, 160) }); backToAvailable(20000); }
    return { status: 'error', error: String(e.message || e) };
  }
  writeConf({ ...readConf(), lastUpdateCheck: Date.now() });
  const cur = app.getVersion();
  if (upd.cmpVer(rel.tag, cur) <= 0) {
    availRel = null; writeConf({ ...readConf(), found: null });
    if (manual) { setUpdState({ phase: 'uptodate', version: cur }); backToAvailable(20000); } else setUpdState({ phase: 'idle' });
    return { status: 'uptodate', version: cur };
  }
  if (!manual && readConf().skipVersion === rel.tag) return { status: 'skipped', version: rel.version };
  const known = !!availRel && availRel.tag === rel.tag;
  availRel = { tag: rel.tag, version: rel.version, notes: rel.notes, notesUrl: safeUrl(rel.notesUrl) };
  writeConf({ ...readConf(), found: availRel });
  showAvailable(!known);
  return { status: 'available', version: rel.version };
}
// Back from the last run: still show the dot for a version that was found earlier and not installed or skipped.
function restoreAvailable() {
  const c = readConf(); const f = c.found;
  if (f && upd.validTag(f.tag) && upd.cmpVer(f.tag, app.getVersion()) > 0 && c.skipVersion !== f.tag) { availRel = { tag: f.tag, version: String(f.version || f.tag.slice(1)), notes: String(f.notes || ''), notesUrl: safeUrl(f.notesUrl) }; showAvailable(false); }
}
let updAbort = null; let restartNow = null;
async function installUpdate(rel) {
  updating = true; let pkg; const version = rel.version; updAbort = new AbortController();
  const progress = (f, done = 0, total = 0, bps = 0) => { try { win.setProgressBar(f); win.setTitle(`Postern - downloading update ${Math.round(f * 100)}%`); } catch { /* window gone */ } setUpdState({ phase: f >= 1 ? 'verifying' : 'downloading', version, pct: Math.round(f * 100), mb: Math.round(done / 1048576), totalMb: Math.round(total / 1048576), mbps: Math.round(bps / 104857.6) / 10 }); };
  const reset = () => { try { win.setProgressBar(-1); win.setTitle('Postern'); } catch { /* ignore */ } };
  try {
    setUpdState({ phase: 'downloading', version, pct: 0 });
    pkg = await upd.fetchPackage({ fetchFn: updFetch, base: updBase, tag: rel.tag, arch: process.arch, onProgress: progress, signal: updAbort.signal });
    reset();
    // The 'authorizing' text in the app says what the system password window looks like before it appears.
    setUpdState({ phase: 'authorizing', version });
    const res = await upd.installDeb(pkg.deb, { dryRun: process.env.POSTERN_UPDATE_DRYRUN || '', sha: pkg.sha });
    if (res.code !== 0) {
      setUpdState({ phase: 'failed', version, message: upd.explainInstall(res).split('\n')[0], command: `sudo apt install ${pkg.deb}` }); backToAvailable(180000);
      return { status: 'failed', error: upd.explainInstall(res) };
    }
    fs.rmSync(pkg.dir, { recursive: true, force: true }); availRel = null; writeConf({ ...readConf(), found: null });
    // The answer is shown inside the app (Settings > About and the status bar): "installed", a Restart now button and a countdown. No separate window.
    const live = !!win && !win.isDestroyed(); let left = 15; setUpdState({ phase: 'installed', version, restartIn: live ? left : 0 });
    if (!process.env.POSTERN_UPDATE_DRYRUN) {
      if (live) await new Promise((resolve) => {
        const t = setInterval(() => { left -= 1; if (left <= 0) go(); else setUpdState({ phase: 'installed', version, restartIn: left }); }, 1000);
        const go = () => { clearInterval(t); resolve(); }; restartNow = go;   // the Restart now button, or the countdown reaching 0
      });
      restartNow = null; setUpdState({ phase: 'installed', version, restartIn: 0 });
      quitting = true; stopServer(); app.relaunch(); app.exit(0);
    }
    return { status: 'installed', version };
  } catch (e) {
    if (e && e.cancelled) { reset(); setUpdState({ phase: 'cancelled', version }); backToAvailable(8000); return { status: 'cancelled', version }; }
    reset(); setUpdState({ phase: 'failed', version, message: String(e.message || e).split('\n')[0].slice(0, 160) + ' Nothing was installed.' }); backToAvailable(20000);
    return { status: 'failed', error: String(e.message || e) };
  } finally { updating = false; updAbort = null; }
}
// Test hook: what the menu looks like and whether the bar is shown (written on every rebuild).
function dumpMenu(menu) {
  if (!process.env.POSTERN_MENU_DUMP) return;
  try {
    const flat = (items, p = '') => items.flatMap(i => i.type === 'separator' ? [] : [{ path: p + i.label, enabled: i.enabled, acc: i.accelerator || '' }, ...(i.submenu ? flat(i.submenu.items, p + i.label + ' > ') : [])]);
    require('fs').writeFileSync(process.env.POSTERN_MENU_DUMP, JSON.stringify(menu ? flat(menu.items) : []));
    require('fs').writeFileSync(process.env.POSTERN_MENU_DUMP + '.vis', String(!!win && !win.isDestroyed() && win.isMenuBarVisible()));
  } catch { /* test hook only */ }
}
const menuChanged = () => { if (win && !win.isDestroyed()) win.webContents.send('postern:menu-changed'); };
function buildMenu() {
  const isMac = process.platform === 'darwin';
  if (!signedIn) {   // nothing to offer before sign-in: no menu bar at all (macOS must keep its system app menu, so it gets only that)
    const m = isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }]) : null;
    Menu.setApplicationMenu(m);
    if (win && !isMac) win.setMenuBarVisibility(false);
    dumpMenu(m); menuChanged(); return;
  }
  const inApp = (label, cmd, accelerator, extra = {}) => ({ label, accelerator, enabled: signedIn, click: () => send(cmd), ...extra });
  const t = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      inApp('New request tab', 'newTab', 'CmdOrCtrl+T'), inApp('Close tab', 'closeTab', 'CmdOrCtrl+W'), { type: 'separator' },
      inApp('Settings', 'nav:settings', 'CmdOrCtrl+,'), { label: 'Open data folder', click: () => shell.openPath(DATA) }, { type: 'separator' },
      { label: 'Sign out', accelerator: 'CmdOrCtrl+L', enabled: signedIn, click: lockNow }, { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      inApp('Home', 'nav:home', 'CmdOrCtrl+Shift+H'), inApp('Requests', 'nav:api', 'CmdOrCtrl+1'), inApp('Transfer (SFTP)', 'nav:sftp', 'CmdOrCtrl+2'), inApp('Mock servers', 'nav:mock', 'CmdOrCtrl+3'), { type: 'separator' },
      inApp('Show / hide side panel', 'toggleSide', 'CmdOrCtrl+B', { registerAccelerator: false }), inApp('Focus the URL bar', 'focusUrl', 'CmdOrCtrl+K', { registerAccelerator: true }),
      { type: 'separator' },
      { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'reload' }, ...(!app.isPackaged ? [{ role: 'toggleDevTools' }] : [])] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [
      inApp('Guide', 'nav:guide', 'F1'), inApp('Welcome tour', 'tour'), { type: 'separator' },
      inApp('Keyboard shortcuts', 'shortcuts', 'CmdOrCtrl+/'), { type: 'separator' },
      { label: 'User manual', click: () => openExternal(REPO + '/blob/main/docs/MANUAL.md') },
      { type: 'separator' },
      { label: 'Check for updates...', click: () => { send('updates'); checkForUpdates(true).catch(() => {}); } },
      ...(isMac ? [] : [{ type: 'separator' }, { label: `About Postern ${app.getVersion()}`, click: about }])] },
  ];
  const menu = Menu.buildFromTemplate(t); Menu.setApplicationMenu(menu);
  if (win && !isMac) win.setMenuBarVisibility(!ownBar);
  dumpMenu(menu); menuChanged();
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('web-contents-created', (_e, wc) => { wc.on('will-attach-webview', (ev) => ev.preventDefault()); });
let openWith = null; app.on('before-quit', () => { quitting = true; stopServer(); }); app.on('will-quit', () => openWith?.clear());
app.on('window-all-closed', () => app.quit());
process.on('exit', stopServer);
for (const sg of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sg, () => { quitting = true; stopServer(); app.quit(); });

if (RESET < 0) app.whenReady().then(async () => {
  try { await startServer(); } catch (e) { dialog.showErrorBox('Postern', String(e.message || e)); app.quit(); return; }
  hardenSession(session.defaultSession);
  restoreAvailable(); buildMenu(); createWindow(); armLock();
  if (fixedBusy) win.webContents.once('did-finish-load', () => dialog.showMessageBox(win, { type: 'warning', message: `Port ${fixedBusy} is in use`, detail: 'Postern started on another port instead. Change or clear the fixed port in Settings → Network.' }));
  // a quiet update check once a day (only speaks up when a newer version exists; turn it off in Settings)
  win.webContents.once('did-finish-load', () => setTimeout(() => { const c = readConf(); if (c.autoUpdate !== false && !process.env.POSTERN_NO_UPDATE_CHECK && Date.now() - (c.lastUpdateCheck || 0) > 24 * 3600 * 1000) checkForUpdates(false).catch(() => {}); }, 6000));
  // activity resets the idle timer; OS-level lock/suspend signs out immediately when auto sign-out is on
  const reset = () => armLock();
  win.webContents.on('before-input-event', reset);
  ipcMain.on('postern:activity', reset);
  openWith = require('./openwith.cjs').setup({ ipcMain, shell, dialog, getWin: () => win, root: os.homedir(), tempRoot: path.join(app.getPath('userData'), 'open-with'), log: process.env.POSTERN_TEST_OPEN || '' });
  ipcMain.handle('postern:get-port', (e) => { if (!win || e.sender !== win.webContents) return null; return { port, fixed: Number(readConf().fixedPort || 0) || null }; });
  ipcMain.handle('postern:set-port', async (e, n) => {
    if (!win || e.sender !== win.webContents) return { error: 'Not allowed' };
    n = Number(n); if (n !== 0 && !(Number.isInteger(n) && n >= 1024 && n <= 65535)) return { error: 'Use a number from 1024 to 65535.' };
    if (n && n !== port && !(await tryPort(n))) return { error: `Port ${n} is already in use by another program.` };
    const c = readConf(); if (n) c.fixedPort = n; else delete c.fixedPort; writeConf(c);
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1, message: n ? `Use port ${n}?` : 'Use an automatic port?', detail: 'Postern needs to restart for this to take effect. Open requests are kept.' });
    if (r.response === 0) { app.relaunch(); quitting = true; app.exit(0); }
    return { ok: true };
  });
  ipcMain.handle('postern:update-get-state', (e) => (win && e.sender === win.webContents ? updState : null));
  ipcMain.handle('postern:update-restart', (e) => { if (!win || e.sender !== win.webContents || !restartNow) return false; restartNow(); return true; });
  ipcMain.handle('postern:update-cancel', (e) => { if (!win || e.sender !== win.webContents) return false; if (updAbort && ['downloading', 'verifying'].includes(updState.phase)) { updAbort.abort(); return true; } return false; });
  ipcMain.handle('postern:update-action', async (e, kind) => {
    if (!win || e.sender !== win.webContents || !availRel) return null;
    if (kind === 'notes') { openExternal(availRel.notesUrl); return { status: 'available', version: availRel.version }; }
    if (kind === 'skip') { const v = availRel.version; writeConf({ ...readConf(), skipVersion: availRel.tag, found: null }); availRel = null; setUpdState({ phase: 'idle' }); return { status: 'skipped', version: v }; }
    if (kind === 'install') { if (updating) return { status: 'busy' }; if (!canSelf()) { openExternal(availRel.notesUrl); return { status: 'available', version: availRel.version }; } return installUpdate(availRel); }
    return null;
  });
  ipcMain.handle('postern:update-check', async (e) => { if (!win || e.sender !== win.webContents) return null; return checkForUpdates(true); });
  ipcMain.handle('postern:shell-prefs', (e) => { if (!win || e.sender !== win.webContents) return null; const c = readConf(); return { autoLockMin: lockMinutes(), autoUpdate: c.autoUpdate !== false, canSelfUpdate: canSelf(), ownBar, canOwnBar: process.platform !== 'darwin' }; });
  ipcMain.handle('postern:set-shell-prefs', async (e, p) => {
    if (!win || e.sender !== win.webContents || !p || typeof p !== 'object') return { error: 'Not allowed' };
    if ('autoLockMin' in p) { const m = Number(p.autoLockMin); if (![0, 5, 15, 30, 60].includes(m)) return { error: 'Bad value' }; setAutoLock(m); }
    if ('autoUpdate' in p) writeConf({ ...readConf(), autoUpdate: p.autoUpdate === true });
    if ('systemBar' in p) { // the frame of a window cannot be changed while it is open
      writeConf({ ...readConf(), systemBar: p.systemBar === true });
      const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1, message: 'Change the window bar?', detail: 'Postern needs to restart for this to take effect.' });
      if (r.response === 0) { app.relaunch(); quitting = true; app.exit(0); }
    }
    return { ok: true };
  });
  // The page draws the menu strip: it gets the names, and says which entry was chosen by its place. The entries themselves stay here.
  const mine = (e) => !!win && e.sender === win.webContents; const top = () => Menu.getApplicationMenu()?.items || [];
  const keysOf = (it) => { const k = it.accelerator || it.getDefaultRoleAccelerator?.() || ''; return String(k).replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl').replace(/Plus/g, '+'); };
  ipcMain.handle('postern:menu', (e) => (!mine(e) || !ownBar || !signedIn ? [] : top().map((m, i) => ({ label: m.label.replace('&', ''), items: (m.submenu?.items || []).map((it, k) => (it.type === 'separator' ? { sep: true } : it.visible === false ? null : { label: it.label.replace('&', ''), keys: keysOf(it), enabled: it.enabled, path: [i, k] })).filter(Boolean) }))));
  ipcMain.on('postern:menu-run', (e, p) => { if (!mine(e) || !signedIn || !Array.isArray(p)) return; const it = top()[p[0]]?.submenu?.items[p[1]]; if (it && it.enabled && it.type !== 'separator') it.click({}, win, win.webContents); });
  ipcMain.on('postern:theme', (e, t) => {
    if (!mine(e) || !t || !['dark', 'light'].includes(t.mode) || !HEX.test(t.bar) || !HEX.test(t.text)) return;
    const old = readConf(); if (JSON.stringify(old.theme) !== JSON.stringify({ mode: t.mode, bar: t.bar, text: t.text })) writeConf({ ...old, theme: { mode: t.mode, bar: t.bar, text: t.text } });
    nativeTheme.themeSource = t.mode; if (ownBar) { try { win.setTitleBarOverlay(barColors()); } catch { /* not on this system */ } }
  });
  // Desktop notifications for the mock sharing indicator. Text only, from our own window, a few per minute.
  const notified = [];
  ipcMain.on('postern:notify', (e, title, body) => {
    if (!win || e.sender !== win.webContents || !signedIn || typeof title !== 'string' || typeof body !== 'string') return;
    const now = Date.now(); while (notified.length && notified[0] < now - 60_000) notified.shift(); if (notified.length >= 5) return; notified.push(now);
    try { if (Notification.isSupported()) new Notification({ title: title.replace(/[\u0000-\u001f]/g, ' ').slice(0, 80), body: body.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200), silent: false }).show(); } catch { /* no notification service */ }
  });
  ipcMain.on('postern:auth', (e, v) => { if (!win || e.sender !== win.webContents) return; const on = v === true; if (on !== signedIn) { signedIn = on; buildMenu(); } });
  const sys = () => { if (lockMinutes()) lockNow(); };
  powerMonitor.on('lock-screen', sys); powerMonitor.on('suspend', sys);
  app.on('activate', () => { if (!win) createWindow(); });
}).catch((e) => { dialog.showErrorBox('Postern', String(e)); app.quit(); });
