import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, uiZoom, useOneMenu } from '../../ui.jsx';
import PanelBar from '../../panelbar.jsx';
import SharedByOthers from './SharedByOthers.jsx';
import { clashes, routeLabel } from './clash.js';
import { GENERAL, folderOf, stored, folderList, FOLDER_ICONS } from '../../folders.js';

const LS = 'dh.mockTree';
const load = () => { try { const v = JSON.parse(localStorage.getItem(LS) || '{}'); return { folders: Array.isArray(v.folders) ? v.folders : [], open: v.open && typeof v.open === 'object' ? v.open : {} }; } catch { return { folders: [], open: {} }; } };
const T_MOCK = 'application/x-postern-mock', T_ROUTE = 'application/x-postern-route';
const hasType = (e, t) => [...(e.dataTransfer?.types || [])].includes(t);

/** The Mocks side panel: folders, the mocks in them and the routes of each mock. Folders are kept on the mocks themselves (`folder`, `folderIcon`),
 *  so they travel with backups. Empty folders live in this browser only until a mock is put in them. */
export default function MockTree({ mocks, sel, rsel, onHome, onOpenMock, onOpenRoute, saveMock, deleteMock, moveRoute, addRoute, dlg, toast, panel, actions, active }) {
  const [meta, setMeta] = useState(load); const [menu, setMenu] = useState(null); const [over, setOver] = useState(''); const [ren, setRen] = useState('');
  const dragging = useRef(null); const [search, setSearch] = useState(''); const q = search.trim().toLowerCase();
  const persist = (next) => { setMeta(next); try { localStorage.setItem(LS, JSON.stringify(next)); } catch { /* ignore */ } };
  const isOpen = (k, d = true) => (meta.open[k] === undefined ? d : !!meta.open[k]);
  const flip = (k, d = true) => persist({ ...meta, open: { ...meta.open, [k]: !isOpen(k, d) } });
  const all = useMemo(() => [...(mocks || [])].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true })), [mocks]);   // by name: the store lists the last edited first, so a mock jumped to the top whenever one of its routes was switched on or off
  const list = q ? all.filter((m) => (m.name + ' ' + folderOf(m) + ' ' + (m.routes || []).map((r) => (r.name || '') + ' ' + r.path + ' ' + (r.soapOperation || '')).join(' ')).toLowerCase().includes(q)) : all;
  const folders = useMemo(() => {
    return folderList(all, meta.folders).filter((f) => !q || list.some((x) => folderOf(x) === f.name));
  }, [all, list, q, meta.folders]);
  useOneMenu(menu, () => setMenu(null));
  // the folder and the mock of the open route stay open
  const selMock = all.find((m) => m.id === sel);
  useEffect(() => { if (!selMock) return; const o = { ...meta.open, ['m:' + selMock.id]: true }; o['f:' + folderOf(selMock)] = true; persist({ ...meta, open: o }); }, [sel]); // eslint-disable-line
  const collapseAll = () => persist({ ...meta, open: Object.fromEntries([...folders.map((f) => ['f:' + f.name, false]), ...all.map((m) => ['m:' + m.id, false])]) });

  const setFolder = (m, name, icon) => { const n = name || GENERAL; if (folderOf(m) === n && !icon) return; saveMock({ ...m, folder: stored(n), folderIcon: icon ?? folders.find((f) => f.name === n)?.icon ?? '' }, { immediate: true }); };
  const taken = (name) => name.toLowerCase() === GENERAL.toLowerCase() || folderList(all, meta.folders).some((f) => f.name.toLowerCase() === name.toLowerCase());
  const newFolder = async (forMock) => {
    const name = (await dlg.prompt('New folder', '', 'e.g. Payroll APIs'))?.trim(); if (!name) return;
    if (taken(name)) { toast('A folder with that name exists'); return; }
    persist({ ...meta, folders: [...meta.folders, { name, icon: 'folder' }], open: { ...meta.open, ['f:' + name]: true } }); if (forMock) setFolder(forMock, name, 'folder');
  };
  const renameFolder = async (f) => {
    const name = (await dlg.prompt('Rename folder', f.name))?.trim(); if (!name || name === f.name) return;
    if (taken(name) && name.toLowerCase() !== f.name.toLowerCase()) { toast('A folder with that name exists'); return; }
    all.filter((m) => folderOf(m) === f.name).forEach((m) => saveMock({ ...m, folder: name }, { immediate: true }));
    persist({ ...meta, folders: meta.folders.map((x) => (x.name === f.name ? { ...x, name } : x)) });
  };
  const iconFolder = (f, icon) => { all.filter((m) => folderOf(m) === f.name).forEach((m) => saveMock({ ...m, folderIcon: icon }, { immediate: true })); persist({ ...meta, folders: meta.folders.some((x) => x.name === f.name) ? meta.folders.map((x) => (x.name === f.name ? { ...x, icon } : x)) : [...meta.folders, { name: f.name, icon }] }); };
  const deleteFolder = async (f) => {
    const inside = all.filter((m) => folderOf(m) === f.name); const n = inside.length;
    const dropFolder = () => persist({ ...meta, folders: meta.folders.filter((x) => x.name !== f.name) });
    if (!n) { if (await dlg.confirm('Delete folder?', `“${f.name}” is empty.`, false)) dropFolder(); return; }
    const a = await dlg.choose('Delete folder', `“${f.name}” holds ${n} mock${n === 1 ? '' : 's'}. What should happen to ${n === 1 ? 'it' : 'them'}?`, [
      { id: 'cancel', label: 'Cancel' }, ...(f.name === GENERAL ? [] : [{ id: 'keep', label: `Delete folder, keep the mock${n === 1 ? '' : 's'} in General` }]), { id: 'all', label: `Delete folder and ${n === 1 ? 'its mock' : 'all ' + n + ' mocks'}`, kind: 'danger' }]);
    if (a === 'keep') { inside.forEach((m) => saveMock({ ...m, folder: '', folderIcon: '' }, { immediate: true })); dropFolder(); }
    else if (a === 'all') { if (!(await dlg.confirm('Delete the mocks too?', `${inside.map((m) => '“' + m.name + '”').slice(0, 4).join(', ')}${n > 4 ? ' and ' + (n - 4) + ' more' : ''} will be deleted and their URLs stop working.`))) return; const gone = []; for (const m of inside) gone.push(await actions.removeMock(m)); dropFolder(); actions.undoToast(`Deleted “${f.name}” and ${n} mock${n === 1 ? '' : 's'}`, () => actions.restoreMocks(gone)); }
  };

  const dropOnFolder = (e, name) => { e.preventDefault(); setOver(''); const id = e.dataTransfer.getData(T_MOCK); const m = list.find((x) => x.id === id); if (m) setFolder(m, name); };
  const dropOnMock = (e, target) => {
    e.preventDefault(); e.stopPropagation(); setOver(''); const raw = e.dataTransfer.getData(T_ROUTE); if (!raw) return;
    try { const d = JSON.parse(raw); if (d.mock !== target.id) moveRoute(d.mock, d.route, target.id); } catch { /* ignore */ }
  };
  const dropOnRoute = (e, m, r) => {
    e.preventDefault(); e.stopPropagation(); setOver(''); const raw = e.dataTransfer.getData(T_ROUTE); if (!raw) return;
    try { const d = JSON.parse(raw); if (d.mock === m.id) { if (d.route === r.id) return; const rs = m.routes.filter((x) => x.id !== d.route); const mv = m.routes.find((x) => x.id === d.route); const at = rs.findIndex((x) => x.id === r.id); rs.splice(at, 0, mv); saveMock({ ...m, routes: rs }, { immediate: true }); } else moveRoute(d.mock, d.route, m.id, r.id); } catch { /* ignore */ }
  };
  const allow = (e, type, key) => { if (hasType(e, type)) { e.preventDefault(); setOver(key); } };

  const routeRow = (m, r, clash) => {
    const soap = r.soapOperation || r.soapAction;
    return (
      <div key={r.id} className={'tree-item mt-route' + (sel === m.id && rsel === r.id ? ' active route-on' : '') + (over === 'r:' + r.id ? ' drop' : '')} style={{ opacity: r.enabled === false ? 0.5 : 1 }} draggable data-testid="tree-route"
        onDragStart={(e) => { e.dataTransfer.setData(T_ROUTE, JSON.stringify({ mock: m.id, route: r.id })); e.dataTransfer.effectAllowed = 'move'; dragging.current = 'route'; }} onDragEnd={() => setOver('')}
        onDragOver={(e) => allow(e, T_ROUTE, 'r:' + r.id)} onDragLeave={() => setOver('')} onDrop={(e) => dropOnRoute(e, m, r)} onClick={() => onOpenRoute(m.id, r.id)}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ kind: 'route', id: m.id, rid: r.id, x: e.clientX / uiZoom(), y: e.clientY / uiZoom() }); }}>
        <input type="checkbox" checked={r.enabled !== false} onClick={(e) => e.stopPropagation()} onChange={(e) => saveMock({ ...m, routes: m.routes.map((x) => (x.id === r.id ? { ...x, enabled: e.target.checked } : x)) })} aria-label="route enabled" />
        <span className={'method m-' + (soap ? 'SOAP' : r.method)} style={{ width: 40, fontSize: 10 }}>{soap ? 'SOAP' : r.method}</span>
        {ren === r.id
          ? <input autoFocus className="grow" defaultValue={r.name || ''} placeholder={r.path} aria-label="Rename route" data-testid="route-rename" style={{ minWidth: 0, fontSize: 12 }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.dataset.skip = '1'; e.currentTarget.blur(); } }} onBlur={(e) => { if (!e.currentTarget.dataset.skip) saveMock({ ...m, routes: m.routes.map((x) => (x.id === r.id ? { ...x, name: e.currentTarget.value.trim() } : x)) }); setRen(''); }} />
          : <span className="grow ellipsis" style={{ minWidth: 0 }} onDoubleClick={(e) => { e.stopPropagation(); setRen(r.id); }} title={(r.name ? r.name + '\n' : '') + (soap ? 'SOAP ' + (r.soapOperation || r.soapAction) : r.path) + '\nDouble-click to rename. Drag onto another route to reorder, or onto another mock to move it.'}>
            {r.name ? <>{r.name}<span className="muted" style={{ fontSize: 10.5 }}> {soap ? (r.soapOperation || '') : r.path}</span></> : <span className="mono" style={{ fontSize: 11.5 }}>{soap ? (r.soapOperation || r.soapAction) : r.path}</span>}</span>}
        {r.echo && <span className="chip echo-chip" title="Echo is on: this route answers with the request">echo</span>}
        {clash && <span className="route-warn" data-testid="tree-clash" role="img" aria-label="This route never answers" title={`Never answers: ${routeLabel(clash)} above it takes the same calls`}><Icon n="warn" s={13} /></span>}
        <span className="muted" style={{ fontSize: 11 }}>{r.status}</span>
        <button type="button" className="icon-btn tree-more" title="Open in Requests" aria-label={'Open ' + (r.name || r.path) + ' in Requests'} data-testid="tree-route-open" onClick={(e) => { e.stopPropagation(); actions.openInRequests(m, r); }}><Icon n="play" s={13} /></button>
        <button type="button" className="icon-btn tree-more" aria-label={'Menu for route ' + (r.name || r.path)} data-testid="tree-route-menu" onClick={(e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); setMenu({ kind: 'route', id: m.id, rid: r.id, x: b.left / uiZoom(), y: b.bottom / uiZoom() + 2 }); }}><Icon n="dots" s={14} /></button>
      </div>);
  };
  const mockRow = (m) => {
    const k = 'm:' + m.id; const openR = q ? true : isOpen(k, false); const on = m.enabled !== false;
    return (
      <div key={m.id}>
        <div className={'tree-item mt-mock' + (sel === m.id ? ' active' : '') + (over === 'm:' + m.id ? ' drop' : '')} draggable data-testid="tree-mock"
          onDragStart={(e) => { e.dataTransfer.setData(T_MOCK, m.id); e.dataTransfer.effectAllowed = 'move'; dragging.current = 'mock'; }} onDragEnd={() => setOver('')}
          onDragOver={(e) => allow(e, T_ROUTE, 'm:' + m.id)} onDragLeave={() => setOver('')} onDrop={(e) => dropOnMock(e, m)} onClick={() => { if (sel === m.id) flip(k, false); else onOpenMock(m.id); }}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ kind: 'mock', id: m.id, x: e.clientX / uiZoom(), y: e.clientY / uiZoom() }); }}>
          <button type="button" className="tree-arrow" aria-label={openR ? 'Hide routes' : 'Show routes'} aria-expanded={openR} onClick={(e) => { e.stopPropagation(); flip(k, false); }}><Icon n={openR ? 'chevd' : 'chev'} s={12} /></button>
          <span title={on ? 'Running' : 'Paused'} style={{ display: 'flex' }}><Icon n="braces" s={14} c={on ? 'var(--ok)' : 'var(--muted)'} /></span>
          <span className="grow ellipsis" style={{ minWidth: 0 }} title={m.name}>{m.name}</span>
          <span className="muted" style={{ fontSize: 11 }}>{m.routes?.length || 0}</span>
          <button type="button" className="icon-btn tree-more" title="Add route" aria-label={'Add route to ' + m.name} data-testid="tree-mock-add" onClick={(e) => { e.stopPropagation(); addRoute(m); }}><Icon n="plus" s={13} /></button>
          <button type="button" className="icon-btn tree-more" aria-label={'Menu for ' + m.name} data-testid="tree-mock-menu" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ kind: 'mock', id: m.id, x: r.left / uiZoom(), y: r.bottom / uiZoom() + 2 }); }}><Icon n="dots" s={14} /></button>
        </div>
        {openR && <div className="mt-routes">{(() => { const c = clashes(m.routes || []); return (m.routes || []).map((r) => routeRow(m, r, c[r.id])); })()}<button type="button" className="tree-add" data-testid="tree-add-route" onClick={() => addRoute(m)}><Icon n="plus" s={11} />Add route</button></div>}
      </div>);
  };

  const renameMock = async (m) => { const name = (await dlg.prompt('Rename mock', m.name))?.trim(); if (name && name !== m.name) saveMock({ ...m, name }, { immediate: true }); };
  const duplicateRoute = (m, r) => {
    const copy = JSON.parse(JSON.stringify(r)); copy.id = Math.random().toString(36).slice(2, 9); copy.name = (r.name || r.path) + ' copy';
    const taken = (pth) => (m.routes || []).some((x) => x.method === copy.method && x.path === pth && !x.soapOperation && !x.soapAction); const baseP = r.path.replace(/\/+$/, '') || ''; let path = baseP + '-copy', n = 2; while (taken(path)) path = baseP + '-copy' + n++;   // a free path, so the two routes do not collide
    copy.path = path; copy.scenarios = (copy.scenarios || []).map((sc) => ({ ...sc, id: Math.random().toString(36).slice(2, 9) }));
    const at = (m.routes || []).findIndex((x) => x.id === r.id); const rs = [...m.routes]; rs.splice(at + 1, 0, copy);
    saveMock({ ...m, routes: rs }, { immediate: true }); onOpenRoute(m.id, copy.id);
  };
  const fit = (el) => { if (!el) return; const z = uiZoom(); el.style.left = Math.max(4, Math.min(menu.x, innerWidth / z - el.offsetWidth - 6)) + 'px'; el.style.top = Math.max(4, Math.min(menu.y, innerHeight / z - el.offsetHeight - 6)) + 'px'; };   // always inside the window, whatever its size
  const menuMock = menu?.kind === 'mock' ? list.find((m) => m.id === menu.id) : null; const menuRouteMock = menu?.kind === 'route' ? all.find((m) => m.id === menu.id) : null; const menuRoute = menuRouteMock?.routes?.find((r) => r.id === menu.rid); const menuFolder = menu?.kind === 'folder' ? folders.find((f) => f.name === menu.id) : null;
  return (
    <div className="mock-tree col" data-testid="mock-tree" style={{ minHeight: 0, flex: 1 }}>
      <PanelBar search={search} setSearch={setSearch} placeholder="Search mocks" plus-tour="mock-new" onCollapse={collapseAll} onHide={panel.toggle}
        plus={[{ heading: 'Create' }, { label: 'New mock', icon: 'plus', run: () => actions.newMock('') }, { label: 'New folder', icon: 'folder', run: () => newFolder(null) },
          { heading: 'New mock from…' }, { label: 'Sample response…', icon: 'file', run: () => actions.fromSample('') }, { label: 'Collection…', icon: 'box', run: actions.fromCollection }, { label: 'WSDL (SOAP)…', icon: 'term', run: actions.fromWsdl }, { label: 'Real API, by recording it…', icon: 'rec', run: actions.record },
          { heading: 'Look around' }, { label: 'Sample ERP (dummy data)…', icon: 'db', run: actions.samples }, { label: 'Mocks on the network…', icon: 'globe', run: actions.network }]}
        more={[{ label: 'Import mocks…', icon: 'upload', run: actions.importMocks }, { label: 'Export all mocks', icon: 'download', run: actions.exportMocks, disabled: !all.length }]} />
      <div className="mt-scroll" style={{ overflow: 'auto', flex: 1, padding: '0 6px 8px' }}>
        <div className={'tree-item' + (!sel ? ' active' : '')} onClick={onHome} data-testid="tree-home" title="Overview of all mock servers"><Icon n="home" s={14} c="var(--accent2)" /><b className="grow">Overview</b><span className="muted" style={{ fontSize: 11 }}>{all.length}</span></div>
        {mocks === null && <div className="skeleton" style={{ height: 40, margin: 4 }} />}
        {folders.map((f) => { const k = 'f:' + f.name; const open = q ? true : isOpen(k); const inside = list.filter((m) => folderOf(m) === f.name); return (
          <div key={f.name} data-testid="tree-folder">
            <div className={'tree-item mt-folder' + (over === 'f:' + f.name ? ' drop' : '')} onClick={() => flip(k)} onDragOver={(e) => allow(e, T_MOCK, 'f:' + f.name)} onDragLeave={() => setOver('')} onDrop={(e) => dropOnFolder(e, f.name)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ kind: 'folder', id: f.name, x: e.clientX / uiZoom(), y: e.clientY / uiZoom() }); }}>
              <button type="button" className="tree-arrow" aria-label={open ? 'Fold folder' : 'Open folder'} aria-expanded={open}><Icon n={open ? 'chevd' : 'chev'} s={12} /></button>
              <Icon n={f.icon} s={14} c="var(--accent2)" /><b className="grow ellipsis" style={{ minWidth: 0 }}>{f.name}</b><span className="muted" style={{ fontSize: 11 }}>{inside.length}</span>
              <button type="button" className="icon-btn tree-more" title="New mock here" aria-label={'New mock in ' + f.name} data-testid="tree-folder-add" onClick={(e) => { e.stopPropagation(); actions.newMock(stored(f.name)); }}><Icon n="plus" s={13} /></button><button type="button" className="icon-btn tree-more" aria-label={'Menu for folder ' + f.name} data-testid="tree-folder-menu" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ kind: 'folder', id: f.name, x: r.left / uiZoom(), y: r.bottom / uiZoom() + 2 }); }}><Icon n="dots" s={14} /></button>
            </div>
            {open && <div className="mt-children">{inside.length ? inside.map(mockRow) : <div className="muted" style={{ fontSize: 11.5, padding: '3px 10px' }}>Empty. Drag a mock here.</div>}</div>}
          </div>); })}
        {mocks && !list.length && <div className="muted" style={{ padding: '8px 10px', fontSize: 12 }}>{q ? 'No match.' : 'No mocks yet. Use + above.'}</div>}
        <SharedByOthers active={active} q={q} toast={toast} onAll={actions.network} />
      </div>
      {menu && <div className="tree-menu" role="menu" ref={fit} style={{ left: menu.x, top: menu.y }}>
        {menuFolder && <>
          <button role="menuitem" className="mi" data-testid="folder-new-mock" onClick={() => { setMenu(null); persist({ ...meta, open: { ...meta.open, ['f:' + menuFolder.name]: true } }); actions.newMock(stored(menuFolder.name)); }}><Icon n="plus" s={13} />New mock here…</button>
          <button role="menuitem" className="mi" data-testid="folder-sample-mock" onClick={() => { setMenu(null); persist({ ...meta, open: { ...meta.open, ['f:' + menuFolder.name]: true } }); actions.fromSample(stored(menuFolder.name)); }}><Icon n="file" s={13} />New mock from a sample here…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi" onClick={() => { setMenu(null); renameFolder(menuFolder); }}><Icon n="edit" s={13} />Rename…</button>
          <button role="menuitem" className="mi" onClick={() => { setMenu(null); actions.exportMocks(all.filter((m) => folderOf(m) === menuFolder.name), menuFolder.name); }}><Icon n="download" s={13} />Export</button>
          <div className="muted" style={{ fontSize: 11, padding: '6px 10px 2px' }}>Icon</div>
          <div className="tree-icons">{FOLDER_ICONS.map((ic) => <button key={ic} type="button" className={'icon-btn' + (menuFolder.icon === ic ? ' on' : '')} aria-label={'Icon ' + ic} onClick={() => { iconFolder(menuFolder, ic); setMenu(null); }}><Icon n={ic} s={15} /></button>)}</div>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi danger" onClick={() => { setMenu(null); deleteFolder(menuFolder); }}><Icon n="trash" s={13} />Delete folder</button>
        </>}
        {menuRoute && <>
          <button role="menuitem" className="mi" data-testid="route-menu-open" onClick={() => { setMenu(null); actions.openInRequests(menuRouteMock, menuRoute); }}><Icon n="play" s={13} />Open in Requests</button>
          <button role="menuitem" className="mi" data-testid="route-menu-rebuild" onClick={() => { setMenu(null); actions.rebuildSample(menuRouteMock.id, menuRoute.id); }}><Icon n="file" s={13} />Rebuild body from a sample…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi" onClick={() => { setMenu(null); setRen(menuRoute.id); }}><Icon n="edit" s={13} />Rename…</button>
          <button role="menuitem" className="mi" data-testid="route-menu-duplicate" onClick={() => { setMenu(null); duplicateRoute(menuRouteMock, menuRoute); }}><Icon n="copy" s={13} />Duplicate</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi danger" data-testid="route-menu-delete" onClick={() => { setMenu(null); actions.deleteRoute(menuRouteMock, menuRoute); }}><Icon n="trash" s={13} />Delete route</button>
        </>}
        {menuMock && <>
          <button role="menuitem" className="mi" data-testid="mock-add-route" onClick={() => { setMenu(null); addRoute(menuMock); }}><Icon n="plus" s={13} />Add route…</button>
          <button role="menuitem" className="mi" data-testid="mock-add-sample" onClick={() => { setMenu(null); actions.addSample(menuMock.id); }}><Icon n="file" s={13} />Add route from a sample…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi" data-testid="mock-menu-rename" onClick={() => { setMenu(null); renameMock(menuMock); }}><Icon n="edit" s={13} />Rename…</button>
          <button role="menuitem" className="mi" data-testid="mock-menu-duplicate" onClick={() => { setMenu(null); actions.duplicateMock(menuMock); }}><Icon n="copy" s={13} />Duplicate</button>
          <button role="menuitem" className="mi" data-testid="mock-menu-history" onClick={() => { setMenu(null); actions.history(menuMock); }}><Icon n="hist" s={13} />History…</button>
          <div className="mpop-sep" />
          <div className="muted" style={{ fontSize: 11, padding: '6px 10px 2px' }}>Move to</div>
          {[...folders, ...(folders.some((f) => f.name === GENERAL) ? [] : [{ name: GENERAL, icon: 'folder' }])].map((f) => <button key={f.name} role="menuitem" className={'mi' + (folderOf(menuMock) === f.name ? ' on' : '')} onClick={() => { setMenu(null); setFolder(menuMock, f.name); }}><Icon n={f.icon} s={13} />{f.name}</button>)}
          <button role="menuitem" className="mi" onClick={() => { setMenu(null); newFolder(menuMock); }}><Icon n="plus" s={13} />New folder…</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi" onClick={() => { setMenu(null); actions.exportMocks([menuMock], menuMock.name); }}><Icon n="download" s={13} />Export</button>
          <div className="mpop-sep" />
          <button role="menuitem" className="mi danger" onClick={() => { setMenu(null); deleteMock(menuMock); }}><Icon n="trash" s={13} />Delete mock</button>
        </>}
      </div>}
    </div>
  );
}
