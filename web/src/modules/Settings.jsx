import { CookieJar } from './api/Cookies.jsx';
import { useState, useEffect, useRef } from 'react';
import { api, pickFile, useDocs } from '../api.js';
import { Icon, useToast, PasswordInput, NumBox } from '../ui.jsx';
import { useDialogs } from '../dialogs.jsx';
import { usePrefs, ACTIONS } from './sftp/prefs.js';
import { useAppearance, BRANDS, DEFAULTS } from '../theme.js';
import Backups from './Backups.jsx';
import { TransferSettings } from './sftp/TxOptions.jsx';
import { RecoverySettings } from '../Recovery.jsx';
import { useUi, UI_DEFAULTS } from '../prefs.js';
import PublicServer from './PublicServer.jsx';
import { REGIONS } from './mock/regions.js';
import Usage from './Usage.jsx';
import { findSettings } from './settingsIndex.js';
import { LOG_SIZES, RATES, useMockPrefs, saveMockPrefs } from './mock/mockprefs.js';
import { useUpdateState, UpdateProgress, UpdateCard, toneOn, chime } from '../update.jsx';

const Card = ({ icon, title, children }) => (
  <section style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, padding: 20, marginBottom: 16 }}>
    <h3 style={{ margin: '0 0 12px', display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><Icon n={icon} s={16} c="var(--accent2)" />{title}</h3>{children}
  </section>
);

const Seg = ({ value, onChange, options, label }) => (
  <span className="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={v} type="button" className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => onChange(v)}>{t}</button>)}</span>
);
function Appearance() {
  const [a, set] = useAppearance();
  return (
    <div className="form" style={{ maxWidth: 560, rowGap: 12 }}>
      <label>Mode</label><div><Seg label="Mode" value={a.mode} onChange={(mode) => set({ mode })} options={[['dark', 'Dark'], ['light', 'Light']]} /></div>
      <label>Theme colour</label>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {Object.entries(BRANDS).map(([n, c]) => <button key={n} type="button" className={'swatch' + (a.brand.toLowerCase() === c ? ' on' : '')} style={{ background: c }} title={n} aria-label={'Theme colour ' + n} onClick={() => set({ brand: c })} />)}
        <input type="color" value={a.brand} onChange={(e) => set({ brand: e.target.value })} aria-label="Custom theme colour" title="Custom colour" style={{ width: 34, height: 28, padding: 2 }} />
        <span className="muted">Used for the logo, selection, active tab and progress.</span>
      </div>
      <label>Selection tint</label><div><Seg label="Selection tint" value={a.selection} onChange={(selection) => set({ selection })} options={[['light', 'Light'], ['medium', 'Medium'], ['strong', 'Strong']]} /></div>
      <label>Text contrast</label><div><Seg label="Text contrast" value={a.contrast} onChange={(contrast) => set({ contrast })} options={[['soft', 'Soft'], ['standard', 'Standard'], ['high', 'High']]} /></div>
      <label>Buttons</label><div><Seg label="Buttons" value={a.buttons} onChange={(buttons) => set({ buttons })} options={[['standard', 'Standard blue'], ['theme', 'Theme colour']]} /></div>
      <span /><div><button type="button" className="btn sm" onClick={() => set({ ...DEFAULTS, mode: a.mode })}>Reset to defaults</button></div>
    </div>);
}

function FileTypes() {
  const { prefs, setAssoc, setDefault } = usePrefs(); const [ext, setExt] = useState('');
  const rows = Object.entries(prefs.assoc).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className="col" style={{ gap: 10 }}>
      <p className="muted" style={{ margin: 0 }}>What double-clicking a file in Transfer does.</p>
      <label className="row" style={{ gap: 8 }}><span style={{ width: 120 }}>Default for all files</span><select value={prefs.default} onChange={(e) => setDefault(e.target.value)} aria-label="Default file action">{Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      {rows.map(([x, a]) => <div key={x} className="row" style={{ gap: 8 }}><code className="mono" style={{ width: 120 }}>.{x}</code>
        <select value={a} onChange={(e) => setAssoc(x, e.target.value)} aria-label={'Action for .' + x}>{Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn sm ghost" onClick={() => setAssoc(x, null)}>Remove</button></div>)}
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); const v = ext.trim().replace(/^\./, '').toLowerCase(); if (/^[\w+-]{1,16}$/.test(v)) { setAssoc(v, prefs.default === 'edit' ? 'preview' : 'edit'); setExt(''); } }}>
        <input placeholder="Add file type, e.g. log" value={ext} onChange={(e) => setExt(e.target.value)} style={{ width: 200 }} aria-label="New file type" /><button className="btn">Add</button></form>
    </div>);
}


const NET_DEFAULTS = { keepCookies: false, timeoutMs: 30000, followRedirects: true, verifySsl: true, maxResponseMB: 20, userAgent: '', proxyMode: 'none', proxyUrl: '', proxyUser: '', proxyPass: '', proxyBypass: 'localhost,127.0.0.1', caPem: '', clientCertPem: '', clientKeyPem: '', clientKeyPass: '', sftpConnectTimeoutSec: 15, sftpKeepaliveSec: 20, sftpRetries: 0, sftpConcurrency: 64, sftpChunkKB: 64 };
function LocalServer() {
  const shell = window.posternShell; const [st, setSt] = useState(null); const [val, setVal] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { shell?.getPort?.().then((r) => { setSt(r); setVal(r.fixed ? String(r.fixed) : ''); }).catch(() => {}); }, []); // eslint-disable-line
  const Sub = ({ children }) => <div style={{ gridColumn: '1 / -1', fontWeight: 650, marginTop: 2 }}>{children}</div>;
  if (!shell?.getPort) return <>
    <Sub>Local server and mocks</Sub>
    <label>Port in use</label><b className="mono">{location.port || '80'}</b>
    <span /><span className="muted">Mocks also answer on their own port, set in Mock sharing. This is the app’s port. In the lite build, choose it when you start the server: <code className="mono">PORT=4000 npm start</code> (or <code className="mono">--port 4000</code> in the installed service).</span></>;
  const apply = async () => { setMsg(''); const n = val.trim() === '' ? 0 : Number(val); if (n !== 0 && !(Number.isInteger(n) && n >= 1024 && n <= 65535)) return setMsg('Use a number from 1024 to 65535, or leave it empty for automatic.'); const r = await shell.setPort(n).catch((e) => ({ error: String(e) })); if (r?.error) setMsg(r.error); };
  return <>
    <Sub>Local server and mocks</Sub>
    <label>Port in use</label><b className="mono">{st ? st.port : '…'}</b>
    <label>Fixed port</label><div className="row" style={{ gap: 8 }}><input type="number" min="1024" max="65535" value={val} placeholder="automatic" onChange={(e) => setVal(e.target.value)} style={{ maxWidth: 160 }} aria-label="Fixed port" /><button className="btn sm" onClick={apply} disabled={!st || String(st.fixed || '') === val.trim()}>Apply and restart</button></div>
    <span /><span className="muted">The sample ERP and the app itself use this port (<code className="mono">http://127.0.0.1:{st?.port}/…</code>). Mock servers have their own fixed port under Mock sharing, so their addresses never depend on this one. Leave empty to let Postern pick (it reuses the last one when free).</span>
    {msg && <><span /><span className="err-text" role="alert">{msg}</span></>}</>;
}
function FakeData() {
  const [v, setV] = useState(() => { try { return localStorage.getItem('dh.mockRegion') || 'mixed'; } catch { return 'mixed'; } });
  return <div className="form"><label htmlFor="fd-region">Language of fake names</label>
    <select id="fd-region" value={v} onChange={(e) => { setV(e.target.value); try { localStorage.setItem('dh.mockRegion', e.target.value); } catch { /* private mode */ } }}>{REGIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
    <span /><span className="muted">For the next mock you create from a sample.</span></div>;
}
function MockDefaults() {
  const p = useMockPrefs(); const toast = useToast(); const save = (x) => saveMockPrefs(x).catch((e) => toast(e.message, 'error'));
  return <div className="form"><label htmlFor="mk-log">Request log length</label><div className="row" style={{ gap: 8 }}><select id="mk-log" data-testid="mk-log" value={p.logMax} onChange={(e) => save({ logMax: Number(e.target.value) })} style={{ width: 170 }}>{LOG_SIZES.map((n) => <option key={n} value={n}>Last {n.toLocaleString()} calls{n === 100 ? ' (default)' : ''}</option>)}</select><span className="muted">For each mock. Kept while Postern is open.</span></div>
    <label htmlFor="mk-rate">Calls per second</label><div className="row" style={{ gap: 8 }}><select id="mk-rate" data-testid="mk-rate" value={p.rate} onChange={(e) => save({ rate: Number(e.target.value) })} style={{ width: 170 }}>{RATES.map((n) => <option key={n} value={n}>{n ? `At most ${n.toLocaleString()}${n === 200 ? ' (default)' : ''}` : 'No limit'}</option>)}</select><span className="muted">For each mock. From the internet always 200.</span></div>
    <label htmlFor="mk-total">Total records in a new mock</label><div className="row" style={{ gap: 8 }}><NumBox id="mk-total" min={1} max={100000} empty={250} value={p.total ?? 250} onChange={(total) => save({ total })} style={{ width: 110 }} /></div>
    <label htmlFor="mk-size">Records per page in a new mock</label><div className="row" style={{ gap: 8 }}><NumBox id="mk-size" min={1} max={10000} empty={100} value={p.size ?? 100} onChange={(size) => save({ size })} style={{ width: 110 }} /></div>
    <span /><span className="muted">For new mocks. Existing ones stay as they are.</span></div>;
}
function Network() {
  const docs = useDocs('settings');
  const saved = docs.items?.find(d => d.id === 'network');
  const [n, setN] = useState(null);
  const [sub, setSub] = useState(() => { try { return localStorage.getItem('dh.netTab') || 'requests'; } catch { return 'requests'; } });
  const pickSub = (t) => { setSub(t); try { localStorage.setItem('dh.netTab', t); } catch { /* ignore */ } };
  useEffect(() => { const h = (e) => pickSub(e.detail); addEventListener('postern:net-tab', h); return () => removeEventListener('postern:net-tab', h); }, []);
  useEffect(() => { if (docs.items && !n) setN({ ...NET_DEFAULTS, ...(saved || {}), id: 'network' }); }, [docs.items]); // eslint-disable-line
  useEffect(() => { if (n && saved && (saved.keepCookies === true) !== n.keepCookies) setN((p) => ({ ...p, keepCookies: saved.keepCookies === true })); }, [saved?.keepCookies]); // eslint-disable-line -- it can also be switched on a response
  const [jar, setJar] = useState(false);
  if (!n) return <div className="skeleton" style={{ height: 120 }} />;
  const set = (p) => { const next = { ...n, ...p }; setN(next); docs.save(next); };
  const Num = (k, lo, hi) => <NumBox id={'net-' + k} min={lo} max={hi} empty={NET_DEFAULTS[k]} value={n[k]} onChange={(v) => set({ [k]: v })} />;
  const Sub = ({ children }) => <div style={{ gridColumn: '1 / -1', fontWeight: 650, marginTop: 2 }}>{children}</div>;
  const File = ({ k, label }) => <><label>{label}</label><div className="row" style={{ gap: 8 }}><button className="btn sm" type="button" onClick={async () => { const f = await pickFile('.pem,.crt,.cer,.key,.txt'); if (f) set({ [k]: await f.text() }); }}>Choose file…</button><span className="muted">{n[k] ? (n[k] === '__keep__' ? 'saved' : 'loaded') : 'none'}</span>{n[k] && <button className="btn sm ghost" type="button" onClick={() => set({ [k]: '' })}>Remove</button>}</div></>;
  const SUBS = [['requests', 'Requests'], ['proxy', 'Proxy'], ['certs', 'Certificates'], ['sftp', 'SFTP'], ['server', 'Local server']];
  const only = (id) => ({ style: { display: sub === id ? undefined : 'none' } });
  return (
    <div>
    <div className="subtabs" role="tablist" aria-label="Network sections">{SUBS.map(([id, t]) => <button key={id} type="button" role="tab" aria-selected={sub === id} className={'subtab' + (sub === id ? ' on' : '')} onClick={() => pickSub(id)}>{t}</button>)}</div>
    <div style={{ maxWidth: 640 }}><div className="form" {...only('requests')}>
      <Sub>Requests (REST &amp; SOAP): defaults, each request can override</Sub>
      <label htmlFor="net-timeoutMs">Timeout (ms)</label>{Num('timeoutMs', 100, 300000)}
      <label htmlFor="net-followRedirects">Follow redirects</label><input id="net-followRedirects" type="checkbox" checked={n.followRedirects} onChange={(e) => set({ followRedirects: e.target.checked })} />
      <label htmlFor="net-verifySsl">Verify SSL certificates</label><input id="net-verifySsl" type="checkbox" checked={n.verifySsl} onChange={(e) => set({ verifySsl: e.target.checked })} />
      <label htmlFor="net-keepCookies" title="Cookies a site sets go along on the next request to that site">Keep cookies between requests</label><div className="row" style={{ gap: 10 }}><input id="net-keepCookies" type="checkbox" checked={n.keepCookies} onChange={(e) => set({ keepCookies: e.target.checked })} /><button type="button" className="btn sm" onClick={() => setJar(true)}>Saved cookies…</button>{jar && <CookieJar onClose={() => setJar(false)} />}</div>
      <label htmlFor="net-maxResponseMB" title="The most a request downloads. Anything larger is cut off.">Max download size (MB)</label>{Num('maxResponseMB', 1, 200)}
      <label htmlFor="net-userAgent">User-Agent</label><input id="net-userAgent" value={n.userAgent} placeholder="(default)" onChange={(e) => set({ userAgent: e.target.value })} />
    </div><div className="form" {...only('proxy')}>
      <Sub>Proxy</Sub>
      <label>Use proxy</label><Seg label="Proxy" value={n.proxyMode} onChange={(proxyMode) => set({ proxyMode })} options={[['none', 'None'], ['system', 'System (env)'], ['custom', 'Custom']]} />
      {n.proxyMode === 'custom' && <>
        <label htmlFor="net-proxyUrl">Proxy URL</label><input id="net-proxyUrl" value={n.proxyUrl} placeholder="http://proxy.corp:8080" onChange={(e) => set({ proxyUrl: e.target.value })} />
        <label htmlFor="net-proxyUser">Username</label><input id="net-proxyUser" value={n.proxyUser} autoComplete="off" onChange={(e) => set({ proxyUser: e.target.value })} />
        <label>Password</label><PasswordInput autoComplete="new-password" value={n.proxyPass === '__keep__' ? '' : n.proxyPass} placeholder={n.proxyPass === '__keep__' ? '(saved — type to replace)' : ''} onChange={(e) => set({ proxyPass: e.target.value })} />
        <label htmlFor="net-proxyBypass">No proxy for</label><input id="net-proxyBypass" value={n.proxyBypass} placeholder="localhost,127.0.0.1,.internal" onChange={(e) => set({ proxyBypass: e.target.value })} />
      </>}
      {n.proxyMode === 'system' && <><span /><span className="muted">Uses HTTP_PROXY / HTTPS_PROXY / NO_PROXY from the environment Postern was started in.</span></>}
    </div><div className="form" {...only('certs')}>
      <Sub>Certificates</Sub>
      <File k="caPem" label="Extra CA certificate" />
      <File k="clientCertPem" label="Client certificate (mTLS)" />
      <File k="clientKeyPem" label="Client private key" />
      {n.clientKeyPem && <><label>Key passphrase</label><PasswordInput autoComplete="new-password" value={n.clientKeyPass === '__keep__' ? '' : n.clientKeyPass} placeholder={n.clientKeyPass === '__keep__' ? '(saved)' : '(none)'} onChange={(e) => set({ clientKeyPass: e.target.value })} /></>}
    </div><div className="form" {...only('sftp')}>
      <Sub>SFTP</Sub>
      <label htmlFor="net-sftpConnectTimeoutSec">Connect timeout (s)</label>{Num('sftpConnectTimeoutSec', 3, 120)}
      <label htmlFor="net-sftpKeepaliveSec">Keep-alive every (s, 0 = off)</label>{Num('sftpKeepaliveSec', 0, 300)}
      <label htmlFor="net-sftpRetries">Connect retries</label>{Num('sftpRetries', 0, 5)}
      <label htmlFor="net-sftpConcurrency">Parallel transfer requests</label>{Num('sftpConcurrency', 1, 128)}
      <label htmlFor="net-sftpChunkKB">Transfer chunk size (KB)</label>{Num('sftpChunkKB', 16, 1024)}
    </div><div className="form" {...only('server')}><LocalServer /></div>
    <p className="muted" style={{ marginTop: 18 }}>Applies to the next request or connection. Secrets are stored encrypted.</p>
    </div></div>
  );
}

// Left navigation, grouped. [id, icon, label]; a string is a group heading.
const SECTIONS = ['Look and feel', ['appearance', 'sun', 'Appearance'], ['interface', 'edit', 'Interface'],
  'Working', ['requests', 'send', 'Requests & history'], ['network', 'globe', 'Network'], ['sharing', 'server', 'Mock sharing'], ['files', 'file', 'File transfer'],
  'Data', ['usage', 'pulse', 'Usage'], ['backup', 'save', 'Backup & restore'],
  'Account', ['account', 'lock', 'Account & security'],
  'Help', ['shortcuts', 'code', 'Shortcuts'], ['about', 'box', 'About & updates']];

const PAGES = Object.fromEntries(SECTIONS.filter((x) => typeof x !== 'string').map((x) => [x[0], x[2]]));

const Toggle = ({ label, hint, checked, onChange }) => (
  <label className="set-toggle"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span><b>{label}</b>{hint && <span className="muted"> {hint}</span>}</span></label>
);
function Interface() {
  const [u, set] = useUi(); const [tone, setTone] = useState(toneOn());
  return (
    <div className="form" style={{ maxWidth: 560, rowGap: 12 }}>
      <label>Zoom</label>
      <div className="row" style={{ gap: 10 }}><input type="range" min="80" max="150" step="5" value={u.zoom} onChange={(e) => set({ zoom: +e.target.value })} aria-label="Interface zoom" style={{ width: 220 }} /><b>{u.zoom}%</b><span className="muted">Scales the whole window.</span></div>
      <label>Density</label><div><Seg label="Density" value={u.density} onChange={(density) => set({ density })} options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} /></div>
      <label>When Postern starts</label><div><Seg label="Start page" value={u.startPage === 'last' ? 'last' : 'home'} onChange={(startPage) => set({ startPage })} options={[['home', 'Open Home'], ['last', 'Where I left off']]} /></div>
      <WindowBar />
      <label>Motion</label><div><Toggle label="Reduce animations" hint="(spinners and transitions stay minimal)" checked={u.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} /></div>
      <label>Updates</label><div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><Toggle label="Soft tone when a new version is found" checked={tone} onChange={(v) => { setTone(v); try { localStorage.setItem('dh.updTone', v ? '1' : '0'); } catch { /* private mode */ } if (v) chime(); }} /></div>
      <span /><div><button type="button" className="btn sm" onClick={() => set({ zoom: UI_DEFAULTS.zoom, density: UI_DEFAULTS.density, reduceMotion: UI_DEFAULTS.reduceMotion })}>Reset</button></div>
    </div>);
}
/** Desktop app on Linux and Windows: who draws the strip with the menu. */
function WindowBar() {
  const shell = window.posternShell; const [st, setSt] = useState(null);
  useEffect(() => { shell?.getShellPrefs?.().then(setSt).catch(() => {}); }, []); // eslint-disable-line
  if (!st?.canOwnBar) return null;
  return <><label>Window bar</label><div><Seg label="Window bar" value={st.ownBar ? 'own' : 'system'} onChange={(v) => shell.setShellPrefs({ systemBar: v === 'system' })} options={[['own', 'Postern’s colours'], ['system', 'System']]} /><div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Needs a restart.</div></div></>;
}
function RequestPrefs() {
  const [u, set] = useUi(); const hist = useDocs('history'); const toast = useToast();
  return (
    <div className="col" style={{ gap: 12, maxWidth: 600 }}>
      <div className="col" style={{ gap: 6 }}>
        <Toggle label="Ask before sending when an environment is active" hint="(a Cancel / Send now bar appears above the request)" checked={u.confirmSend} onChange={(confirmSend) => set({ confirmSend })} />
        <label className="row" style={{ gap: 8, marginLeft: 26, opacity: u.confirmSend ? 1 : .5 }}>Send automatically after
          <NumBox min={0} max={60} empty={0} value={u.confirmSendSecs} disabled={!u.confirmSend} onChange={(confirmSendSecs) => set({ confirmSendSecs })} style={{ width: 64 }} aria-label="Seconds before the request is sent automatically" />
          seconds <span className="muted">(0 = wait until I confirm)</span></label>
      </div>
      <Toggle label="Warn before closing a tab with unsaved changes" checked={u.confirmClose} onChange={(confirmClose) => set({ confirmClose })} />
      <Toggle label="Wrap long lines in responses" hint="(JSON, XML and text bodies)" checked={u.wrapLines} onChange={(wrapLines) => set({ wrapLines })} />
      <div className="col" style={{ gap: 4 }}><div className="row" style={{ gap: 8 }}><label htmlFor="viewer-limit"><b>Response viewer limit</b></label>
        <select id="viewer-limit" value={u.viewerKB} onChange={(e) => set({ viewerKB: Number(e.target.value) })} data-testid="viewer-limit" style={{ flex: 'none', width: 170 }}>
          <option value={512}>512 KB (default)</option><option value={5120}>5 MB</option><option value={51200}>50 MB</option><option value={0}>No limit</option></select></div>
        <span className="muted">Show all loads the rest. Very large responses can slow the app.</span></div>
      <Toggle label="Keep request history" hint="(every sent request is listed under History)" checked={u.keepHistory} onChange={(keepHistory) => set({ keepHistory })} />
      <div className="row" style={{ gap: 8 }}><button className="btn sm" disabled={!hist.items?.length} onClick={async () => { await hist.clear(); toast('History cleared', 'success'); }}>Clear history{hist.items?.length ? ` (${hist.items.length})` : ''}</button>
        </div>
    </div>);
}
const SHORTCUTS = [['Ctrl/⌘ + Enter', 'Send the request'], ['Ctrl/⌘ + S', 'Save the request to a collection'], ['Ctrl/⌘ + T', 'New request tab'], ['Middle-click a tab', 'Close the tab'], ['Drag a tab', 'Reorder tabs'], ['Ctrl/⌘ + F', 'Find in the response, a body or a script (uses the selected text)'], ['Ctrl/⌘ + A', 'Select the whole response'], ['Middle-click a route tab (Mocks)', 'Close the tab'], ['Esc', 'Close a menu or dialog'], ['Double-click a file (SFTP)', 'Run its default action (see File types)'], ['Right-click', 'Context menu on collections, requests and files']];
const Shortcuts = () => (<table className="kv" style={{ maxWidth: 560 }}><tbody>{SHORTCUTS.map(([k, d]) => <tr key={k}><td style={{ width: 230 }}><code className="mono">{k}</code></td><td>{d}</td></tr>)}</tbody></table>);
const REPO_URL = 'https://github.com/infrahomeserver-max/postern/releases/latest/download';
export const INSTALL_CMDS = {
  Linux: { cmd: `curl -fsSL ${REPO_URL}/install.sh | bash`, note: 'Ubuntu / Debian use the .deb, other Linux the AppImage. Add -s -- --apt after bash to update through apt.' },
  macOS: { cmd: `curl -fsSL ${REPO_URL}/install.sh | bash`, note: 'Installs into Applications. The app is not code-signed: allow it on first launch.' },
  Windows: { cmd: `irm ${REPO_URL}/install.ps1 | iex`, note: 'Run in PowerShell. No administrator needed. SmartScreen may warn: More info, then Run anyway.' },
};
function InstallElsewhere() {
  const toast = useToast(); const guess = /Win/i.test(navigator.platform) ? 'Windows' : /Mac/i.test(navigator.platform) ? 'macOS' : 'Linux'; const [os, setOs] = useState(guess);
  const c = INSTALL_CMDS[os];
  const copy = () => { try { navigator.clipboard.writeText(c.cmd); toast('Command copied', 'success'); } catch { toast('Select the command and copy it', 'error'); } };
  return (<div className="col" style={{ gap: 6 }} data-testid="install-elsewhere">
    <div className="row" role="tablist" style={{ gap: 6 }}>{Object.keys(INSTALL_CMDS).map((k) => <button key={k} role="tab" aria-selected={os === k} className={'btn sm' + (os === k ? ' primary' : '')} onClick={() => setOs(k)}>{k}</button>)}</div>
    <div className="row" style={{ gap: 8, alignItems: 'center' }}><code className="mono grow" data-testid="install-cmd" style={{ fontSize: 12, wordBreak: 'break-all' }}>{c.cmd}</code><button className="btn sm" data-testid="install-copy" onClick={copy}><Icon n="copy" s={12} />Copy</button></div>
    <span className="muted" style={{ fontSize: 12 }}>{c.note}</span>
  </div>);
}
function About() {
  const shell = window.posternShell; const plat = /Mac/i.test(navigator.platform) ? '~/Library/Application Support/Postern' : /Win/i.test(navigator.platform) ? '%APPDATA%\\Postern' : '~/.local/share/postern';
  const [pref, setPref] = useState(null); const [busy, setBusy] = useState(false); const [res, setRes] = useState(''); const upd = useUpdateState();
  useEffect(() => { shell?.getShellPrefs?.().then(setPref).catch(() => {}); }, []); // eslint-disable-line
  const check = async () => {
    setBusy(true); setRes('');
    try { const r = await shell.checkUpdates(); setRes(r?.status === 'skipped' ? `Version ${r.version} is available (you skipped it).` : ''); }
    catch { setRes('Could not check.'); } finally { setBusy(false); }
  };
  return (
    <div className="form top" style={{ maxWidth: 640, rowGap: 12 }}>
      <label>Version</label><b>{typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'}</b>
      <label>Updates</label>
      {shell?.checkUpdates ? <div className="col" style={{ gap: 8 }}>
        {upd.phase === 'available' && <UpdateCard st={upd} current={typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''} />}
        <div className="upd-box"><button className="btn" onClick={check} disabled={upd.active || upd.phase === 'installed' || busy}>{upd.active ? 'Updating…' : busy ? 'Checking…' : 'Check for updates'}</button>{upd.text && upd.phase !== 'available' ? <UpdateProgress st={upd} /> : res && <span className="muted" role="status">{res}</span>}</div>
        <Toggle label="Check automatically when Postern starts" hint="(at most once a day; it only contacts github.com)" checked={pref ? pref.autoUpdate : true} onChange={(autoUpdate) => { setPref({ ...(pref || {}), autoUpdate }); shell.setShellPrefs({ autoUpdate }); }} />
        <span className="muted">{pref?.canSelfUpdate ? 'Installed from the card above after a SHA-256 check. Your data is kept.' : 'The card above opens the download page (this copy cannot update itself).'}</span>
      </div> : <span className="muted">Update by running the installer again: <code className="mono">curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash</code></span>}
      <label>Install elsewhere</label><InstallElsewhere />
      <label>Your data</label><span><code className="mono">{plat}</code> <span className="muted">(desktop and lite builds share it)</span></span>
      <label>Source & issues</label><span className="muted">github.com/infrahomeserver-max/postern</span>
      <label>Licence</label><span className="muted">See the LICENSE file in the repository.</span>
    </div>);
}

// Auto sign-out lives in the desktop shell (it needs the OS idle and lock signals), so it only shows there.
function AutoLock() {
  const shell = window.posternShell; const [m, setM] = useState(null);
  useEffect(() => { shell?.getShellPrefs?.().then((p) => setM(p?.autoLockMin ?? 0)).catch(() => {}); }, []); // eslint-disable-line
  if (!shell?.getShellPrefs) return null;
  return (<><label>Auto sign-out</label><div className="col" style={{ gap: 4 }}>
    <select value={m ?? 0} disabled={m === null} onChange={(e) => { const v = Number(e.target.value); setM(v); shell.setShellPrefs({ autoLockMin: v }); }} aria-label="Auto sign-out" style={{ maxWidth: 220 }}>
      {[[0, 'Off'], [5, 'After 5 minutes idle'], [15, 'After 15 minutes idle'], [30, 'After 30 minutes idle'], [60, 'After 60 minutes idle']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    <span className="muted">Also signs you out when the computer locks or sleeps.</span></div></>);
}

export default function Settings({ user }) {
  const ids = SECTIONS.filter(x => typeof x !== 'string').map(x => x[0]);
  const fix = (t) => (t === 'security' ? 'account' : ids.includes(t) ? t : 'about');   // an old saved tab name must never leave the page blank
  const [tab, setTabRaw] = useState(() => { try { return fix(localStorage.getItem('dh.settingsTab')); } catch { return 'about'; } });
  const setTab = (t) => setTabRaw(fix(t));
  const pickTab = (t) => { setTab(t); try { localStorage.setItem('dh.settingsTab', t); } catch { /* ignore */ } };
  const toast = useToast(); const dlg = useDialogs(); const body = useRef(); const [find, setFind] = useState(''); const hits = findSettings(find, PAGES, !!window.posternShell);
  /** Opens the page of a setting, scrolls to it and marks it for a moment. Some pages load first, so it looks a few times. */
  const goTo = (h) => { pickTab(h.page); if (h.sub) { try { localStorage.setItem('dh.netTab', h.sub); } catch { /* private mode */ } } let n = 0;
    const look = () => { if (h.sub) dispatchEvent(new CustomEvent('postern:net-tab', { detail: h.sub })); const el = [...(body.current?.querySelectorAll('label, h3, h4, b, button, strong') || [])].find((e) => e.offsetParent && e.textContent.trim().startsWith(h.name));
      if (!el) { if (++n < 15) setTimeout(look, 100); return; } el.scrollIntoView({ block: 'center' }); el.classList.add('set-found'); setTimeout(() => el.classList.remove('set-found'), 2500); }; setTimeout(look, 50); };
  useEffect(() => { const h = (e) => setTab(e.detail); addEventListener('postern:settings-tab', h); return () => removeEventListener('postern:settings-tab', h); }, []);
  const [pw, setPw] = useState({ current: '', next: '' }); const [busy, setBusy] = useState(false);

  const changePw = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api('/auth/password', { method: 'POST', body: pw }); setPw({ current: '', next: '' }); toast('Password updated', 'success'); }
    catch (x) { toast(x.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="set-wrap">
      <nav className="set-nav" aria-label="Settings sections">
        <input type="search" className="set-find" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFind(''); if (e.key === 'Enter' && hits[0]) goTo(hits[0]); }} placeholder="Find a setting" aria-label="Find a setting" spellCheck={false} />
        {find.trim() ? <div role="group" aria-label="Settings found" className="col" style={{ gap: 2 }}>{hits.map((h) => <button key={h.page + h.name} type="button" className="set-item set-hit" data-testid="set-hit" onClick={() => goTo(h)}><span>{h.name}<span className="muted">{PAGES[h.page]}</span></span></button>)}<span className="muted" role="status" style={{ padding: '8px 10px', fontSize: 12 }}>{hits.length ? '' : 'No setting has these words.'}</span></div>
          : SECTIONS.map((x) => typeof x === 'string' ? <div key={x} className="set-group">{x}</div> : <button key={x[0]} data-tour={'set-' + x[0]} className={'set-item' + (tab === x[0] ? ' active' : '')} aria-current={tab === x[0] ? 'page' : undefined} onClick={() => pickTab(x[0])}><Icon n={x[1]} s={16} />{x[2]}</button>)}
      </nav>
      <div className="set-body" ref={body}>
      <div style={{ maxWidth: 1240 }}>
        {tab === 'appearance' && (<>
        <Card icon="sun" title="Appearance"><Appearance /></Card>
        </>)}
        {tab === 'interface' && (<><Card icon="edit" title="Interface"><Interface /></Card></>)}
        {tab === 'requests' && (<><Card icon="send" title="Requests & history"><RequestPrefs /></Card></>)}
        {tab === 'network' && (<>
        <Card icon="globe" title="Network"><Network /></Card>
        </>)}
        {tab === 'sharing' && <><PublicServer /><Card icon="mock" title="Mocks"><MockDefaults /></Card><Card icon="mock" title="Fake data"><FakeData /></Card></>}
        {tab === 'usage' && (<Card icon="pulse" title="Usage"><Usage dlg={dlg} /></Card>)}
        {tab === 'files' && (<>
        <Card icon="filter" title="Speed limit and name filter"><TransferSettings dlg={dlg} toast={toast} /></Card>
        <Card icon="file" title="Double-click action in Transfer"><FileTypes /></Card>
        </>)}
        {tab === 'backup' && (<>
        <Backups dlg={dlg} toast={toast} />
        <Card icon="link" title="Use with other tools">
          <p className="muted" style={{ marginTop: 0 }}>The backup is Postern's own format, for moving everything between Postern installs. For other tools use standard files:</p>
          <ul className="muted" style={{ margin: '0 0 0 18px', padding: 0, lineHeight: 1.7 }}>
            <li><b>Requests and environments:</b> in Requests, a collection's menu → Export writes a collection file, OpenAPI 3 or a SOAP test project, and an environment has Export too. Postern imports collection, environment, SOAP test project, OpenAPI/Swagger, WSDL and cURL files.</li>
            <li><b>Transfer sites:</b> ⇅ above the site list, for Postern or as XML for other transfer tools. Never with passwords.</li>
            <li><b>Mocks:</b> Postern's format only; other tools cannot read them.</li>
          </ul>
        </Card>
        </>)}
        {tab === 'account' && (<>
        <Card icon="lock" title="Account">
          <form onSubmit={changePw} className="form" style={{ maxWidth: 520 }}>
            <label>Signed in as</label><b>{user.username}</b>
            <label>Current password</label><PasswordInput autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            <label>New password</label><PasswordInput autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder="min 8 characters" />
            <span /><div><button className="btn" disabled={busy || !pw.current || pw.next.length < 8}>Change password</button></div>
          </form>
        </Card>
        <Card icon="undo" title="Forgot password"><RecoverySettings user={user} /></Card>
        <Card icon="shield" title="Sign-out and security">
          <div className="form" style={{ maxWidth: 520, rowGap: 12 }}><AutoLock /></div>
          <ul className="muted" style={{ margin: '12px 0 0', paddingLeft: 18, lineHeight: 1.9 }}>
            <li>Passwords hashed with scrypt; sessions are signed, httpOnly, SameSite=Strict cookies.</li>
            <li>SFTP passwords, keys and passphrases are encrypted at rest with AES-256-GCM (per-user key).</li>
            <li>SSH host keys are pinned on first connect; a changed key blocks the connection.</li>
            <li>Request scripts run in an isolated sandbox with no network or storage access.</li>
          </ul>
        </Card>
        </>)}
        {tab === 'shortcuts' && (<><Card icon="code" title="Keyboard shortcuts"><Shortcuts /></Card></>)}
        {tab === 'about' && (<><Card icon="box" title="About Postern"><About /></Card></>)}
      </div>
      </div>
      {dlg.el}
    </div>
  );
}
