import { useRef, useState } from 'react';
import { api, uid, download, pickFile } from '../../api.js';
import { Icon, useToast, Spinner, PasswordInput, SideResizer, SideRestore, uiZoom, useOneMenu } from '../../ui.jsx';
import { useDialogs } from '../../dialogs.jsx';
import PanelBar from '../../panelbar.jsx';
import { Fold } from '../mock/ui.jsx';
import { PROTOCOLS, portOf, isFtp } from './SiteDialog.jsx';
import { readSites, writeSites } from './sitefile.js';
import { GENERAL, folderOf, stored, folderList, FOLDER_ICONS } from '../../folders.js';

const strip = ({ hasPassword, hasKey, hasPassphrase, hasJumpPassword, _updated, hostKey, jumpHostKey, ...s }) => s;

const T_SITE = 'application/x-postern-site'; const LS = 'dh.siteTree';
const load = () => { try { const v = JSON.parse(localStorage.getItem(LS) || '{}'); return { folders: (v.folders || []).map((f) => (typeof f === 'string' ? { name: f, icon: 'folder' } : f)), closed: v.closed || [] }; } catch { return { folders: [], closed: [] }; } };
const n2 = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The Transfer side panel: folders and the sites in them, the same way as Mocks. Empty folders live in this browser until a site is put in them. */
export default function SitesPanel({ panel, sites, selected, connecting, onOpen, onEdit, onNew, onRemove, connect, busy, reload, quick, setQuick, saveQuick, setSaveQuick, sessions }) {
  const toast = useToast(); const dlg = useDialogs(); const all = sites || [];
  const [search, setSearch] = useState(''); const q = search.trim().toLowerCase();
  const [meta, setMeta] = useState(load);
  const persist = (n) => { setMeta(n); try { localStorage.setItem(LS, JSON.stringify(n)); } catch { /* ignore */ } };
  const [over, setOver] = useState(''); const [menu, setMenu] = useState(null); const menuRef = useRef(null);
  useOneMenu(menu, () => setMenu(null));
  const importFile = async () => {
    const f = await pickFile('.xml,.json'); if (!f) return;
    try {
      const t = await f.text(); const x = t.trim().startsWith('<') || t.trim().startsWith('\ufeff<') ? readSites(t, uid) : null; const items = x ? x.sites : JSON.parse(t).sites || JSON.parse(t);
      if (!Array.isArray(items) || !items.length) throw new Error('No sites found in that file');
      await api('/sites/bulk', { method: 'POST', body: { items: items.map(s => ({ ...strip(s), id: s.id || uid() })) } });
      await reload(); toast(`Imported ${n2(items.length, 'site')}.${x?.keys ? ` ${n2(x.keys, 'site')} use a key file: open Edit and load it again.` : ''}${x?.skipped.length ? ` Skipped: ${x.skipped.map((s) => s.name).slice(0, 4).join(', ')} (${x.skipped[0].why}).` : ''}`, x?.keys || x?.skipped.length ? 'warn' : 'success', { ms: 8000 });
    } catch (e) { toast(e.message, 'error'); }
  };
  const exportXml = () => download('sites.xml', writeSites(all), 'application/xml');
  const exportSites = () => download('devhub-sites.json', JSON.stringify({ devhub: 'sites', note: 'Passwords and keys are not exported', sites: sites.map(strip) }, null, 2));
  const live = new Map(sessions.map((s) => [s.siteId, s.sid]));
  const shown = all.filter((s) => !q || (s.name + ' ' + s.host + ' ' + s.username + ' ' + folderOf(s)).toLowerCase().includes(q)).sort((a, b) => String(a.name || a.host).localeCompare(String(b.name || b.host), undefined, { sensitivity: 'base', numeric: true }));
  const folders = folderList(all, meta.folders).filter((f) => !q || shown.some((s) => folderOf(s) === f.name));
  const inside = (name) => all.filter((s) => folderOf(s) === name); const taken = (name) => folderList(all, meta.folders).some((f) => f.name.toLowerCase() === name.toLowerCase()) || name.toLowerCase() === GENERAL.toLowerCase();
  const isOpen = (n) => !!q || !meta.closed.includes(n);
  const flip = (n) => persist({ ...meta, closed: isOpen(n) ? [...meta.closed, n] : meta.closed.filter((x) => x !== n) });
  const put = (s, change) => api(`/sites/${s.id}`, { method: 'PUT', body: { ...strip(s), ...change } });
  const change = async (list, c) => { try { for (const s of list) await put(s, c); } catch (e) { toast(e.message, 'error'); } await reload(); };
  const iconOf = (name) => folders.find((f) => f.name === name)?.icon || 'folder';
  const moveSite = async (id, name) => { const s = all.find((x) => x.id === id); if (!s || folderOf(s) === name) return; await change([s], { folder: stored(name), folderIcon: iconOf(name) }); };
  const newFolder = async (forSite) => {
    const name = (await dlg.prompt('New folder', '', 'e.g. Production'))?.trim(); if (!name) return; if (taken(name)) { toast('A folder with that name exists'); return; }
    persist({ folders: [...meta.folders, { name, icon: 'folder' }], closed: meta.closed.filter((x) => x !== name) }); if (forSite) await change([forSite], { folder: name, folderIcon: 'folder' });
  };
  const renameFolder = async (f) => {
    const to = (await dlg.prompt('Rename folder', f.name))?.trim(); if (!to || to === f.name) return; if (taken(to) && to.toLowerCase() !== f.name.toLowerCase()) { toast('A folder with that name exists'); return; }
    await change(inside(f.name), { folder: to }); persist({ ...meta, folders: meta.folders.map((x) => (x.name === f.name ? { ...x, name: to } : x)) });
  };
  const iconFolder = async (f, icon) => { persist({ ...meta, folders: [...meta.folders.filter((x) => x.name !== f.name), { name: f.name, icon }] }); await change(inside(f.name), { folderIcon: icon }); };
  const deleteFolder = async (f) => {
    const list = inside(f.name), n = list.length; const drop = () => persist({ ...meta, folders: meta.folders.filter((x) => x.name !== f.name) });
    if (!n) { if (await dlg.confirm('Delete folder?', `“${f.name}” is empty.`, false)) drop(); return; }
    const a = await dlg.choose('Delete folder', `“${f.name}” holds ${n2(n, 'site')}. What should happen to ${n === 1 ? 'it' : 'them'}?`, [
      { id: 'cancel', label: 'Cancel' }, ...(f.name === GENERAL ? [] : [{ id: 'keep', label: `Move ${n === 1 ? 'the site' : 'the sites'} to General` }]), { id: 'all', label: `Delete folder and ${n2(n, 'site')}`, kind: 'danger' }]);
    if (a === 'keep') { await change(list, { folder: '', folderIcon: '' }); drop(); }
    else if (a === 'all' && await dlg.confirm('Delete the sites too?', `${list.map((s) => '“' + (s.name || s.host) + '”').slice(0, 4).join(', ')}${n > 4 ? ` and ${n - 4} more` : ''} and their saved passwords will be removed.`)) { for (const s of list) await onRemove(s); drop(); }
  };
  const renameSite = async (s) => { const name = (await dlg.prompt('Rename site', s.name || s.host))?.trim(); if (name && name !== s.name) await change([s], { name }); };
  const duplicateSite = async (s) => { try { await api(`/sites/${s.id}/copy`, { method: 'POST', body: { id: uid(), name: `${s.name || s.host} copy` } }); await reload(); toast('Site copied, with its saved sign-in', 'success'); } catch (e) { toast(e.message, 'error'); } };
  const removeSite = async (s) => { if (await dlg.confirm('Delete site?', `“${s.name || s.host}” and its saved credentials will be removed.`)) await onRemove(s); };
  const open = (e, m) => { e.preventDefault(); e.stopPropagation(); const z = uiZoom(); const b = e.type === 'contextmenu' ? null : e.currentTarget.getBoundingClientRect(); setMenu({ ...m, x: (b ? b.left : e.clientX) / z, y: (b ? b.bottom + 2 : e.clientY) / z }); };
  const fit = (el) => { menuRef.current = el; if (!el) return; const z = uiZoom(); el.style.left = Math.max(4, Math.min(menu.x, innerWidth / z - el.offsetWidth - 6)) + 'px'; el.style.top = Math.max(4, Math.min(menu.y, innerHeight / z - el.offsetHeight - 6)) + 'px'; };
  const key = (e, run) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(); } if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) open({ ...e, type: 'key', currentTarget: e.currentTarget, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }, e.currentTarget.dataset.site ? { site: e.currentTarget.dataset.site } : { folder: e.currentTarget.dataset.folder }); };
  const row = (s) => { const on = live.has(s.id); return (
    <div key={s.id} className={'tree-item site-row' + (selected === s.id ? ' active' : '')} data-testid="site-row" data-site={s.id} role="treeitem" aria-selected={selected === s.id} tabIndex={0} draggable aria-label={`${s.name || s.host}, ${on ? 'connected' : 'not connected'}`}
      onDragStart={(e) => { e.dataTransfer.setData(T_SITE, s.id); e.dataTransfer.effectAllowed = 'move'; }} onClick={() => onOpen(s.id, live.get(s.id))} onDoubleClick={() => !live.has(s.id) && connect(s.id)} onKeyDown={(e) => key(e, () => (on ? onOpen(s.id, live.get(s.id)) : connect(s.id)))} onContextMenu={(e) => open(e, { site: s.id })}
      title={on ? 'Connected. Click to show it.' : 'Double-click to connect. Right-click for more. Drag onto a folder to move it.'}>
      {connecting === s.id ? <Spinner /> : <Icon n="server" s={14} c={on ? 'var(--ok)' : 'var(--muted)'} />}
      <div className="grow" style={{ minWidth: 0 }}><div className="ellipsis">{s.name || s.host}</div><div className="muted mono ellipsis" style={{ fontSize: 11 }}>{s.username || 'anonymous'}@{s.host}</div></div>
      <span className="chip site-kind">{s.protocol === 'ftp' ? 'FTP' : isFtp(s.protocol) ? 'FTPS' : 'SFTP'}</span>
      <span className="row-tools site-tools">{!on && <button type="button" className="icon-btn" disabled={busy} title="Connect" aria-label={'Connect to ' + (s.name || s.host)} data-testid="site-connect" onClick={(e) => { e.stopPropagation(); connect(s.id); }}><Icon n="play" s={13} /></button>}
        <button type="button" className="icon-btn" title="Edit" aria-label={'Edit ' + (s.name || s.host)} data-testid="site-edit" onClick={(e) => { e.stopPropagation(); onEdit(s.id); }}><Icon n="edit" s={13} /></button>
        <button type="button" className="icon-btn" title="More" aria-label={'Menu for ' + (s.name || s.host)} onClick={(e) => open(e, { site: s.id })}><Icon n="dots" s={14} /></button></span></div>); };
  const mSite = menu?.site && all.find((s) => s.id === menu.site); const mFolder = menu?.folder && folders.find((f) => f.name === menu.folder); const run = (f) => () => { setMenu(null); f(); };
  if (panel.collapsed) return <SideRestore p={panel} />;
  return (<>
    <aside className="side" aria-label="Sites" style={{ width: panel.w }}>
      <PanelBar search={search} setSearch={setSearch} placeholder="Search sites" onHide={panel.toggle} onCollapse={() => persist({ ...meta, closed: folders.map((f) => f.name) })}
        plus={[{ label: 'New site', icon: 'plus', run: () => onNew('') }, { label: 'New folder', icon: 'folder', run: () => newFolder(null) }]}
        more={[{ label: 'Import sites…', icon: 'upload', run: importFile }, { heading: 'Export, without passwords and keys' }, { label: 'For Postern (JSON)', icon: 'download', run: exportSites, disabled: !all.length }, { label: 'For other transfer tools (XML)', icon: 'download', run: exportXml, disabled: !all.length }]} />
      <div className="mock-tree col" style={{ overflow: 'auto', padding: '0 6px 6px', flex: 1 }} data-testid="site-tree" role="tree" aria-label="Sites">
        {sites === null ? <div className="skeleton" style={{ height: 40, margin: 4 }} /> : !folders.length ? <div className="muted" style={{ padding: 10 }}>{q ? 'No match.' : 'No saved sites yet. Use + to create one, or import a site-manager file.'}</div>
          : folders.map((f) => { const list = shown.filter((s) => folderOf(s) === f.name), on = isOpen(f.name); return <div key={f.name} data-testid="site-folder">
            <div className={'tree-item mt-folder' + (over === f.name ? ' drop' : '')} data-folder={f.name} role="treeitem" aria-selected={false} tabIndex={0} aria-expanded={on} onClick={() => flip(f.name)} onKeyDown={(e) => key(e, () => flip(f.name))} onContextMenu={(e) => open(e, { folder: f.name })}
              onDragOver={(e) => { if ([...e.dataTransfer.types].includes(T_SITE)) { e.preventDefault(); setOver(f.name); } }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); moveSite(e.dataTransfer.getData(T_SITE), f.name); }}>
              <span className="tree-arrow" aria-hidden="true"><Icon n={on ? 'chevd' : 'chev'} s={12} /></span><Icon n={f.icon} s={14} c="var(--accent2)" /><b className="grow ellipsis" style={{ minWidth: 0 }}>{f.name}</b><span className="muted" style={{ fontSize: 11 }}>{list.length}</span>
              <button type="button" className="icon-btn tree-more" title="New site here" aria-label={'New site in ' + f.name} data-testid="site-folder-add" onClick={(e) => { e.stopPropagation(); onNew(stored(f.name)); }}><Icon n="plus" s={13} /></button><button type="button" className="icon-btn tree-more" aria-label={'Menu for folder ' + f.name} data-testid="site-folder-menu" onClick={(e) => open(e, { folder: f.name })}><Icon n="dots" s={14} /></button></div>
            {on && <div className="mt-children">{list.length ? list.map(row) : <div className="muted" style={{ fontSize: 11.5, padding: '3px 10px' }}>Empty. Drag a site here.</div>}</div>}
          </div>; })}
      </div>
      {menu && <div className="tree-menu" role="menu" ref={fit} style={{ left: menu.x, top: menu.y }}>
        {mFolder && <>
          <button role="menuitem" className="mi" data-testid="folder-new-site" onClick={run(() => onNew(stored(mFolder.name)))}><Icon n="plus" s={13} />New site here…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi" onClick={run(() => renameFolder(mFolder))}><Icon n="edit" s={13} />Rename…</button>
          <div className="muted" style={{ fontSize: 11, padding: '6px 10px 2px' }}>Icon</div>
          <div className="tree-icons">{FOLDER_ICONS.map((ic) => <button key={ic} type="button" className={'icon-btn' + (mFolder.icon === ic ? ' on' : '')} aria-label={'Icon ' + ic} onClick={run(() => iconFolder(mFolder, ic))}><Icon n={ic} s={15} /></button>)}</div>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi danger" onClick={run(() => deleteFolder(mFolder))}><Icon n="trash" s={13} />Delete folder</button></>}
        {mSite && <>
          <button role="menuitem" className="mi" data-testid="site-menu-connect" disabled={busy} onClick={run(() => connect(mSite.id))}><Icon n="play" s={13} />{live.has(mSite.id) ? 'Connect once more' : 'Connect'}</button>
          <button role="menuitem" className="mi" data-testid="site-menu-edit" onClick={run(() => onEdit(mSite.id))}><Icon n="edit" s={13} />Edit…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi" data-testid="site-menu-rename" onClick={run(() => renameSite(mSite))}><Icon n="edit" s={13} />Rename…</button>
          <button role="menuitem" className="mi" data-testid="site-menu-duplicate" onClick={run(() => duplicateSite(mSite))}><Icon n="copy" s={13} />Duplicate</button>
          <div className="mpop-sep" />
          <div className="muted" style={{ fontSize: 11, padding: '6px 10px 2px' }}>Move to</div>
          {[...folders, ...(folders.some((f) => f.name === GENERAL) ? [] : [{ name: GENERAL, icon: 'folder' }])].map((f) => <button key={f.name} role="menuitem" className={'mi' + (folderOf(mSite) === f.name ? ' on' : '')} onClick={run(() => moveSite(mSite.id, f.name))}><Icon n={f.icon} s={13} />{f.name}</button>)}
          <button role="menuitem" className="mi" onClick={run(() => newFolder(mSite))}><Icon n="plus" s={13} />New folder…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi danger" data-testid="site-menu-delete" onClick={run(() => removeSite(mSite))}><Icon n="trash" s={13} />Delete site</button></>}
      </div>}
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
