import { useSidePanel, SideResizer, SideRestore, boxOf, uiZoom } from '../../ui.jsx';
import { useState, useEffect, useCallback, useRef } from 'react';
import { api, uid, download, pickFile } from '../../api.js';
import { Icon, Modal, useToast, Spinner, PasswordInput } from '../../ui.jsx';
import { useDialogs } from '../../dialogs.jsx';
import Session from './Session.jsx';
import { Fold } from '../mock/ui.jsx';
import PanelBar from '../../panelbar.jsx';

const blank = () => ({ id: uid(), name: '', protocol: 'sftp', host: '', port: 22, username: '', authType: 'password', password: '', privateKey: '', passphrase: '', defaultPath: '', folder: '', compress: false });

/* site-manager sitemanager.xml → Postern sites (SFTP entries only) */
function parseSiteXml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Invalid XML');
  const out = [];
  doc.querySelectorAll('Server').forEach(s => {
    const g = (t) => s.querySelector(`:scope > ${t}`);
    if (g('Protocol')?.textContent !== '1') return;
    const passEl = g('Pass'); let password = passEl?.textContent || '';
    if (passEl?.getAttribute('encoding') === 'base64') { try { password = atob(password); } catch { password = ''; } }
    const folder = s.parentElement?.tagName === 'Folder' ? [...s.parentElement.childNodes].find(n => n.nodeType === 3 && n.textContent.trim())?.textContent.trim() || '' : '';
    out.push({ id: uid(), name: g('Name')?.textContent?.trim() || g('Host')?.textContent, host: g('Host')?.textContent || '', port: Number(g('Port')?.textContent) || 22, username: g('User')?.textContent || '', authType: 'password', password, folder });
  });
  return out;
}

const strip = ({ hasPassword, hasKey, hasPassphrase, hasJumpPassword, _updated, hostKey, jumpHostKey, ...s }) => s;

export const PROTOCOLS = [
  { id: 'sftp', label: 'SFTP', port: 22, note: 'Files over SSH. Encrypted; the usual choice for Linux servers.' },
  { id: 'ftp', label: 'FTP', port: 21, note: 'Plain FTP. Nothing is encrypted, including the password. Use only on a trusted network.' },
  { id: 'ftps', label: 'FTPS', port: 21, note: 'FTP with TLS, started on the normal FTP port (explicit). Encrypted.' },
  { id: 'ftps-implicit', label: 'FTPS (implicit)', port: 990, note: 'FTP inside TLS from the first byte, usually port 990. Encrypted.' },
];
const portOf = (id) => PROTOCOLS.find(x => x.id === id)?.port || 22;
const isFtp = (p) => p && p !== 'sftp';

function SiteEditor({ site, isNew, reload, onConnect, onDeleted, busy, dirtyRef }) {
  const clean = (x) => ({ ...x, protocol: x.protocol || 'sftp', password: undefined, privateKey: undefined, passphrase: undefined, jumpPassword: undefined });
  const [draft, setDraft] = useState(clean(site));
  const [saving, setSaving] = useState(false); const toast = useToast(); const dlg = useDialogs();
  useEffect(() => { setDraft(clean(site)); }, [site.id]); // eslint-disable-line
  const set = (p) => setDraft(d => ({ ...d, ...p }));
  const proto = draft.protocol || 'sftp'; const ftp = isFtp(proto); const tls = proto === 'ftps' || proto === 'ftps-implicit';
  const pickProto = (id) => set({ protocol: id, port: Number(draft.port) === portOf(proto) || !draft.port ? portOf(id) : draft.port, ...(id !== 'sftp' ? { authType: 'password' } : {}) });
  const save = async () => { setSaving(true); try { await api(`/sites/${draft.id}`, { method: 'PUT', body: draft }); await reload(); toast('Site saved', 'success'); return true; } catch (e) { toast(e.message, 'error'); } finally { setSaving(false); } };
  const isDirty = JSON.stringify(draft) !== JSON.stringify(clean(site));
  useEffect(() => { if (dirtyRef) dirtyRef.current = { dirty: isDirty, name: draft.name || draft.host || 'this site', save }; return () => { if (dirtyRef) dirtyRef.current = null; }; }); // eslint-disable-line
  const remove = async () => { if (await dlg.confirm('Delete site?', `“${draft.name || draft.host}” and its saved credentials will be removed.`)) { await api(`/sites/${draft.id}`, { method: 'DELETE' }); await reload(); onDeleted(); } };
  const canConnect = draft.host && (draft.username || (ftp && draft.anonymous));
  const num = (k, ph) => <input type="number" min="0" value={draft[k] ?? ''} placeholder={ph} aria-label={k} onChange={(e) => set({ [k]: e.target.value === '' ? '' : Number(e.target.value) })} style={{ width: 110 }} />;
  const note = PROTOCOLS.find(x => x.id === proto)?.note;
  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 24 }} data-testid="site-editor">
      <div className="tx-wrap">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="grow" style={{ minWidth: 0 }}>
            <label className="tx-namelabel" htmlFor="tx-name">Site name</label>
            <input id="tx-name" className="tx-title" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={isNew ? 'e.g. Production web server' : draft.host} aria-label="Site name" />
          </div>
          {draft.hostKey && <span className="chip ok" title={draft.hostKey}><Icon n="shield" s={11} />{ftp ? 'Certificate pinned' : 'Host key pinned'}</span>}</div>

        <div className="tx-card">
          <div className="tx-h">Protocol</div>
          <div className="tx-seg" role="radiogroup" aria-label="Protocol">
            {PROTOCOLS.map(x => <button key={x.id} type="button" role="radio" aria-checked={proto === x.id} className={proto === x.id ? 'on' : ''} data-testid={'proto-' + x.id} onClick={() => pickProto(x.id)}>{x.label}</button>)}
          </div>
          <div className={'tx-note' + (proto === 'ftp' ? ' warn' : '')}><Icon n={proto === 'ftp' ? 'eyeoff' : 'lock'} s={12} /> {note}</div>
        </div>

        <div className="tx-card">
          <div className="tx-h">Server</div>
          <div className="tx-grid">
            <label>Host</label><input value={draft.host} onChange={(e) => set({ host: e.target.value })} placeholder={ftp ? 'ftp.example.com' : 'sftp.example.com'} aria-label="Host" autoComplete="off" />
            <label>Port</label><input type="number" value={draft.port} onChange={(e) => set({ port: Number(e.target.value) })} style={{ width: 110 }} aria-label="Port" />
            <label>Base folder</label><input value={draft.defaultPath} onChange={(e) => set({ defaultPath: e.target.value })} placeholder="/var/www  (optional)" />
          </div>
        </div>

        <div className="tx-card">
          <div className="tx-h">Login</div>
          <div className="tx-grid">
            {ftp && <><label>Anonymous</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!draft.anonymous} onChange={(e) => set({ anonymous: e.target.checked })} />Log in without a username (public FTP)</label></>}
            {!(ftp && draft.anonymous) && <><label>Username</label><input value={draft.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" aria-label="Username" /></>}
            {!ftp && <><label>Sign in with</label><select value={draft.authType} onChange={(e) => set({ authType: e.target.value })}><option value="password">Password</option><option value="key">Private key</option><option value="agent">SSH agent</option><option value="interactive">Password + one-time code</option></select></>}
            {!ftp && draft.authType === 'agent' && <><span /><span className="muted">Uses the keys loaded in your SSH agent (ssh-agent, Pageant, or the Windows OpenSSH agent). Nothing secret is stored in Postern.</span></>}
            {!ftp && draft.authType === 'interactive' && <><label>Code prompt</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={draft.askCode !== false} onChange={(e) => set({ askCode: e.target.checked })} />Ask for a one-time code each time I connect</label></>}
            {!(ftp && draft.anonymous) && (ftp || draft.authType === 'password' || draft.authType === 'interactive') && <><label>Password</label><PasswordInput autoComplete="new-password" value={draft.password ?? ''} placeholder={draft.hasPassword ? '•••••••• (saved, leave blank to keep)' : ''} onChange={(e) => set({ password: e.target.value })} aria-label="Password" /></>}
            {!ftp && draft.authType === 'key' && <>
              <label>Private key</label><div className="col" style={{ gap: 6 }}><textarea rows={4} value={draft.privateKey ?? ''} onChange={(e) => set({ privateKey: e.target.value })} placeholder={draft.hasKey ? '(saved — paste to replace)' : '-----BEGIN OPENSSH PRIVATE KEY-----'} style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }} />
                <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={async () => { const f = await pickFile(); if (f) set({ privateKey: await f.text() }); }}>Load key file…</button></div>
              <label>Passphrase</label><PasswordInput autoComplete="new-password" value={draft.passphrase ?? ''} placeholder={draft.hasPassphrase ? '(saved)' : 'optional'} onChange={(e) => set({ passphrase: e.target.value })} /></>}
          </div>
        </div>

        <Fold id="tx-adv" defaultOpen={false} title="Advanced" hint={ftp ? 'timeouts, keep-alive, encoding, TLS' : 'timeouts, keep-alive, compression, jump host'}>
          <div className="tx-grid" data-testid="tx-advanced">
            <label>Timeout</label><div className="row" style={{ gap: 8 }}>{num('timeoutSec', 'default')}<span className="muted">seconds to wait while connecting</span></div>
            <label>Keep-alive</label><div className="row" style={{ gap: 8 }}>{num('keepaliveSec', 'default')}<span className="muted">seconds between pings (0 = off)</span></div>
            <label>Retries</label><div className="row" style={{ gap: 8 }}>{num('retries', 'default')}<span className="muted">extra attempts if the connection fails (0–5)</span></div>
            {!ftp && <><label>Compression</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!draft.compress} onChange={(e) => set({ compress: e.target.checked })} />Compress the SSH stream <span className="muted">(helps on slow links with text files)</span></label></>}
            {tls && <><label>Certificate</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!draft.insecureTls} onChange={(e) => set({ insecureTls: e.target.checked })} />Accept an untrusted certificate <span className="muted">(self-signed servers; the certificate is pinned on first use)</span></label></>}
            {ftp && <><label>File names</label><select value={draft.encoding || 'utf8'} onChange={(e) => set({ encoding: e.target.value })} style={{ width: 220 }}><option value="utf8">UTF-8 (default)</option><option value="latin1">Legacy 8-bit (Latin-1)</option></select></>}
            {!ftp && <><label>Jump host</label><div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 6 }}><input className="grow" value={draft.jumpHost || ''} onChange={(e) => set({ jumpHost: e.target.value })} placeholder="bastion.example.com  (optional)" aria-label="Jump host" /><input type="number" style={{ width: 80 }} value={draft.jumpPort ?? 22} onChange={(e) => set({ jumpPort: Number(e.target.value) })} aria-label="Jump port" /></div>
              {draft.jumpHost && <div className="row" style={{ gap: 6 }}><input className="grow" value={draft.jumpUser || ''} onChange={(e) => set({ jumpUser: e.target.value })} placeholder="jump user (default: same as above)" aria-label="Jump user" />
                <PasswordInput className="grow" autoComplete="new-password" value={draft.jumpPassword ?? ''} placeholder={draft.hasJumpPassword ? '(password saved)' : 'jump password (or the key above)'} onChange={(e) => set({ jumpPassword: e.target.value })} aria-label="Jump password" /></div>}
              <span className="muted" style={{ fontSize: 11.5 }}>Connects to the jump host first, then on to the server through it.</span></div></>}
            <label>Group</label><input value={draft.folder} onChange={(e) => set({ folder: e.target.value })} placeholder="optional, groups sites in the list" />
            <label>Notes</label><textarea rows={2} value={draft.notes || ''} onChange={(e) => set({ notes: e.target.value })} placeholder="optional" />
          </div>
        </Fold>

        <div className="row" style={{ marginTop: 16 }}>
          {!isNew && <button className="btn danger" onClick={remove}><Icon n="trash" s={13} />Delete</button>}
          <span className="grow" />
          <button className="btn" onClick={save} disabled={saving || !draft.host}>Save</button>
          <button className="btn primary" data-testid="save-connect" disabled={busy || !canConnect} onClick={async () => { if (await save()) onConnect(draft.id); }}>{busy ? <Spinner /> : 'Save & Connect'}</button>
        </div>
        <p className="muted" style={{ fontSize: 11.5 }}><Icon n="lock" s={11} /> Passwords, keys and passphrases are encrypted at rest (AES-256-GCM) and never sent back to the browser.</p>
      </div>
      {dlg.el}
    </div>
  );
}

const T_SITE = 'application/x-postern-site';
function SitesSidebar({ panel, sites, editing, setEditing, connect, busy, reload, onNew, quick, setQuick, saveQuick, setSaveQuick, sessions }) {
  const toast = useToast(); const dlg = useDialogs();
  const [search, setSearch] = useState(''); const q = search.trim().toLowerCase();
  const [meta, setMeta] = useState(() => { try { const v = JSON.parse(localStorage.getItem('dh.siteTree') || '{}'); return { folders: v.folders || [], closed: v.closed || [] }; } catch { return { folders: [], closed: [] }; } });
  const persist = (n) => { setMeta(n); try { localStorage.setItem('dh.siteTree', JSON.stringify(n)); } catch { /* ignore */ } };
  const [over, setOver] = useState(''); const [menu, setMenu] = useState(null);
  useEffect(() => { if (!menu) return undefined; const h = (e) => { if (!e.target.closest?.('.tree-menu')) setMenu(null); }; addEventListener('mousedown', h); return () => removeEventListener('mousedown', h); }, [menu]);
  const importFile = async () => {
    const f = await pickFile('.xml,.json'); if (!f) return;
    try {
      const t = await f.text(); const items = t.trim().startsWith('<') ? parseSiteXml(t) : JSON.parse(t).sites || JSON.parse(t);
      if (!Array.isArray(items) || !items.length) throw new Error('No sites found in that file');
      await api('/sites/bulk', { method: 'POST', body: { items: items.map(s => ({ ...strip(s), id: s.id || uid() })) } });
      await reload(); toast(`Imported ${items.length} site(s)`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  };
  const exportSites = () => download('devhub-sites.json', JSON.stringify({ devhub: 'sites', note: 'Passwords and keys are not exported', sites: sites.map(strip) }, null, 2));
  const live = new Set(sessions.map(s => s.siteId));
  const shown = (sites || []).filter(s => !q || (s.name + ' ' + s.host + ' ' + s.username + ' ' + (s.folder || '')).toLowerCase().includes(q));
  const names = [...new Set([...meta.folders, ...(sites || []).map(s => s.folder).filter(Boolean)])].filter(n => !q || shown.some(s => s.folder === n)).sort((a, b) => a.localeCompare(b));
  const isOpen = (n) => q || !meta.closed.includes(n);
  const flip = (n) => persist({ ...meta, closed: meta.closed.includes(n) ? meta.closed.filter(x => x !== n) : [...meta.closed, n] });
  const moveSite = async (id, folder) => { const s = sites.find(x => x.id === id); if (!s || (s.folder || '') === folder) return; try { await api(`/sites/${id}`, { method: 'PUT', body: { ...strip(s), folder } }); await reload(); } catch (e) { toast(e.message, 'error'); } };
  const newFolder = async () => { const n = (await dlg.prompt('New folder', '', 'e.g. Production'))?.trim(); if (!n) return; if (names.includes(n)) { toast('A folder with that name exists'); return; } persist({ ...meta, folders: [...meta.folders, n] }); };
  const renameFolder = async (n) => { const to = (await dlg.prompt('Rename folder', n))?.trim(); if (!to || to === n) return; for (const s of (sites || []).filter(x => x.folder === n)) await api(`/sites/${s.id}`, { method: 'PUT', body: { ...strip(s), folder: to } }); persist({ ...meta, folders: meta.folders.map(x => (x === n ? to : x)) }); await reload(); };
  const deleteFolder = async (n) => { const c = (sites || []).filter(x => x.folder === n).length; if (!(await dlg.confirm('Delete folder?', c ? `“${n}” goes away. Its ${c} site${c === 1 ? '' : 's'} stay, listed without a folder.` : `“${n}” is empty.`, false))) return; for (const s of (sites || []).filter(x => x.folder === n)) await api(`/sites/${s.id}`, { method: 'PUT', body: { ...strip(s), folder: '' } }); persist({ ...meta, folders: meta.folders.filter(x => x !== n) }); await reload(); };
  const row = (s, nested) => (
    <div key={s.id} className={'tree-item' + (editing === s.id ? ' active' : '')} draggable data-testid="site-row" onDragStart={(e) => { e.dataTransfer.setData(T_SITE, s.id); e.dataTransfer.effectAllowed = 'move'; }}
      onClick={() => setEditing(s.id)} onDoubleClick={() => connect(s.id)} title="Double-click to connect. Drag onto a folder to move it." style={{ padding: '6px 8px', paddingLeft: nested ? 22 : 8 }}>
      <Icon n={live.has(s.id) ? 'check' : 'server'} s={14} c={live.has(s.id) ? 'var(--ok)' : 'var(--muted)'} />
      <div className="grow" style={{ minWidth: 0 }}><div className="ellipsis">{s.name || s.host}</div><div className="muted mono ellipsis" style={{ fontSize: 11 }}>{s.username || 'anonymous'}@{s.host}</div></div>
      <span className="chip" style={{ fontSize: 9.5, padding: '0 5px' }}>{s.protocol === 'ftp' ? 'FTP' : isFtp(s.protocol) ? 'FTPS' : 'SFTP'}</span>
      <span className="acts"><button className="btn sm" disabled={busy} onClick={(e) => { e.stopPropagation(); connect(s.id); }}>Connect</button></span></div>);
  if (panel.collapsed) return <SideRestore p={panel} />;
  return (<>
    <aside className="side" aria-label="Sites" style={{ width: panel.w }}>
      <div className="row" style={{ padding: '10px 12px 0' }}><b className="grow">Sites</b></div>
      <PanelBar search={search} setSearch={setSearch} placeholder="Search sites" onHide={panel.toggle} onCollapse={() => persist({ ...meta, closed: names })}
        plus={[{ label: 'New site', icon: 'plus', run: onNew }, { label: 'New folder', icon: 'folder', run: newFolder }]}
        more={[{ label: 'Import sites…', icon: 'upload', run: importFile }, { label: 'Export sites (no secrets)', icon: 'download', run: exportSites, disabled: !sites?.length }]} />
      <div className="col" style={{ overflow: 'auto', padding: '0 6px 6px', flex: 1 }}>
        {sites === null ? <div className="skeleton" style={{ height: 40, margin: 4 }} /> : !sites.length && !names.length ? <div className="muted" style={{ padding: 10 }}>No saved sites yet. Use + to create one, or import a site-manager file.</div> : <>
          {names.map(n => <div key={n} data-testid="site-folder">
            <div className={'tree-item mt-folder' + (over === n ? ' drop' : '')} onClick={() => flip(n)} onDragOver={(e) => { if ([...e.dataTransfer.types].includes(T_SITE)) { e.preventDefault(); setOver(n); } }} onDragLeave={() => setOver('')}
              onDrop={(e) => { e.preventDefault(); setOver(''); moveSite(e.dataTransfer.getData(T_SITE), n); }}>
              <span className="muted" style={{ width: 12 }}>{isOpen(n) ? '▾' : '▸'}</span><Icon n="folder" s={14} c="var(--accent2)" /><b className="grow ellipsis">{n}</b><span className="muted" style={{ fontSize: 10.5 }}>{shown.filter(s => s.folder === n).length}</span>
              <button type="button" className="icon-btn tree-more" aria-label={'Menu for folder ' + n} onClick={(e) => { e.stopPropagation(); const r = boxOf(e.currentTarget); setMenu({ n, x: r.left, y: r.bottom + 2 }); }}><Icon n="dots" s={14} /></button>
            </div>
            {isOpen(n) && shown.filter(s => s.folder === n).map(s => row(s, true))}
            {isOpen(n) && !shown.some(s => s.folder === n) && <div className="muted" style={{ fontSize: 11.5, padding: '3px 22px' }}>Empty. Drag a site here.</div>}
          </div>)}
          {names.length > 0 && <div className={'tree-item mt-folder' + (over === '__none' ? ' drop' : '')} onDragOver={(e) => { if ([...e.dataTransfer.types].includes(T_SITE)) { e.preventDefault(); setOver('__none'); } }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); moveSite(e.dataTransfer.getData(T_SITE), ''); }}><span style={{ width: 12 }} /><Icon n="server" s={14} c="var(--muted)" /><span className="grow muted">No folder</span></div>}
          {shown.filter(s => !s.folder).map(s => row(s, names.length > 0))}
          {q && !shown.length && <div className="muted" style={{ padding: 10 }}>No match.</div>}
        </>}
      </div>
      {menu && <div className="tree-menu" role="menu" style={{ left: Math.min(menu.x, innerWidth / uiZoom() - 230), top: menu.y }}>
        <button role="menuitem" className="mi" onClick={() => { const n = menu.n; setMenu(null); renameFolder(n); }}><Icon n="edit" s={13} />Rename folder…</button>
        <button role="menuitem" className="mi" style={{ color: 'var(--err)' }} onClick={() => { const n = menu.n; setMenu(null); deleteFolder(n); }}><Icon n="trash" s={13} />Delete folder</button></div>}
      {dlg.el}
      <Fold id="sftp-quick" title="Quick connect" defaultOpen={false}><form className="col" style={{ gap: 6, padding: 10 }} onSubmit={(e) => { e.preventDefault(); connect(null, quick); }}>
        <b data-tour="sftp-quick" style={{ fontSize: 12 }}>Quick connect</b>
        <select value={quick.protocol} aria-label="Quick protocol" data-testid="quick-protocol" onChange={(e) => setQuick({ ...quick, protocol: e.target.value, port: portOf(e.target.value) })}>{PROTOCOLS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        <div className="row"><input className="grow" placeholder="Host" value={quick.host} onChange={(e) => setQuick({ ...quick, host: e.target.value })} aria-label="Quick host" /><input type="number" style={{ width: 62 }} value={quick.port} onChange={(e) => setQuick({ ...quick, port: e.target.value })} aria-label="Quick port" /></div>
        <input placeholder="Username" value={quick.username} onChange={(e) => setQuick({ ...quick, username: e.target.value })} autoComplete="off" aria-label="Quick username" />
        <PasswordInput placeholder="Password" value={quick.password} onChange={(e) => setQuick({ ...quick, password: e.target.value })} autoComplete="off" aria-label="Quick password" />
        <label className="row" style={{ gap: 6, fontSize: 12 }}><input type="checkbox" checked={saveQuick} onChange={(e) => setSaveQuick(e.target.checked)} />Save as site (password stored encrypted)</label>
        <button className="btn primary" style={{ justifyContent: 'center' }} disabled={busy || !quick.host || !quick.username}>{busy ? <Spinner /> : 'Connect'}</button>
      </form></Fold>
    </aside>
    <SideResizer p={panel} />
  </>);
}

export default function Sftp({ active }) {
  const dirtyRef = useRef(null);
  const toast = useToast(); const dlg = useDialogs(); const panel = useSidePanel('sftp', 340, active);
  const [sites, setSites] = useState(null); const [cfg, setCfg] = useState({ localEnabled: false });
  const [sessions, setSessions] = useState([]); const [cur, setCur] = useState(null);
  const [editing, setEditing] = useState(null); const [fresh, setFresh] = useState(null); const [busy, setBusy] = useState(false);
  const [quick, setQuick] = useState({ protocol: 'sftp', host: '', port: 22, username: '', password: '' }); const [saveQuick, setSaveQuick] = useState(false);

  const reload = useCallback(() => api('/sites').then(setSites), []);
  useEffect(() => { reload().catch(() => setSites([])); api('/sftp/config').then(setCfg).catch(() => {}); const h = (e) => { if (e.detail === 'site') reload().catch(() => {}); }; addEventListener('postern:docs-changed', h); return () => removeEventListener('postern:docs-changed', h); }, [reload]);

  const connect = async (siteId, adhoc, retry = true) => {
    setBusy(true);
    try {
      if (!siteId && adhoc && saveQuick) {            // persist quick-connect as a site first; secrets are encrypted server-side
        const site = { ...blank(), name: adhoc.host, protocol: adhoc.protocol || 'sftp', host: adhoc.host, port: Number(adhoc.port) || 22, username: adhoc.username, password: adhoc.password };
        await api(`/sites/${site.id}`, { method: 'PUT', body: site }); await reload(); setSaveQuick(false); setQuick(q => ({ ...q, password: '' })); siteId = site.id; adhoc = null;
        toast('Saved as a site (password encrypted)', 'success');
      }
      let code;
      const st = siteId && sites.find(s => s.id === siteId);
      if (st && st.authType === 'interactive' && st.askCode !== false) { code = await dlg.prompt('Verification code', '', 'One-time code from your authenticator'); if (code === null || code === undefined) { setBusy(false); return; } }
      const r = await api('/sftp/connect', { method: 'POST', body: siteId ? { siteId, code } : { adhoc } });
      setSessions(s => [...s, { ...r, siteId }]); setCur(r.sid);
      if (r.newHostKey) { toast('Host key saved (trust on first use)', 'success'); reload(); }
    } catch (e) {
      if ((e.code === 'HOST_KEY_CHANGED' || e.code === 'JUMP_KEY_CHANGED') && siteId && retry) {
        const site = sites.find(s => s.id === siteId);
        if (await dlg.confirm('⚠ Host key or certificate changed', 'The server presented a different SSH host key (or TLS certificate) than the one saved for this site. This can mean a man-in-the-middle attack — or that the server was reinstalled. Only continue if you expected this.')) {
          await api(`/sites/${siteId}`, { method: 'PUT', body: { ...site, [e.code === 'JUMP_KEY_CHANGED' ? 'jumpHostKey' : 'hostKey']: '' } }); await reload(); return connect(siteId, null, false);
        }
      } else toast(e.message, 'error');
    } finally { setBusy(false); }
  };
  const disconnect = async (sid) => {
    await api(`/sftp/${sid}/disconnect`, { method: 'POST' }).catch(() => {});
    setSessions(s => { const n = s.filter(x => x.sid !== sid); if (cur === sid) setCur(n[n.length - 1]?.sid || null); return n; });
  };
  const site = fresh || sites?.find(s => s.id === editing) || null;
  // leaving a site form with edits asks first: Save, Discard or Cancel
  const guard = async (go) => {
    const d = dirtyRef.current; if (!d?.dirty) return go();
    const a = await dlg.choose('Save changes?', `“${d.name}” has unsaved changes.`, [{ id: 'save', label: 'Save', kind: 'primary' }, { id: 'discard', label: 'Discard', kind: 'danger' }, { id: 'cancel', label: 'Cancel' }]);
    if (a === 'cancel' || !a) return; if (a === 'save' && !(await d.save())) return; go();
  };
  const pickSite = (id) => guard(() => { setFresh(null); setEditing(id); setCur(null); });
  const showEditor = !cur || !sessions.length;

  return (
    <>
      <SitesSidebar panel={panel} sites={sites} editing={fresh?.id || editing} setEditing={pickSite} connect={(id, a) => { setCur(null); return connect(id, a); }} busy={busy} reload={reload} sessions={sessions}
        onNew={() => guard(() => { const d = blank(); setFresh(d); setEditing(null); setCur(null); })} quick={quick} setQuick={setQuick} saveQuick={saveQuick} setSaveQuick={setSaveQuick} />
      <div className="col grow" style={{ minWidth: 0 }}>
        {sessions.length > 0 && (
          <div className="tabs" style={{ background: 'var(--panel)' }}>
            {sessions.map(s => <div key={s.sid} className={'tab' + (cur === s.sid ? ' active' : '')} onClick={() => setCur(s.sid)} style={{ cursor: 'pointer' }}>
              <Icon n="server" s={13} />{s.name}<button className="icon-btn" style={{ padding: 1 }} onClick={(e) => { e.stopPropagation(); disconnect(s.sid); }} aria-label="Disconnect"><Icon n="x" s={12} /></button></div>)}
            <button className="tab" onClick={() => setCur(null)} aria-label="Site editor" title="Back to site editor"><Icon n="gear" s={13} /></button>
          </div>)}
        {sessions.map(s => <Session key={s.sid} sess={s} localEnabled={cfg.localEnabled} active={active && cur === s.sid} onClose={() => disconnect(s.sid)} />)}
        {showEditor && (site ? <SiteEditor key={site.id} dirtyRef={dirtyRef} site={site} isNew={!!fresh} reload={async () => { await reload(); }} busy={busy}
          onConnect={(id) => { setFresh(null); setEditing(id); connect(id); }} onDeleted={() => { setFresh(null); setEditing(null); }} />
          : <div className="empty grow"><div><Icon n="server" s={34} c="var(--muted)" /><h3>File transfer</h3><p className="muted" style={{ maxWidth: 420 }}>Double-click a saved site to connect, create a new one, import a site-manager file, or use Quick connect. Saved passwords are encrypted.</p></div></div>)}
      </div>
      {dlg.el}
    </>
  );
}
