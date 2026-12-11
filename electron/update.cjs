'use strict';
// In-app update check and install. The pure helpers here have no Electron dependency so they can be unit-tested with plain node.
//
// Trust model (same as packaging/install.sh): everything comes from this project's GitHub release over HTTPS. The package is only
// installed if its SHA-256 matches the SHA256SUMS file published next to it, and it is installed by the system package manager
// (apt) after a polkit password prompt; Postern itself never runs as root.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const REPO = 'infrahomeserver-max/postern';
const API = (base) => (base ? `${base}/latest` : `https://api.github.com/repos/${REPO}/releases/latest`);
const DL = (base, tag, file) => (base ? `${base}/download/${tag}/${file}` : `https://github.com/${REPO}/releases/download/${tag}/${file}`);

const validTag = (t) => /^v\d+\.\d+\.\d+$/.test(String(t));
const nums = (v) => String(v).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
function cmpVer(a, b) { const x = nums(a), y = nums(b); for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1; } return 0; }

// "<sha256>  <file>" (or "<sha256> *<file>") lines, as written by sha256sum
function parseSums(text) {
  const m = new Map();
  for (const line of String(text).split(/\r?\n/)) { const r = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line); if (r) m.set(r[2], r[1].toLowerCase()); }
  return m;
}
const debName = (tag, arch) => `Postern-${tag.replace(/^v/, '')}-linux-${arch}.deb`;
const archOf = (a) => (a === 'x64' ? 'amd64' : a === 'arm64' ? 'arm64' : null);

// Can this copy of Postern update itself? Only when it came from the .deb (installed under /opt/Postern) on a system that has dpkg and polkit.
function canSelfUpdate({ platform = process.platform, execPath = process.execPath, arch = process.arch, exists = fs.existsSync } = {}) {
  return platform === 'linux' && !!archOf(arch) && execPath.startsWith('/opt/Postern/') && exists('/usr/bin/dpkg') && exists('/usr/bin/pkexec');
}

// Turns the release text from GitHub into a few plain lines for the update dialog (no markdown, no links, never more than a screenful).
function formatNotes(body) {
  const clean = (t) => t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
  const text = typeof body === 'string' ? body.slice(0, 6000).replace(/\r/g, '') : '';
  let lines = text.split('\n').filter((l) => /^\s*[-*]\s+\S/.test(l)).map((l) => clean(l.replace(/^\s*[-*]\s+/, ''))).filter(Boolean);
  if (!lines.length) { const p = clean(text.split(/\n\s*\n/).find((x) => clean(x)) || ''); lines = p ? [p] : []; }
  const cut = (l) => (l.length > 170 ? l.slice(0, 167).replace(/\s+\S*$/, '') + '…' : l);
  const shown = lines.slice(0, 6).map(cut); if (lines.length > 6) shown.push(`…and ${lines.length - 6} more. See the release notes.`);
  return shown.map((l) => '• ' + l).join('\n');
}

async function latest(fetchFn, base) {
  const r = await fetchFn(API(base)); if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const j = await r.json(); if (!validTag(j.tag_name)) throw new Error('Unexpected release tag from GitHub');
  return { tag: j.tag_name, version: j.tag_name.slice(1), notes: formatNotes(j.body), notesUrl: typeof j.html_url === 'string' && j.html_url.startsWith('https://github.com/') ? j.html_url : `https://github.com/${REPO}/releases` };
}

// Streams a download to disk. `signal` cancels it; if no bytes arrive for `stallMs` it gives up instead of hanging at 1%.
async function downloadTo(fetchFn, url, dest, onProgress, signal, stallMs = 30000) {
  const ctl = new AbortController(); const onAbort = () => ctl.abort(); if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  let stalled = false; let timer; const arm = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ctl.abort(); }, stallMs); };
  arm(); let out;
  try {
    const r = await fetchFn(url, { signal: ctl.signal }); if (!r.ok) throw new Error(`Download failed (${r.status}) for ${path.basename(dest)}`);
    const total = Number(r.headers.get('content-length')) || 0; let done = 0; const t0 = Date.now();
    out = fs.createWriteStream(dest, { mode: 0o644 });
    const reader = r.body.getReader();
    for (;;) {
      const { value, done: end } = await reader.read(); if (end) break; arm(); done += value.length;
      if (!out.write(value)) await new Promise((res) => out.once('drain', res));
      if (onProgress) onProgress(total ? done / total : 0, done, total, done / Math.max(1, Date.now() - t0) * 1000);
    }
    return done;
  } catch (e) {
    if (stalled) throw new Error(`The download stalled: no data for ${Math.round(stallMs / 1000)} seconds. Check your connection and try again.`);
    if (signal?.aborted || ctl.signal.aborted) { const c = new Error('Update cancelled'); c.cancelled = true; throw c; }
    throw e;
  } finally { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); if (out) await new Promise((res) => out.end(res)); }
}
const sha256File = (f) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('error', rej).on('end', () => res(h.digest('hex'))); });

// Download the .deb for `tag`, check it against SHA256SUMS, return its path. Throws on any mismatch; nothing is installed here.
async function fetchPackage({ fetchFn, base, tag, arch, onProgress, signal, stallMs, tmpRoot = os.tmpdir() }) {
  if (!validTag(tag)) throw new Error('Bad version');
  const a = archOf(arch); if (!a) throw new Error('Unsupported CPU: ' + arch);
  const dir = fs.mkdtempSync(path.join(tmpRoot, 'postern-update-')); fs.chmodSync(dir, 0o755);   // apt's sandbox user must be able to read it
  const file = debName(tag, a), deb = path.join(dir, file);
  const sums = parseSums(await (await fetchFn(DL(base, tag, 'SHA256SUMS'), signal ? { signal } : {})).text());
  const want = sums.get(file); if (!want) throw new Error(`${file} is not listed in SHA256SUMS`);
  try { await downloadTo(fetchFn, DL(base, tag, file), deb, onProgress, signal, stallMs); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  const got = await sha256File(deb);
  if (got !== want) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error('Checksum mismatch: the download is damaged or was tampered with. Nothing was installed.'); }
  return { dir, deb, file, sha: got };
}

// The privileged step. A polkit dialog asks for the user's password; `dryRun` (tests) records the command instead.
// Packages from 0.1.4 on ship a small root-owned helper and a polkit entry, so the password prompt reads "Postern needs your
// permission to install an update" instead of a long command line. Older installs fall back to calling apt-get directly.
const HELPER = '/usr/lib/postern/postern-update';
const DEB_PATH = /^\/(var\/)?tmp\/postern-update-[A-Za-z0-9]+\/Postern-[0-9][0-9A-Za-z.\-]*-linux-(amd64|arm64)\.deb$/;
function installCommand(deb, { sha, helper = HELPER, exists = fs.existsSync } = {}) {
  if (sha && /^[0-9a-f]{64}$/.test(sha) && DEB_PATH.test(deb) && exists(helper)) return ['/usr/bin/pkexec', helper, deb, sha];
  return ['/usr/bin/pkexec', '/usr/bin/env', 'DEBIAN_FRONTEND=noninteractive', '/usr/bin/apt-get', 'install', '-y', deb];
}
// If pkexec cannot gain root because this process was started with "no new privileges" (restricted launcher, some sandboxes),
// every setuid helper fails the same way. These routes do not need one: PackageKit asks the system over D-Bus, and a terminal
// window started by the desktop's own terminal service lets you type the password there (Postern never sees it).
const markerFor = (deb) => path.join(path.dirname(deb), '.install-status');
const versionOfDeb = (deb) => (/Postern-(\d+\.\d+\.\d+)-linux/.exec(path.basename(deb)) || [])[1] || '';
// What dpkg says is installed now (read from its database, no command needed), so a successful install is never reported as a failure.
function installedVersion(read = (f) => fs.readFileSync(f, 'utf8')) { try { const m = /^Package: postern\nStatus: install ok installed\n[\s\S]*?^Version: (\S+)/m.exec(read('/var/lib/dpkg/status')); return m ? m[1].replace(/-\d+$/, '') : ''; } catch { return ''; } }
const BLOCKED = /setuid|no_new_privs|new privileges/i;
function fallbackCommands(deb, exists = fs.existsSync) {
  const out = [];
  if (exists('/usr/bin/pkcon')) out.push(['/usr/bin/pkcon', '-y', 'install-local', deb]);
  // The terminal writes the install's exit status to a marker file, because gnome-terminal's own exit code does not reliably carry it.
  if (exists('/usr/bin/gnome-terminal')) out.push(['/usr/bin/gnome-terminal', '--wait', '--', '/bin/bash', '-c', 'echo "Installing Postern. Your system asks for your password here."; sudo apt-get install -y "$1"; s=$?; echo "$s" > "$2" 2>/dev/null; echo; if [ $s -eq 0 ]; then echo "Done. You can close this window."; fi; read -r -p "Press Enter to close" _; exit $s', '_', deb, markerFor(deb)]);
  return out;
}
const runOnce = (run, argv) => new Promise((res) => run(argv[0], argv.slice(1), { timeout: 15 * 60 * 1000 }, (err, _o, stderr) => res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stderr: String(stderr || '').slice(-600) })));
let readStatus; // tests can replace the dpkg status reader
async function installDeb(deb, { dryRun, run = execFile, sha, helper, exists, readFile } = {}) {
  readStatus = readFile || undefined;
  const argv = installCommand(deb, { sha, helper, exists });
  if (dryRun) { fs.writeFileSync(dryRun, argv.join(' ') + '\n'); return { code: 0 }; }
  const first = await runOnce(run, argv);
  if (first.code === 0 || !(first.code === 127 && BLOCKED.test(first.stderr))) return first;
  try { fs.rmSync(markerFor(deb), { force: true }); } catch { /* none */ }
  // Postern's own process can carry "no new privileges" (seen on Ubuntu with Electron). A command started by the user's systemd
  // manager does not, so the normal graphical password dialog can still be used from there.
  if ((exists || fs.existsSync)('/usr/bin/systemd-run')) {
    const viaUser = await runOnce(run, ['/usr/bin/systemd-run', '--user', '--wait', '--collect', '--pipe', '--quiet', ...argv]);
    if (viaUser.code === 0) return { code: 0, via: 'systemd-run' };
    if (viaUser.code === 126) return viaUser;   // the user dismissed the password dialog: do not open a second prompt
  }
  for (const alt of fallbackCommands(deb, exists)) {
    const r = await runOnce(run, alt); if (r.code === 0) return { code: 0, via: alt[0] };
    try { if (fs.readFileSync(markerFor(deb), 'utf8').trim() === '0') return { code: 0, via: alt[0] }; } catch { /* no marker */ }
  }
  const want = versionOfDeb(deb); if (want && installedVersion(readStatus) === want) return { code: 0, via: 'verified' };
  return first;
}
// pkexec exit codes: 126 = the user dismissed the password dialog, 127 = no authentication agent / not authorised
const explainInstall = (r) => (r.code === 0 ? '' : r.code === 127 && BLOCKED.test(String(r.stderr || '')) ? 'This Postern was started in a restricted way (for example from a snap or sandboxed terminal), so the system could not ask for your password. Nothing was installed. Closing Postern and opening it from the applications menu usually fixes this.' : r.code === 126 ? 'The password prompt was cancelled, so nothing was installed.' : r.code === 127 ? 'The administrator password was not accepted, or this desktop could not show a password window. Nothing was installed.' : r.code === 65 ? 'The downloaded file did not match the checked copy, so nothing was installed.' : 'The package manager reported an error.' + (r.stderr ? '\n\n' + r.stderr : ''));

// The last line the system printed, for the failure dialog (so a problem on one computer can be diagnosed). Plain characters only, short.
const technicalNote = (r) => { const l = String(r?.stderr || '').split('\n').map((x) => x.replace(/[^\x20-\x7e]/g, '').trim()).filter(Boolean).pop() || ''; return l ? `System message: ${l.slice(0, 160)} (exit code ${r.code})` : `Exit code ${r?.code}`; };

module.exports = { installedVersion, versionOfDeb, markerFor, fallbackCommands, technicalNote, formatNotes, HELPER, DEB_PATH, installCommand, REPO, validTag, cmpVer, parseSums, debName, archOf, canSelfUpdate, latest, fetchPackage, installDeb, explainInstall, sha256File };
