'use strict';
// "Open with" for files in Transfer: the default app or a chosen one on this computer. A file from a server is opened as a private copy, and the page is told when that copy was saved.
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');

// Files that would start something instead of being shown. They are never opened with "default app".
const RUNS = new Set('exe bat cmd com msi msp ps1 psm1 vbs vbe js jse wsf wsh scr pif lnk url hta cpl reg jar sh bash run appimage desktop command app workflow scpt pkg dmg deb rpm apk'.split(' '));
const MAX = 200 * 1024 * 1024; const extOf = (n) => path.extname(String(n)).slice(1).toLowerCase();
const safeName = (n) => { const s = path.basename(String(n || '')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+$/, '_').slice(-180); return s || 'file'; };
const MIME = { txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', xml: 'application/xml', html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', sh: 'application/x-shellscript', py: 'text/x-python', yml: 'application/yaml', yaml: 'application/yaml', ini: 'text/plain', conf: 'text/plain', sql: 'application/sql', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ods: 'application/vnd.oasis.opendocument.spreadsheet', odt: 'application/vnd.oasis.opendocument.text', zip: 'application/zip', gz: 'application/gzip', tar: 'application/x-tar', mp4: 'video/mp4', mp3: 'audio/mpeg' };
const TEXTY = (m) => /^text\/|json|xml|yaml|sql|x-shellscript/.test(m);

/** Splits an Exec line of a .desktop file as the standard says: quotes, backslashes, and %f %F %u %U for the file. No shell is involved. */
function execArgs(line, file) {
  const out = []; let cur = '', has = false, q = false; const s = String(line || '');
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '\\' && i + 1 < s.length) cur += s[++i]; else if (c === '"') q = false; else cur += c; } else if (c === '"') { q = true; has = true; } else if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ''; has = false; } else cur += c; }
  if (has || cur) out.push(cur); let put = false;
  const args = out.flatMap((a) => { if (/^%[fFuU]$/.test(a)) { put = true; return [file]; } if (/^%[ickdDnNvm]$/.test(a)) return []; return [a.replace(/%%/g, '%')]; }); if (args.length && !put) args.push(file); return args;
}
function readDesktop(text) { const o = {}; let on = false; for (const l of String(text).split(/\r?\n/)) { if (l[0] === '[') { on = l.trim() === '[Desktop Entry]'; continue; } const m = on && /^([A-Za-z-]+)\s*=\s*(.*)$/.exec(l); if (m && !(m[1] in o)) o[m[1]] = m[2].trim(); } return o; }
let known = { at: 0, list: [] };
/** The installed apps, read again at most once a minute. */
function linuxApps() { if (Date.now() - known.at > 60000) known = { at: Date.now(), list: readApps() }; return known.list; }
function readApps() {
  const dirs = [process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':'), '/var/lib/flatpak/exports/share', path.join(os.homedir(), '.local/share/flatpak/exports/share'), '/var/lib/snapd/desktop'];
  const all = new Map();
  for (const d of [...new Set(dirs)]) { let names = []; try { names = fs.readdirSync(path.join(d, 'applications')); } catch { continue; }
    for (const n of names) { if (!n.endsWith('.desktop') || all.has(n)) continue; try { const e = readDesktop(fs.readFileSync(path.join(d, 'applications', n), 'utf8')); all.set(n, e.Type === 'Application' && e.Exec && e.Name && e.NoDisplay !== 'true' && e.Hidden !== 'true' && e.Terminal !== 'true' ? { id: n, name: e.Name.slice(0, 80), exec: e.Exec, mime: (e.MimeType || '').split(';').filter(Boolean), cats: e.Categories || '' } : null); } catch { /* unreadable */ } } }
  return [...all.values()].filter(Boolean);
}
/** Apps for a file name on Linux: those that say they open this kind first, then text editors for text. */
function appsFor(name, apps) {
  const mime = MIME[extOf(name)] || (extOf(name) ? '' : 'text/plain'); const fits = (a) => a.mime.includes(mime) || (TEXTY(mime || 'text/plain') && (a.mime.includes('text/plain') || /TextEditor|IDE/.test(a.cats)));
  const s = (l) => l.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })).map(({ id, name: n }) => ({ id, name: n })); const yes = apps.filter((a) => /%[fFuU]/.test(a.exec) && fits(a)); return { fit: s(yes), all: s(apps.filter((a) => /%[fFuU]/.test(a.exec))) };
}

function setup({ ipcMain, shell, dialog, getWin, root, tempRoot, log }) {
  const mine = (e) => { const w = getWin(); return !!w && e.sender === w.webContents; }; const open = new Map(); let recent = [];   // mac: apps chosen in this run
  const start = (cmd, args) => new Promise((res) => { if (log) { fs.appendFileSync(log, JSON.stringify([cmd, ...args]) + '\n'); return res(''); } try { const p = spawn(cmd, args, { detached: true, stdio: 'ignore', shell: false }); p.once('error', (e) => res(e.message)); p.once('spawn', () => { p.unref(); res(''); }); } catch (e) { res(e.message); } });
  async function launch(file, how) {
    if (how === 'default') { if (RUNS.has(extOf(file))) return { error: 'This kind of file starts a program, so Postern does not open it. Choose an app, for example an editor.' }; const err = log ? await start('default', [file]) : await shell.openPath(file); return err ? { error: err } : { ok: true }; }
    if (how === 'choose') {
      if (process.platform === 'win32') { const err = await start(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['shell32.dll,OpenAs_RunDLL', file]); return err ? { error: err } : { ok: true }; }
      const r = await dialog.showOpenDialog(getWin(), { title: 'Choose an app', defaultPath: process.platform === 'darwin' ? '/Applications' : '/usr/bin', properties: ['openFile'], ...(process.platform === 'darwin' ? { filters: [{ name: 'Apps', extensions: ['app'] }] } : {}) }); const a = r.filePaths?.[0]; if (r.canceled || !a) return { cancelled: true };
      if (process.platform === 'darwin') { recent = [{ id: a, name: path.basename(a, '.app') }, ...recent.filter((x) => x.id !== a)].slice(0, 5); const err = await start('/usr/bin/open', ['-a', a, file]); return err ? { error: err } : { ok: true }; }
      const err = await start(a, [file]); return err ? { error: err } : { ok: true };
    }
    if (process.platform === 'darwin') { if (!recent.some((x) => x.id === how)) return { error: 'Choose the app again' }; const err = await start('/usr/bin/open', ['-a', how, file]); return err ? { error: err } : { ok: true }; }
    const app = linuxApps().find((a) => a.id === how); if (!app) return { error: 'This app is no longer installed' }; const [cmd, ...args] = execArgs(app.exec, file); const err = await start(cmd, args); return err ? { error: err } : { ok: true };
  }
  const handle = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => { if (!mine(e)) return null; try { return await fn(...a); } catch (x) { return { error: String(x.message || x).slice(0, 300) }; } });
  handle('postern:apps', (name) => (process.platform === 'linux' ? { platform: 'linux', ...appsFor(String(name), linuxApps()) } : { platform: process.platform, fit: recent, all: [] }));
  handle('postern:open-local', async (rel, how) => {   // the page names a file below the folder that the Local pane shows; links that lead out of it are refused
    const base = await fs.promises.realpath(root); const abs = await fs.promises.realpath(path.join(base, path.normalize('/' + String(rel).replace(/\\/g, '/')))); if (abs !== base && !abs.startsWith(base.endsWith(path.sep) ? base : base + path.sep)) return { error: 'This file is outside your folder' };
    if (!(await fs.promises.stat(abs)).isFile()) return { error: 'Not a file' }; return launch(abs, String(how));
  });
  handle('postern:open-copy', async (name, data, how) => {
    const buf = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data); if (buf.length > MAX) return { error: 'Files over 200 MB are not opened this way. Download it instead.' };
    const id = crypto.randomBytes(9).toString('base64url'); const dir = path.join(tempRoot, id); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const file = path.join(dir, safeName(name)); fs.writeFileSync(file, buf, { mode: 0o600 });
    if (process.platform === 'win32') { try { fs.writeFileSync(file + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch { /* not NTFS */ } }   // so office apps treat it as a downloaded file
    const r = await launch(file, String(how)); if (!r.ok) { fs.rmSync(dir, { recursive: true, force: true }); return r; }
    const hash = () => { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return ''; } }; const o = { dir, file, seen: hash() }; let wait = 0;
    fs.watchFile(file, { interval: 1000 }, (now) => { if (!now.size && !now.mtimeMs) return; clearTimeout(wait); wait = setTimeout(() => { const h = hash(); if (h && h !== o.seen) { o.seen = h; const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('postern:copy-changed', id); } }, 700); }); open.set(id, o); return { ok: true, id };
  });
  handle('postern:read-copy', (id) => { const o = open.get(String(id)); if (!o) return { error: 'The copy is no longer there' }; const b = fs.readFileSync(o.file); return { data: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; });
  const drop = (id) => { const o = open.get(id); if (!o) return; fs.unwatchFile(o.file); open.delete(id); try { fs.rmSync(o.dir, { recursive: true, force: true }); } catch { /* still in use: removed at the next start */ } };
  handle('postern:close-copy', (id) => { drop(String(id)); return true; });
  const clear = () => { for (const id of [...open.keys()]) drop(id); try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch { /* ignore */ } };
  clear(); return { clear };
}
module.exports = { setup, execArgs, readDesktop, appsFor, safeName, RUNS };
