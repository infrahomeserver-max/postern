import { useState, useMemo, memo, useEffect } from 'react';
import { Icon, useContextMenu, under, useDebounced, SideResizer, SideRestore } from '../../ui.jsx';
import { countRequests } from './engine.js';
import { fmtDate } from '../../api.js';
import PanelBar from '../../panelbar.jsx';

const kindOk = (it, f) => f === 'all' || (f === 'soap') === !!it.soap;
const matches = (it, q, f = 'all') => it.type === 'folder' ? it.items.some(c => matches(c, q, f)) || (f === 'all' && it.name.toLowerCase().includes(q)) : kindOk(it, f) && (it.name + ' ' + it.url + ' ' + it.method + (it.soap ? ' soap ' + it.soap.operation : '')).toLowerCase().includes(q);
const Badge = ({ it }) => it.soap ? <span className="method m-SOAP">SOAP</span> : <span className={'method m-' + it.method}>{it.method === 'DELETE' ? 'DEL' : it.method}</span>;

/* The same buttons on every row: run, add, more. */
const Row = ({ kids }) => <span className="acts">{kids.filter(Boolean).map(([icon, title, run, id]) => <button key={icon} type="button" className="icon-btn" title={title} aria-label={title} data-testid={id} aria-haspopup={icon === 'dots' ? 'menu' : undefined} onClick={(e) => { e.stopPropagation(); run(e); }}><Icon n={icon} s={icon === 'dots' ? 14 : 13} /></button>)}</span>;
const keys = (run) => (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); run(); } };
const addItems = (act, cid, it) => [{ label: 'Add request', icon: 'plus', run: () => act('addReq', cid, it) }, { label: 'Add SOAP request', icon: 'code', run: () => act('addSoap', cid, it) }, { label: 'Add WebSocket', icon: 'swap', run: () => act('addWs', cid, it) }, { label: 'Add folder', icon: 'folder', run: () => act('addFolder', cid, it) }, '-'];
const ends = (act, cid, it) => [{ label: 'Rename…', icon: 'edit', run: () => act('rename', cid, it) }, { label: 'Duplicate', icon: 'copy', run: () => act('dup', cid, it) }, { label: 'Move to', icon: 'folder', sub: act.places(cid, it) }, '-', { label: it.type === 'folder' ? 'Delete folder' : 'Delete request', icon: 'trash', danger: true, run: () => act('delete', cid, it) }];

const Node = memo(function Node({ it, cid, depth, open, toggle, q, act, activeId, f, ctx }) {
  if ((q || f !== 'all') && !matches(it, q, f)) return null;
  const pad = 8 + depth * 14;
  if (it.type === 'folder') {
    const isOpen = q || open.has(it.id); const menu = () => [...addItems(act, cid, it), ...ends(act, cid, it)];
    return <>
      <div className="tree-item" style={{ paddingLeft: pad }} data-testid="req-folder" tabIndex={0} role="treeitem" aria-selected={false} aria-expanded={!!isOpen} onKeyDown={keys(() => toggle(it.id))} onClick={() => toggle(it.id)} onContextMenu={(e) => ctx(e, menu())}>
        <Icon n={isOpen ? 'chevd' : 'chev'} s={12} /><Icon n="folder" s={14} c="var(--accent2)" /><span className="grow ellipsis" title={it.name}>{it.name}</span><span className="muted num">{countRequests(it.items)}</span>
        <Row kids={[['plus', 'Add request', () => act('addReq', cid, it)], ['dots', 'Menu for ' + it.name, (e) => ctx(under(e), menu())]]} />
      </div>
      {isOpen && it.items.map(c => <Node key={c.id} it={c} cid={cid} depth={depth + 1} open={open} toggle={toggle} q={q} act={act} activeId={activeId} f={f} ctx={ctx} />)}
    </>;
  }
  const menu = () => [{ label: 'Open', icon: 'send', run: () => act('open', cid, it) }, { label: it.ws ? 'Open and connect' : 'Open and send', icon: 'play', run: () => act('openSend', cid, it) }, '-', ...ends(act, cid, it)];
  return (
    <div className={'tree-item' + (activeId === it.id ? ' active' : '')} data-testid="req-row" style={{ paddingLeft: pad + 16 }} tabIndex={0} role="treeitem" aria-selected={activeId === it.id} onKeyDown={keys(() => act('open', cid, it))} onClick={() => act('open', cid, it)} onContextMenu={(e) => ctx(e, menu())}>
      <Badge it={it} /><span className="grow ellipsis" title={it.name}>{it.name}</span>
      <Row kids={[['play', it.ws ? 'Open and connect' : 'Open and send', () => act('openSend', cid, it), 'req-run'], ['dots', 'Menu for ' + it.name, (e) => ctx(under(e), menu()), 'req-menu']]} />
    </div>);
});

function Collection({ c, open, toggle, q, act, activeId, f, ctx }) {
  const isOpen = q || open.has(c.id);
  if ((q || f !== 'all') && !c.items.some(i => matches(i, q, f))) return null;
  const menu = () => [...addItems(act, c.id, null), { label: 'Run collection…', icon: 'play', run: () => act('run', c.id) }, '-', { label: 'Rename…', icon: 'edit', run: () => act('renameColl', c.id) }, { label: 'Duplicate', icon: 'copy', run: () => act('dupColl', c.id) },
    { label: 'Export', icon: 'download', sub: [{ label: 'Collection file (v2.1 JSON)', run: () => act('export', c.id) }, { label: 'OpenAPI 3 (JSON)', run: () => act('exportOpenApi', c.id) }, { label: 'SOAP test project (XML)', run: () => act('exportSoap', c.id) }] }, '-', { label: 'Delete collection', icon: 'trash', danger: true, run: () => act('deleteColl', c.id) }];
  return <>
    <div className="tree-item" data-testid="coll-row" tabIndex={0} role="treeitem" aria-selected={false} aria-expanded={!!isOpen} onKeyDown={keys(() => toggle(c.id))} onClick={() => toggle(c.id)} onContextMenu={(e) => ctx(e, menu())}>
      <Icon n={isOpen ? 'chevd' : 'chev'} s={12} /><Icon n="box" s={14} c="var(--accent2)" /><b className="grow ellipsis" title={c.name}>{c.name}</b>
      <span className="muted num">{countRequests(c.items)}</span>
      <Row kids={[['play', 'Run collection', () => act('run', c.id)], ['plus', 'Add request', () => act('addReq', c.id, null)], ['dots', 'Menu for ' + c.name, (e) => ctx(under(e), menu()), 'coll-menu']]} />
    </div>
    {isOpen && (c.items.length ? c.items.map(it => <Node key={it.id} it={it} cid={c.id} depth={1} open={open} toggle={toggle} q={q} act={act} activeId={activeId} f={f} ctx={ctx} />) : <div className="muted" style={{ padding: '4px 34px' }}>No requests yet</div>)}
  </>;
}

export default function Sidebar({ collections, history, envs, activeEnvId, activeEnvTab, act, activeId, onHistory, onClearHistory, view, setView, panel }) {
  const [open, setOpen] = useState(new Set()); const [ctx, ctxEl] = useContextMenu();
  const [kind, setKind] = useState('all'); const [search, setSearch] = useState(''); const q = useDebounced(search.trim().toLowerCase(), 150);
  // reveal the active request in the tree
  useEffect(() => {
    if (!activeId || !collections) return;
    const trail = (items, path) => { for (const it of items) { if (it.id === activeId) return path; if (it.type === 'folder') { const r = trail(it.items, [...path, it.id]); if (r) return r; } } return null; };
    for (const c of collections) { const r = trail(c.items, [c.id]); if (r) { setOpen(s => r.every(x => s.has(x)) ? s : new Set([...s, ...r])); break; } }
  }, [activeId, collections === null]); // reveal when the active request changes, not on every save (so "Collapse all" stays collapsed)
  // keep the active item in view: scroll it into the visible part of the list, and widen the type filter if it hides it
  useEffect(() => {
    if (!activeId || kind === 'all' || !collections) return;
    const find = (items) => items.some(it => it.id === activeId ? !kindOk(it, kind) : it.type === 'folder' && find(it.items));
    if (collections.some(c => find(c.items))) setKind('all');
  }, [activeId]); // eslint-disable-line
  useEffect(() => { const t = setTimeout(() => document.querySelector('.side .tree-item.active')?.scrollIntoView({ block: 'nearest' }), 60); return () => clearTimeout(t); }, [activeId, activeEnvTab, view]);
  const toggle = (id) => setOpen(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const hist = useMemo(() => { const g = {}; (history || []).forEach(h => { const d = new Date(h.at).toDateString(); (g[d] ||= []).push(h); }); return Object.entries(g); }, [history]);
  const envMenu = (e) => [{ label: 'Open', icon: 'sliders', run: () => act('openEnv', e.id) }, { label: 'Use this environment', icon: 'check', disabled: activeEnvId === e.id, run: () => act('activateEnv', e.id) }, '-', { label: 'Rename…', icon: 'edit', run: () => act('renameEnv', e.id) }, { label: 'Duplicate', icon: 'copy', run: () => act('dupEnv', e.id) }, { label: 'Export', icon: 'download', run: () => act('exportEnv', e.id) }, '-', { label: 'Delete environment', icon: 'trash', danger: true, run: () => act('deleteEnv', e.id) }];
  if (panel.collapsed) return <SideRestore p={panel} />;
  return (<>
    <aside className="side" aria-label="Collections" style={{ width: panel.w }}>
      <PanelBar search={search} setSearch={setSearch} placeholder="Search requests" onCollapse={() => setOpen(new Set())} onHide={panel.toggle}
        plus={[{ label: 'New collection', icon: 'box', run: () => act('newColl') }, { label: 'New environment', icon: 'sliders', run: () => act('newEnv') }]}
        more={[{ label: 'Import…', icon: 'upload', run: () => act('import') }]} />
      <div className="tabs" role="tablist">
        <button role="tab" title="Collections" className={'tab' + (view === 'collections' ? ' active' : '')} onClick={() => setView('collections')}><Icon n="box" s={13} /><span className="tl">Collections</span></button>
        <button role="tab" title="Environments" className={'tab' + (view === 'environments' ? ' active' : '')} onClick={() => setView('environments')}><Icon n="sliders" s={13} /><span className="tl">Environments</span></button>
        <button role="tab" title="History" className={'tab' + (view === 'history' ? ' active' : '')} onClick={() => setView('history')}><Icon n="hist" s={13} /><span className="tl">History</span></button>
      </div>
      {view === 'collections' && collections?.length > 0 && <div className="side-filter"><div className="seg" role="group" aria-label="Request type filter" style={{ margin: 0 }}>
          {[['all', 'All'], ['rest', 'REST'], ['soap', 'SOAP']].map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); if (k !== 'all' && collections) { const ids = []; const walk = (items) => items.forEach(i => { if (i.type === 'folder') { ids.push(i.id); walk(i.items); } }); collections.forEach(c => { ids.push(c.id); walk(c.items); }); setOpen(new Set(ids)); } }} aria-pressed={kind === k}>{l}</button>)}</div></div>}
      <div className="col" style={{ flex: 1, overflow: 'auto', padding: 6 }} {...(view === 'collections' && collections?.length ? { role: 'tree', 'aria-label': 'Collections' } : {})}>
        {view === 'collections' && (collections === null ? [1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 24, margin: 4 }} />)
          : collections.length ? collections.map(c => <Collection key={c.id} c={c} open={open} toggle={toggle} q={q} act={act} activeId={activeId} f={kind} ctx={ctx} />)
          : <div className="empty"><div><Icon n="box" s={28} c="var(--muted)" /><p>No collections yet</p><button className="btn primary" onClick={() => act('newColl')}>Create collection</button> <button className="btn" onClick={() => act('import')}>Import</button></div></div>)}
        {view === 'environments' && <>
          <div className={'tree-item' + (activeEnvTab === '__globals' ? ' active' : '')} onClick={() => act('openEnv', '__globals')}><Icon n="globe" s={14} c="var(--info)" /><span className="grow">Globals</span></div>
          {envs === null ? <div className="skeleton" style={{ height: 24, margin: 4 }} /> : envs.map(e => (
            <div key={e.id} className={'tree-item' + (activeEnvTab === e.id ? ' active' : '')} onClick={() => act('openEnv', e.id)} onContextMenu={(ev) => ctx(ev, envMenu(e))}>
              <Icon n="gear" s={14} c="var(--accent2)" /><span className="grow ellipsis">{e.name}</span>
              <span className="muted" style={{ fontSize: 11 }}>{e.values.filter(v => v.key).length}</span>
              {activeEnvId === e.id ? <span className="chip ok" style={{ padding: '0 6px' }}>active</span> : null}
              <Row kids={[activeEnvId !== e.id && ['check', 'Use this environment', () => act('activateEnv', e.id)], ['dots', 'Menu for ' + e.name, (ev) => ctx(under(ev), envMenu(e))]]} />
            </div>))}
          <div className="row" style={{ padding: 8, gap: 6 }}><button className="btn sm" onClick={() => act('newEnv')}><Icon n="plus" s={12} />New environment</button><button className="btn sm" onClick={() => act('import')}><Icon n="upload" s={12} />Import</button></div>
          {envs?.length === 0 && <div className="muted" style={{ padding: '4px 10px' }}>Create an environment to hold variables like <code>{'{{baseUrl}}'}</code> per stage (dev, staging, prod).</div>}
        </>}
        {view === 'history' && (hist.length ? <>
          <button className="btn sm ghost" style={{ alignSelf: 'flex-end' }} onClick={onClearHistory}>Clear all</button>
          {hist.map(([day, list]) => <div key={day}><div className="muted" style={{ padding: '6px 8px', fontSize: 11 }}>{day === new Date().toDateString() ? 'Today' : day}</div>
            {list.filter(h => !q || (h.url + h.method).toLowerCase().includes(q)).map(h => <div key={h.id} className="tree-item" onClick={() => onHistory(h)} title={fmtDate(h.at)}>
              <span className={'method m-' + (h.req?.soap ? 'SOAP' : h.method)}>{h.req?.soap ? 'SOAP' : h.method}</span><span className="grow ellipsis mono" style={{ fontSize: 12 }}>{h.url.replace(/^https?:\/\//, '')}</span>
              <span className={'chip s' + Math.min(5, Math.max(2, Math.floor(h.status / 100)))} style={{ padding: '0 6px' }}>{h.status}</span></div>)}</div>)}</>
          : <div className="empty">Requests you send will appear here</div>)}
      </div>
      {ctxEl}
    </aside>
    <SideResizer p={panel} />
  </>);
}
