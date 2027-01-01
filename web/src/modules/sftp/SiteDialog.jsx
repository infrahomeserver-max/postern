import { useRef, useState } from 'react';
import { api, pickFile } from '../../api.js';
import { Icon, Modal, useToast, Spinner, PasswordInput } from '../../ui.jsx';
import { useDialogs } from '../../dialogs.jsx';
import { folderOf, stored } from '../../folders.js';

export const PROTOCOLS = [
  { id: 'sftp', label: 'SFTP', port: 22, note: 'Files over SSH. Encrypted; the usual choice for Linux servers.' },
  { id: 'ftp', label: 'FTP', port: 21, note: 'Plain FTP. Nothing is encrypted, including the password. Use only on a trusted network.' },
  { id: 'ftps', label: 'FTPS', port: 21, note: 'FTP with TLS, started on the normal FTP port (explicit). Encrypted.' },
  { id: 'ftps-implicit', label: 'FTPS (implicit)', port: 990, note: 'FTP inside TLS from the first byte, usually port 990. Encrypted.' },
];
export const portOf = (id) => PROTOCOLS.find(x => x.id === id)?.port || 22;
export const isFtp = (p) => p && p !== 'sftp';

/** The form of one site, in a window over the page. */
export default function SiteDialog({ site, isNew, folders, reload, onConnect, onClose, onDelete, busy }) {
  const clean = (x) => ({ ...x, protocol: x.protocol || 'sftp', password: undefined, privateKey: undefined, passphrase: undefined, jumpPassword: undefined });
  const [draft, setDraft] = useState(clean(site));
  const [saving, setSaving] = useState(false); const toast = useToast(); const dlg = useDialogs();
  const set = (p) => setDraft(d => ({ ...d, ...p }));
  const proto = draft.protocol || 'sftp'; const ftp = isFtp(proto); const tls = proto === 'ftps' || proto === 'ftps-implicit';
  const pickProto = (id) => set({ protocol: id, port: Number(draft.port) === portOf(proto) || !draft.port ? portOf(id) : draft.port, ...(id !== 'sftp' ? { authType: 'password' } : {}) });
  const save = async () => { setSaving(true); try { await api(`/sites/${draft.id}`, { method: 'PUT', body: draft }); setBase(JSON.stringify(draft)); await reload(); toast('Site saved', 'success'); return true; } catch (e) { toast(e.message, 'error'); return false; } finally { setSaving(false); } };
  const [base, setBase] = useState(() => JSON.stringify(clean(site))); const isDirty = JSON.stringify(draft) !== base;
  const asking = useRef(false);
  // closing with changes asks first: Save, Discard or Cancel
  const close = async () => {
    if (asking.current || busy) return; if (!isDirty) return onClose(); asking.current = true;
    const a = await dlg.choose('Save changes?', `“${draft.name || draft.host || 'This site'}” has unsaved changes.`, [{ id: 'save', label: 'Save', kind: 'primary' }, { id: 'discard', label: 'Discard', kind: 'danger' }, { id: 'cancel', label: 'Cancel' }]);
    setTimeout(() => { asking.current = false; }, 0); if (a === 'discard' || (a === 'save' && await save())) onClose();
  };
  const remove = async () => { asking.current = true; const yes = await dlg.confirm('Delete site?', `“${site.name || site.host}” and its saved credentials will be removed.`); setTimeout(() => { asking.current = false; }, 0); if (yes) onDelete(site); };
  const pickFolder = async (v) => { if (v !== '__new') return set({ folder: stored(v) }); asking.current = true; const n = (await dlg.prompt('New folder', '', 'e.g. Production'))?.trim(); setTimeout(() => { asking.current = false; }, 0); if (n) set({ folder: stored(folders.find((x) => x.toLowerCase() === n.toLowerCase()) || n) }); };
  const names = [...new Set([...folders, folderOf(draft)])];
  const canConnect = draft.host && (draft.username || (ftp && draft.anonymous));
  const num = (k, ph) => <input type="number" min="0" value={draft[k] === -1 || (k === 'timeoutSec' && !draft[k]) ? '' : draft[k] ?? ''} placeholder={ph} aria-label={k} onChange={(e) => set({ [k]: e.target.value === '' ? '' : Number(e.target.value) })} style={{ width: 110 }} />;
  const [tab, setTab] = useState('general'); const advanced = ['timeoutSec', 'keepaliveSec', 'retries'].some((k) => draft[k] !== undefined && draft[k] !== '' && draft[k] !== -1 && !(k === 'timeoutSec' && !draft[k])) || !!(draft.compress || draft.insecureTls || draft.jumpHost || draft.notes || (ftp && draft.encoding === 'latin1'));
  const note = PROTOCOLS.find(x => x.id === proto)?.note;
  return (
    <>
      <Modal title={isNew ? 'New site' : 'Edit site'} onClose={close} footer={<>
        {!isNew && <button className="btn danger" data-testid="site-delete" onClick={remove}><Icon n="trash" s={13} />Delete</button>}
        <span className="grow" />
        <button className="btn" onClick={close}>Cancel</button>
        <button className={'btn save-btn' + (isDirty ? ' on' : '')} data-testid="site-save" onClick={async () => { if (await save()) onClose(); }} disabled={saving || !draft.host || !isDirty} title={isDirty ? undefined : 'Nothing to save'}>Save</button>
        <button className="btn primary" data-testid="save-connect" disabled={busy || saving || !canConnect} onClick={async () => { if (!isDirty || await save()) onConnect(draft.id); }}>{busy ? <Spinner /> : isDirty ? 'Save & Connect' : 'Connect'}</button></>}>
      <div className="site-form" data-testid="site-editor">
        <div className="tabs form-tabs" role="tablist" aria-label="Site settings">{[['general', 'General'], ['advanced', 'Advanced']].map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={tab === id} data-testid={'site-tab-' + id} className={'tab' + (tab === id ? ' active' : '')} onClick={() => setTab(id)}>{l}{id === 'advanced' && advanced && <span className="dot" title="Something is set here" />}</button>)}</div>
          {tab === 'general' && <div className="tx-grid" role="tabpanel" aria-label="General">
            <label>Name</label><div className="row" style={{ gap: 8 }}><input id="tx-name" autoFocus={isNew} className="grow" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={isNew ? 'e.g. Production web server' : draft.host} aria-label="Site name" />
              {draft.hostKey && <span className="chip ok" title={draft.hostKey}><Icon n="shield" s={11} />{ftp ? 'Certificate pinned' : 'Host key pinned'}</span>}</div>
            <label>Folder</label><select value={folderOf(draft)} onChange={(e) => pickFolder(e.target.value)} aria-label="Folder" data-testid="site-folder-pick">{names.map((n) => <option key={n} value={n}>{n}</option>)}<option value="__new">New folder…</option></select>
            <label>Protocol</label><select value={proto} onChange={(e) => pickProto(e.target.value)} aria-label="Protocol" data-testid="site-proto">{PROTOCOLS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
            <span /><div className={'tx-note' + (proto === 'ftp' ? ' warn' : '')} style={{ margin: 0 }}><Icon n={proto === 'ftp' ? 'eyeoff' : 'lock'} s={12} /> {note}</div>
            <label>Host and port</label><div className="row" style={{ gap: 8 }}><input className="grow" value={draft.host} onChange={(e) => set({ host: e.target.value })} placeholder={ftp ? 'ftp.example.com' : 'sftp.example.com'} aria-label="Host" autoComplete="off" />
              <input type="number" value={draft.port} onChange={(e) => set({ port: Number(e.target.value) })} style={{ width: 90 }} aria-label="Port" /></div>
            {ftp && <><label>Anonymous</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!draft.anonymous} onChange={(e) => set({ anonymous: e.target.checked })} />Log in without a username (public FTP)</label></>}
            {!(ftp && draft.anonymous) && <><label>Username</label><input value={draft.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" aria-label="Username" /></>}
            {!ftp && <><label>Sign in with</label><select value={draft.authType} onChange={(e) => set({ authType: e.target.value })}><option value="password">Password</option><option value="key">Private key</option><option value="agent">SSH agent</option><option value="interactive">Password + one-time code</option></select></>}
            {!ftp && draft.authType === 'agent' && <><span /><span className="muted">Uses the keys of your SSH agent.</span></>}
            {!ftp && draft.authType === 'interactive' && <><label>Code prompt</label><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={draft.askCode !== false} onChange={(e) => set({ askCode: e.target.checked })} />Ask for a one-time code each time I connect</label></>}
            {!(ftp && draft.anonymous) && (ftp || draft.authType === 'password' || draft.authType === 'interactive') && <><label>Password</label><PasswordInput autoComplete="new-password" value={draft.password ?? ''} placeholder={draft.hasPassword ? '•••••••• (saved, leave blank to keep)' : ''} onChange={(e) => set({ password: e.target.value })} aria-label="Password" /></>}
            {!ftp && draft.authType === 'key' && <>
              <label>Private key</label><div className="col" style={{ gap: 6 }}><textarea rows={4} value={draft.privateKey ?? ''} onChange={(e) => set({ privateKey: e.target.value })} placeholder={draft.hasKey ? '(saved — paste to replace)' : '-----BEGIN OPENSSH PRIVATE KEY-----'} style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }} />
                <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={async () => { const f = await pickFile(); if (f) set({ privateKey: await f.text() }); }}>Load key file…</button></div>
              <label>Passphrase</label><PasswordInput autoComplete="new-password" value={draft.passphrase ?? ''} placeholder={draft.hasPassphrase ? '(saved)' : 'optional'} onChange={(e) => set({ passphrase: e.target.value })} /></>}
            <label>Base folder</label><input value={draft.defaultPath} onChange={(e) => set({ defaultPath: e.target.value })} placeholder="/var/www  (optional)" aria-label="Base folder" />
          </div>}

        {tab === 'advanced' && <div className="tx-grid" role="tabpanel" aria-label="Advanced" data-testid="tx-advanced">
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
              </div></>}
            <label>Notes</label><textarea rows={2} value={draft.notes || ''} onChange={(e) => set({ notes: e.target.value })} placeholder="optional" />
          </div>}
      </div>
      </Modal>
      {dlg.el}
    </>
  );
}
