import { useState, useEffect, useCallback, useRef } from 'react';
import { TabTools } from '../../panels.jsx';
import { api, uid } from '../../api.js';
import { Icon, useToast, useContextMenu, useSidePanel } from '../../ui.jsx';
import { useDialogs } from '../../dialogs.jsx';
import { GENERAL, folderList } from '../../folders.js';
import Session from './Session.jsx';
import SitesPanel from './Sites.jsx';
import SiteDialog from './SiteDialog.jsx';

const blank = () => ({ id: uid(), name: '', protocol: 'sftp', host: '', port: 22, username: '', authType: 'password', password: '', privateKey: '', passphrase: '', defaultPath: '', folder: '', compress: false });

export default function Sftp({ active }) {
  const toast = useToast(); const dlg = useDialogs(); const panel = useSidePanel('sftp', 340, active); const strip = useRef(null);
  const [sites, setSites] = useState(null); const [cfg, setCfg] = useState({ localEnabled: false });
  const [sessions, setSessions] = useState([]); const [cur, setCur] = useState(null);
  const [editing, setEditing] = useState(null); const [fresh, setFresh] = useState(null); const [busy, setBusy] = useState(false); const [connecting, setConnecting] = useState(null); const [selected, setSelected] = useState(null);
  const [quick, setQuick] = useState({ protocol: 'sftp', host: '', port: 22, username: '', password: '' }); const [saveQuick, setSaveQuick] = useState(false);

  const [ctx, menuEl] = useContextMenu();
  const folderNames = () => { let kept = []; try { kept = JSON.parse(localStorage.getItem('dh.siteTree') || '{}').folders || []; } catch { /* none */ } return [...new Set([...folderList(sites || [], kept).map((f) => f.name), GENERAL])]; };
  const reload = useCallback(() => api('/sites').then(setSites), []);
  useEffect(() => { reload().catch(() => setSites([])); api('/sftp/config').then(setCfg).catch(() => {}); const h = (e) => { if (e.detail === 'site') reload().catch(() => {}); }; addEventListener('postern:docs-changed', h); return () => removeEventListener('postern:docs-changed', h); }, [reload]);

  const connect = async (siteId, adhoc, retry = true) => {
    setBusy(true); setConnecting(siteId || null);
    try {
      if (!siteId && adhoc && saveQuick) {            // persist quick-connect as a site first; secrets are encrypted server-side
        const site = { ...blank(), name: adhoc.host, protocol: adhoc.protocol || 'sftp', host: adhoc.host, port: Number(adhoc.port) || 22, username: adhoc.username, password: adhoc.password };
        await api(`/sites/${site.id}`, { method: 'PUT', body: site }); await reload(); setSaveQuick(false); setQuick(q => ({ ...q, password: '' })); siteId = site.id; adhoc = null;
        toast('Saved as a site (password encrypted)', 'success');
      }
      let code;
      const st = siteId && sites.find(s => s.id === siteId);
      if (st && st.authType === 'interactive' && st.askCode !== false) { code = await dlg.prompt('Verification code', '', 'One-time code from your authenticator'); if (code === null || code === undefined) return false; }
      const r = await api('/sftp/connect', { method: 'POST', body: siteId ? { siteId, code } : { adhoc } });
      setSessions(s => [...s, { ...r, siteId }]); setCur(r.sid); if (siteId) setSelected(siteId);
      if (r.newHostKey) { toast('Host key saved (trust on first use)', 'success'); reload(); }
      return true;
    } catch (e) {
      if ((e.code === 'HOST_KEY_CHANGED' || e.code === 'JUMP_KEY_CHANGED') && siteId && retry) {
        const site = sites.find(s => s.id === siteId);
        if (await dlg.confirm('⚠ Host key or certificate changed', 'The server presented a different SSH host key (or TLS certificate) than the one saved for this site. This can mean a man-in-the-middle attack — or that the server was reinstalled. Only continue if you expected this.')) {
          await api(`/sites/${siteId}`, { method: 'PUT', body: { ...site, [e.code === 'JUMP_KEY_CHANGED' ? 'jumpHostKey' : 'hostKey']: '' } }); await reload(); return await connect(siteId, null, false);
        }
      } else toast(e.message, 'error');
      return false;
    } finally { setBusy(false); setConnecting(null); }
  };
  const disconnect = async (sid) => {
    await api(`/sftp/${sid}/disconnect`, { method: 'POST' }).catch(() => {});
    setSessions(s => { const n = s.filter(x => x.sid !== sid); if (cur === sid) setCur(n[n.length - 1]?.sid || null); return n; });
  };
  const site = fresh || sites?.find(s => s.id === editing) || null;
  const close = () => { setFresh(null); setEditing(null); };
  const remove = async (s) => { try { await api(`/sites/${s.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, 'error'); } if (editing === s.id) close(); await reload(); };
  const create = (folder = '') => { setEditing(null); setFresh({ ...blank(), folder }); };
  const show = (id, sid) => { setSelected(id); if (sid) setCur(sid); };
  const tabMenu = (e, s) => ctx(e, [{ label: 'Disconnect', run: () => disconnect(s.sid) }, { label: 'Disconnect the others', disabled: sessions.length < 2, run: () => sessions.filter((x) => x.sid !== s.sid).forEach((x) => disconnect(x.sid)) }, ...(s.siteId && sites?.some((x) => x.id === s.siteId) ? [{ label: 'Edit site…', run: () => setEditing(s.siteId) }] : [])]);

  return (
    <>
      <SitesPanel panel={panel} sites={sites} selected={selected} connecting={connecting} onOpen={show} onEdit={(id) => { setFresh(null); setEditing(id); }} onNew={create} onRemove={remove} connect={connect} busy={busy} reload={reload} sessions={sessions}
        quick={quick} setQuick={setQuick} saveQuick={saveQuick} setSaveQuick={setSaveQuick} />
      <div className="col grow" style={{ minWidth: 0 }}>
        {sessions.length > 0 && (
          <div className="tabbar"><div className="tabs tabstrip" role="tablist" aria-label="Connections" data-testid="tx-tabs" ref={strip}>
            {sessions.map((s) => <div key={s.sid} role="tab" tabIndex={0} aria-selected={cur === s.sid} className={'tab' + (cur === s.sid ? ' active' : '')} data-testid="tx-tab" title={`${s.name}\nMiddle-click to disconnect`} onClick={() => show(s.siteId, s.sid)}
              onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(s.siteId, s.sid); } if (e.key === 'Delete') disconnect(s.sid); }}
              onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }} onAuxClick={(e) => { if (e.button === 1) disconnect(s.sid); }} onContextMenu={(e) => tabMenu(e, s)}>
              <Icon n="server" s={13} c="var(--ok)" /><span className="ellipsis">{s.name}</span><button type="button" className="tab-x" tabIndex={-1} onClick={(e) => { e.stopPropagation(); disconnect(s.sid); }} aria-label={'Disconnect ' + s.name}><Icon n="x" s={11} /></button></div>)}
          </div><TabTools strip={strip} tabs={sessions.map((s) => ({ label: s.name, on: cur === s.sid, run: () => show(s.siteId, s.sid) }))} /></div>)}
        {sessions.map(s => <Session key={s.sid} sess={s} localEnabled={cfg.localEnabled} active={active && cur === s.sid} onClose={() => disconnect(s.sid)} />)}
        {!sessions.length && <div className="empty grow" data-testid="tx-empty"><div><Icon n="server" s={34} c="var(--muted)" /><h3>File transfer</h3><p className="muted" style={{ maxWidth: 420 }}>{sites?.length ? 'Double-click a site on the left to connect.' : 'Save a server as a site, or use Quick connect.'} Saved passwords are encrypted.</p>
          <button className="btn primary" data-testid="tx-new" onClick={() => create()}><Icon n="plus" s={13} />New site</button></div></div>}
      </div>
      {site && <SiteDialog key={site.id} site={site} isNew={!!fresh} folders={folderNames()} reload={reload} busy={busy} onClose={close} onDelete={remove} onConnect={async (id) => { if (await connect(id)) close(); }} />}
      {menuEl}
      {dlg.el}
    </>
  );
}
