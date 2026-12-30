import { useCallback, useEffect, useState } from 'react';
import { Icon, NumBox, PasswordInput, Modal, Spinner } from '../ui.jsx';
import { api, fmtBytes, docsChanged } from '../api.js';
import { PARTS, downloadBackup, readBackupFile, previewBackup, applyBackup, countText } from '../backup.js';

const KIND = { auto: 'Automatic', manual: 'Made by you', 'before-restore': 'Before a restore' };
const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const inCopy = (c) => { const n = c || {}; const l = [[n.collection, 'collection'], [n.environment, 'environment'], [n.site, 'transfer site'], [n.mock, 'mock']].filter(([x]) => x).map(([x, w]) => `${x} ${w}${x === 1 ? '' : 's'}`); return l.join(', ') || 'nothing saved'; };
const Card = ({ icon, title, children }) => (<section className="set-card"><h3><Icon n={icon} s={16} c="var(--accent2)" />{title}</h3>{children}</section>);
const refresh = () => ['collection', 'environment', 'mock', 'settings', 'site'].forEach(docsChanged);

/** Asks for the password of a locked file and keeps asking until it fits or you give up. */
function UnlockDialog({ file, onDone, onClose }) {
  const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => { e?.preventDefault(); if (!pw || busy) return; setBusy(true); setErr(''); try { onDone(pw, await previewBackup(file, pw)); } catch (x) { setErr(x.message); setBusy(false); } };
  return (<Modal title="This backup is locked" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!pw || busy} onClick={go}>{busy ? 'Opening…' : 'Open'}</button></>}>
    <form onSubmit={go} className="col" style={{ gap: 8 }}><label htmlFor="bk-unlock">Type the password you chose when you made this backup.</label>
      <PasswordInput id="bk-unlock" autoFocus autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />{err && <div className="err-text" role="alert">{err}</div>}</form></Modal>);
}

export default function Backups({ dlg, toast }) {
  const [parts, setParts] = useState(() => PARTS.map((p) => p.id)); const [secrets, setSecrets] = useState(false); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(''); const [locked, setLocked] = useState(null); const [st, setSt] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => api('/backup').then((s) => { setSt(s); setErr(''); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const weak = secrets && (pw.length < 8 || pw !== pw2);
  const run = async (name, f) => { setBusy(name); try { await f(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); } };
  const save = () => run('save', async () => { const b = await downloadBackup(parts, secrets ? pw : undefined); toast(`Backup downloaded: ${countText(b)}. ${secrets ? 'It is locked with your password.' : 'Passwords and tokens were left out.'}`, 'success'); setPw(''); setPw2(''); });
  const restoreFile = async (file, password, info) => {
    if (!(await dlg.confirm('Restore this backup?', `The file holds ${countText(info)}. Items with the same id are replaced; nothing else is deleted. Restored mocks start private. A copy of what you have now is made first.${info.secrets ? '' : ' Passwords and tokens are not in this file: the ones saved here are kept.'}`, false))) return;
    await run('restore', async () => { const r = await applyBackup(file, password); refresh(); toast(`Restored ${countText(r)}.${r.prefs ? ' Reload to see the restored settings.' : ''}`, 'success'); load(); });
  };
  const pick = () => run('restore', async () => { const f = await readBackupFile(); if (!f) return; if (f.locked) { setLocked(f); return; } const info = await previewBackup(f); setTimeout(() => restoreFile(f, undefined, info), 0); });
  const fromCopy = async (c) => {
    if (!(await dlg.confirm('Go back to this copy?', `Your requests, environments, transfer sites, mocks and settings go back to ${when(c.at)} (${inCopy(c.counts)}). Changes made after that are replaced. A copy of what you have now is made first, so you can undo this.`))) return;
    run('copy', async () => { const r = await api('/backup/restore-copy', { method: 'POST', body: { name: c.name } }); refresh(); toast(`Restored ${r.restored} items${r.skipped ? `, ${r.skipped} could not be read` : ''}`, 'success'); load(); });
  };
  const setConf = (p) => api('/backup/settings', { method: 'PUT', body: p }).then(load).catch((e) => toast(e.message, 'error'));
  return (<>
    {st?.damaged > 0 && <Card icon="shield" title="Damaged items"><p style={{ marginTop: 0 }}><b>{st.damaged} saved item{st.damaged === 1 ? '' : 's'} cannot be read.</b> Postern left {st.damaged === 1 ? 'it' : 'them'} out so that everything else keeps working.</p>
      <div className="row" style={{ gap: 8 }}><button className="btn primary" data-testid="bk-repair" disabled={!!busy} onClick={() => run('repair', async () => { const r = await api('/backup/repair', { method: 'POST' }); refresh(); toast(r.fixed ? `${r.fixed} brought back from the automatic copies${r.left ? `, ${r.left} not found in any copy` : ''}` : 'No copy has a readable version', r.fixed ? 'success' : 'error'); load(); })}>Bring back from the copies</button>
        <button className="btn" disabled={!!busy} onClick={async () => { if (await dlg.confirm('Remove the damaged items?', 'They cannot be read any more. Try “Bring back from the copies” first.')) run('repair', async () => { await api('/backup/remove-damaged', { method: 'POST' }); load(); }); }}>Remove them</button></div></Card>}
    <Card icon="hist" title="Automatic copies">
      <p className="muted" style={{ marginTop: 0 }}>Postern copies everything once a day on this computer, encrypted like your data. Use a copy to go back after a mistake or a disk fault. For a lost or broken computer, download a backup below and keep it somewhere else.</p>
      {err && <div className="err-text" role="alert">{err}</div>}{!st && !err && <Spinner />}
      {st && <>
        {st.isAdmin ? <div className="row" style={{ gap: 16, flexWrap: 'wrap', marginBottom: 10 }}>
          <label className="set-toggle"><input type="checkbox" data-testid="bk-auto" checked={st.auto} onChange={(e) => setConf({ auto: e.target.checked })} /><span><b>Copy every day</b></span></label>
          <label className="row" style={{ gap: 6 }}>Keep the last <NumBox min={1} max={60} value={st.keep} onChange={(keep) => setConf({ keep })} style={{ width: 64 }} aria-label="Copies to keep" /></label>
          <button className="btn" data-testid="bk-now" disabled={!!busy} onClick={() => run('now', async () => { await api('/backup/now', { method: 'POST' }); toast('Copy made', 'success'); await load(); })}><Icon n="save" s={14} />{busy === 'now' ? 'Copying…' : 'Copy now'}</button></div>
          : <p className="muted">The first account on this computer decides how often copies are made. You can go back to your own items in any of them.</p>}
        {st.lastError && <div className="err-text" role="alert" style={{ marginBottom: 8 }}>The last automatic copy failed: {st.lastError}</div>}
        {st.copies.length ? <table className="kv bk-list" data-testid="bk-list"><thead><tr><th>Made</th><th>Type</th><th>Your items</th><th>Size</th><th aria-label="Action" /></tr></thead><tbody>
          {st.copies.map((c) => <tr key={c.name}><td>{when(c.at)}</td><td>{KIND[c.kind]}</td><td>{c.counts ? inCopy(c.counts) : <span className="muted">your account is not in it</span>}</td><td>{fmtBytes(c.size)}</td><td>{c.counts && <button className="btn sm" disabled={!!busy} onClick={() => fromCopy(c)}>Go back to this</button>}</td></tr>)}</tbody></table>
          : <div className="muted">No copies yet. The first one is made shortly after Postern starts.</div>}
        {st.folder && <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Folder: <code className="mono">{st.folder}</code></div>}</>}
    </Card>
    <Card icon="save" title="Backup file">
      <p className="muted" style={{ marginTop: 0 }}>One file to keep elsewhere or to move to another Postern.</p>
      <div className="col" style={{ gap: 6, margin: '10px 0 14px' }}>{PARTS.map((p) => <label key={p.id} className="set-toggle"><input type="checkbox" checked={parts.includes(p.id)} onChange={() => setParts((x) => (x.includes(p.id) ? x.filter((i) => i !== p.id) : [...x, p.id]))} /><span><b>{p.label}</b> <span className="muted">({p.hint})</span></span></label>)}</div>
      <div className="bk-secrets"><label className="set-toggle"><input type="checkbox" data-testid="bk-secrets" checked={secrets} onChange={(e) => setSecrets(e.target.checked)} /><span><b>Include passwords, keys and tokens</b> <span className="muted">(the whole file is locked with a password)</span></span></label>
        {secrets ? <div className="form" style={{ maxWidth: 480, margin: '10px 0 0 26px' }}>
          <label htmlFor="bk-pw">Password</label><PasswordInput id="bk-pw" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="at least 8 characters" />
          <label htmlFor="bk-pw2">Type it again</label><PasswordInput id="bk-pw2" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          <span /><span className={pw2 && pw !== pw2 ? 'err-text' : 'muted'}>{pw2 && pw !== pw2 ? 'The two passwords are different.' : 'Keep this password safe: without it nobody can open the file, and it cannot be recovered.'}</span></div>
          : <div className="muted" style={{ margin: '6px 0 0 26px' }}>Passwords, keys, tokens and secret variables are left out. A secret typed inside a request body, a script, a saved example or a mock’s answer cannot be recognised, so check those before you share the file.</div>}</div>
      <div className="row" style={{ gap: 8, marginTop: 14 }}><button className="btn primary" data-testid="bk-download" onClick={save} disabled={!parts.length || weak || !!busy}><Icon n="download" s={14} />{busy === 'save' ? 'Preparing…' : 'Download backup'}</button><button className="btn" data-testid="bk-restore" onClick={pick} disabled={!!busy}><Icon n="upload" s={14} />Restore from file</button></div>
    </Card>
    {locked && <UnlockDialog file={locked} onClose={() => setLocked(null)} onDone={(password, info) => { const f = locked; setLocked(null); setTimeout(() => restoreFile(f, password, info), 0); }} />}
  </>);
}
