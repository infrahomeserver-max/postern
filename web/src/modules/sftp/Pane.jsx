import { useState, useRef, useMemo, useEffect } from 'react';
import FolderTree from './FolderTree.jsx';
import { Icon, useContextMenu } from '../../ui.jsx';
import { usePanel, SectionBar } from '../../panels.jsx';
import { fmtBytes, fmtDate } from '../../api.js';
import { COLS, useColumns, shown, writer, zoneText, offsetText, here } from './columns.js';

const ROW = 26;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/* how the folder tree was left in 0.2.52 and earlier */
const oldTree = (() => { try { const h = Number(localStorage.getItem('dh.txTreeH')); return { size: h >= 50 && h <= 400 ? h : 120, min: 50, max: 600, mode: localStorage.getItem('dh.txTree') === '0' ? 'min' : '' }; } catch { return { size: 120, min: 50, max: 600 }; } })();

/* Windowed list: only the rows in view are in the DOM, so 100k-entry directories stay smooth. */
export default function Pane({ id, kind, title, path, items, loading, error, onGo, onAction, onDropItems, onDropFiles, menuFor, selection, setSelection, onStatus, home = '/', copyTo, style, fetchDir, onDropToDir, p, strip, place, zone, askZone }) {
  const [sort, setSort] = useState({ by: 'name', dir: 1 });
  const [scroll, setScroll] = useState(0); const [h, setH] = useState(400); const [narrow, setNarrow] = useState(false);
  const [filter, setFilter] = useState(''); const [addr, setAddr] = useState(path); const [over, setOver] = useState(false);
  const box = useRef(); const last = useRef(null);
  const [ctx, ctxEl] = useContextMenu();
  const tree = usePanel('txtree', oldTree);   // Folders and Files share the height of the pane: one is minimized when the other fills it
  const files = { isMin: tree.isMax, isMax: tree.isMin, fold: tree.fill, fill: tree.fold };
  const [hidden, setHiddenS] = useState(() => { try { return localStorage.getItem('dh.txHidden') === '1'; } catch { return false; } });   // true = hide dot-files
  const setHidden = (v) => { setHiddenS(v); try { localStorage.setItem('dh.txHidden', v ? '1' : '0'); } catch { /* */ } };
  const nav = useRef({ stack: [], i: -1, skip: false }); const [, force] = useState(0);
  useEffect(() => { const n = nav.current; if (n.skip) { n.skip = false; return; } if (n.stack[n.i] === path) return; n.stack = n.stack.slice(0, n.i + 1); n.stack.push(path); n.i = n.stack.length - 1; force(x => x + 1); }, [path]);
  const step = (d) => { const n = nav.current; const t = n.stack[n.i + d]; if (t == null) return; n.i += d; n.skip = true; force(x => x + 1); onGo(t); };

  useEffect(() => setAddr(path), [path]);
  useEffect(() => { const el = box.current; if (!el) return; const look = () => { setH(el.clientHeight); setNarrow(el.clientWidth > 0 && el.clientWidth < 480); }; const ro = new ResizeObserver(look); ro.observe(el); look(); return () => ro.disconnect(); }, [p.isMin]);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; setFilter(''); }, [path]);

  const rows = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = (items || []).filter(i => (!hidden || !i.name.startsWith('.')) && (!f || i.name.toLowerCase().includes(f)));
    const k = sort.by, d = sort.dir;
    return list.sort((a, b) => {
      if ((a.type === 'dir') !== (b.type === 'dir')) return a.type === 'dir' ? -1 : 1;
      const r = ['name', 'perm', 'owner'].includes(k) ? collator.compare(a[k] || '', b[k] || '') || collator.compare(a.name, b.name) : (a[k] ?? 0) - (b[k] ?? 0);
      return r * d;
    });
  }, [items, sort, filter, hidden]);

  /* columns and time zone */
  const cols = useColumns(); const mine = shown(cols.on, place).filter((k) => !(k === 'perm' && narrow && cols.on.join() === 'size,mtime,perm')); const inZone = cols.zone === 'utc' ? { name: 'UTC', offset: 0 } : cols.zone === 'server' && kind === 'remote' ? zone : null; const when = writer(inZone);
  const grid = { gridTemplateColumns: ['minmax(140px, 1fr)', ...mine.map((k) => COLS[k][1] + 'px')].join(' ') }; const wide = 140 + 20 + mine.reduce((a, k) => a + COLS[k][1] + 10, 0);
  const cell = (it, k) => (k === 'size' ? (it.type === 'file' ? fmtBytes(it.size) : '') : k === 'perm' ? it.perm : k === 'owner' ? [it.owner, it.group].filter(Boolean).join(' : ') : it[k] ? when(it[k]) : '–');
  const colMenu = (e) => ctx(e, [{ heading: 'Columns' }, ...Object.entries(COLS).map(([k, [label, , tip, at]]) => ({ label, title: at.includes(place) ? tip : place === 'f' ? 'FTP does not report this' : place === 's' ? 'SFTP does not report this' : 'Only for files on a server', checked: cols.on.includes(k) && at.includes(place), disabled: !at.includes(place), run: () => cols.toggle(k) })), '-',
    { heading: 'Show times in' }, { label: `This computer (${zoneText(here())})`, checked: cols.zone === 'here', run: () => cols.save({ zone: 'here' }) }, { label: zone ? `Server (${zoneText(zone)})` : 'Server’s time zone', title: place === 'f' ? 'An FTP server does not say its time zone' : 'For files on the server', disabled: place === 'f', checked: cols.zone === 'server', run: () => askZone().then((z) => z && cols.save({ zone: 'server' })) }, { label: 'UTC', checked: cols.zone === 'utc', run: () => cols.save({ zone: 'utc' }) }]);

  const start = Math.max(0, Math.floor((scroll - 26) / ROW) - 8), end = Math.min(rows.length, Math.ceil((scroll + h) / ROW) + 8);
  const sel = selection;
  const click = (e, it, i) => {
    let n = new Set(sel);
    if (e.shiftKey && last.current != null) { n = new Set(); const [a, b] = [Math.min(last.current, i), Math.max(last.current, i)]; for (let j = a; j <= b; j++) n.add(rows[j].name); }
    else if (e.ctrlKey || e.metaKey) { n.has(it.name) ? n.delete(it.name) : n.add(it.name); last.current = i; }
    else { n = new Set([it.name]); last.current = i; }
    setSelection(n);
  };
  const selected = rows.filter(r => sel.has(r.name));
  useEffect(() => { onStatus?.({ count: rows.length, selected: selected.length, bytes: selected.reduce((a, b) => a + (b.type === 'file' ? b.size : 0), 0) }); }, [rows.length, sel]); // eslint-disable-line

  const open = (it) => it.type === 'dir' ? onGo(join(path, it.name)) : onAction('dblclick', [it]);
  const keys = (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Enter' && selected.length === 1) open(selected[0]);
    else if (e.key === 'Delete' && selected.length) onAction('delete', selected);
    else if (e.key === 'F2' && selected.length === 1) onAction('rename', selected);
    else if (e.key === 'Backspace') onGo(parent(path));
    else if ((e.ctrlKey || e.metaKey) && e.key === 'a') { e.preventDefault(); setSelection(new Set(rows.map(r => r.name))); }
    else if (e.key === 'F5') { e.preventDefault(); onAction('refresh', []); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); const i = rows.findIndex(r => r.name === [...sel].pop()); const n = Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
      if (rows[n]) { setSelection(new Set([rows[n].name])); last.current = n; const el = box.current; if (n * ROW < el.scrollTop) el.scrollTop = n * ROW; else if (26 + (n + 1) * ROW > el.scrollTop + h) el.scrollTop = 26 + (n + 1) * ROW - h; }
    }
  };
  const sortBy = (by) => setSort(s => ({ by, dir: s.by === by ? -s.dir : 1 }));
  const arrow = (by) => sort.by === by ? (sort.dir > 0 ? ' ▲' : ' ▼') : '';

  const dragStart = (e, it) => {
    const names = sel.has(it.name) ? [...sel] : [it.name];
    if (!sel.has(it.name)) setSelection(new Set([it.name]));
    e.dataTransfer.setData('application/x-devhub', JSON.stringify({ id, kind, path, names }));
    e.dataTransfer.effectAllowed = 'copy';
  };
  const drop = (e) => {
    e.preventDefault(); setOver(false);
    const raw = e.dataTransfer.getData('application/x-devhub');
    if (raw) { const d = JSON.parse(raw); if (d.id !== id) onDropItems(d); }
    else if (e.dataTransfer.files?.length && onDropFiles) onDropFiles([...e.dataTransfer.files]);
  };

  return (
    <div className={'pane' + (narrow ? ' narrow' : '') + (over ? ' dropping' : '') + (p.isMin ? (strip ? ' min-strip' : ' min-bar') : '')} data-testid="pane" data-pane={id} style={style} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop={drop}>
      <SectionBar title={title} p={p} noMax={p.only} testid="pane-head" info={<span className="muted ellipsis">{kind === 'local' ? 'This computer' : 'Server'}{items ? ` · ${rows.length.toLocaleString()} item${rows.length === 1 ? '' : 's'}` : ''}</span>} />
      {!p.isMin && <>
      <div className="pane-bar">
        <button className="icon-btn" title="Back" onClick={() => step(-1)} disabled={nav.current.i <= 0} aria-label="Back"><Icon n="chevl" s={15} /></button>
        <button className="icon-btn" title="Forward" onClick={() => step(1)} disabled={nav.current.i >= nav.current.stack.length - 1} aria-label="Forward"><Icon n="chev" s={15} /></button>
        <button className="icon-btn" title="Parent folder" onClick={() => onGo(parent(path))} disabled={path === '/'} aria-label="Parent folder"><Icon n="up" s={15} /></button>
        <button className="icon-btn" title="Home folder" onClick={() => onGo(home)} aria-label="Home folder"><Icon n="home" s={15} /></button>
        <button className="icon-btn" title="Refresh (F5)" onClick={() => onAction('refresh', [])} aria-label="Refresh"><Icon n="refresh" s={15} /></button>
        <input className="grow mono pane-addr" value={addr} onChange={(e) => setAddr(e.target.value)} aria-label={title + ' path'}
          onKeyDown={(e) => e.key === 'Enter' && onGo(addr || '/')} onBlur={() => setAddr(path)} spellCheck={false} />
        <button className={'icon-btn' + (hidden ? '' : ' on')} title={hidden ? 'Hidden files are hidden — click to show' : 'Showing hidden files — click to hide'} onClick={() => setHidden(!hidden)} aria-label="Toggle hidden files" aria-pressed={!hidden}><Icon n="eye" s={15} /></button>
        <button className="icon-btn" title="Copy path" onClick={() => onAction('copyDir', [])} aria-label="Copy path"><Icon n="copy" s={15} /></button>
        <button className="icon-btn" title="New folder" onClick={() => onAction('mkdir', [])} aria-label="New folder"><Icon n="folder" s={15} /></button>
        <button className="icon-btn" title="New file" onClick={() => onAction('newfile', [])} aria-label="New file"><Icon n="file" s={15} /></button>
      </div>
      <div className="pane-bar pane-acts">
        {copyTo && <button className="btn sm primary" disabled={!selected.length} onClick={() => onAction('copyOver', selected)} title="Copy the selected items to the other pane (or double-click a file)"><Icon n={kind === 'local' ? 'upload' : 'download'} s={13} />{copyTo}</button>}
        {kind === 'remote' && !copyTo && <button className="btn sm" disabled={!selected.length} onClick={() => onAction('download', selected)}><Icon n="download" s={13} />Download</button>}
        {kind === 'remote' && <button className="btn sm" onClick={() => onAction('uploadPick', [])}><Icon n="upload" s={13} />Upload</button>}
        <button className="btn sm" disabled={selected.length !== 1 || selected[0]?.type !== 'file'} onClick={() => onAction('edit', selected)}><Icon n="edit" s={13} />Edit</button>
        <button className="btn sm" disabled={selected.length !== 1} onClick={() => onAction('rename', selected)}>Rename</button>
        <button className="btn sm danger" disabled={!selected.length} onClick={() => onAction('delete', selected)}><Icon n="trash" s={13} />Delete</button>
      </div>
      {fetchDir && <><SectionBar mini title="Folders" p={tree} testid="tree-head" />
        {!tree.isMin && <div className="pane-tree" style={tree.isMax ? { flex: 1 } : { height: tree.size }}><FolderTree fetchDir={fetchDir} path={path} items={items} onGo={onGo} onDropTo={(d, target) => d.id !== id || target !== path ? onDropToDir(d, target) : null} /></div>}
        {!tree.mode && <div className="tree-gutter" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="Resize folders" aria-valuenow={tree.size} title="Drag to resize" onPointerDown={tree.drag(1)} onKeyDown={tree.onKey(1)} />}
        <SectionBar mini title="Files" p={files} testid="files-head" info={<>{selected.length > 0 && <span className="muted">{selected.length} selected</span>}{inZone && <span className="muted" style={{ flex: 'none' }} data-testid="zone-note" title={`Times of ${inZone.name === 'UTC' ? 'UTC' : 'the server: ' + zoneText(inZone)}. Right-click the headings to change it.`}>{inZone.name === 'UTC' ? 'UTC' : offsetText(inZone.offset)}</span>}</>}>
          <input type="search" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 130 }} aria-label="Filter files" /></SectionBar></>}
      <div ref={box} tabIndex={0} onKeyDown={keys} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} style={{ flex: 1, overflow: 'auto', position: 'relative', outline: 'none', display: fetchDir && tree.isMax ? 'none' : undefined }}
        onContextMenu={(e) => { if (e.target === e.currentTarget || e.target.dataset.fill) ctx(e, menuFor(null, [])); }} onClick={(e) => { if (e.target === e.currentTarget || e.target.dataset.fill) setSelection(new Set()); }}>
        <div className="fl-head" data-testid="fl-head" title="Right-click for more columns" style={{ position: 'sticky', top: 0, zIndex: 2, minWidth: wide, ...grid }} onContextMenu={colMenu}><span onClick={() => sortBy('name')}>Name{arrow('name')}</span>{mine.map((k) => <span key={k} title={COLS[k][2]} className={k === 'size' ? 'fl-size' : undefined} onClick={() => sortBy(k)}>{COLS[k][0]}{arrow(k)}</span>)}</div>
        {loading && !items && [...Array(8)].map((_, i) => <div key={i} className="skeleton" style={{ height: 16, margin: '5px 10px', width: `${40 + (i * 13) % 50}%` }} />)}
        {error && <div className="empty" role="alert"><div><div className="chip err" style={{ marginBottom: 8 }}>{error}</div></div></div>}
        {!error && items && !rows.length && <div className="empty">{filter ? 'No matches' : 'This folder is empty'}</div>}
        <div data-fill="1" style={{ height: rows.length * ROW, minWidth: wide, position: 'relative', opacity: loading && items ? 0.55 : 1, transition: 'opacity .15s' }}>
          {rows.slice(start, end).map((it, k) => {
            const i = start + k;
            return (
              <div key={it.name} className={'fl-row' + (sel.has(it.name) ? ' sel' : '')} style={{ top: i * ROW, ...grid }} draggable onDragStart={(e) => dragStart(e, it)}
                onClick={(e) => click(e, it, i)} onDoubleClick={() => open(it)}
                onContextMenu={(e) => { if (!sel.has(it.name)) setSelection(new Set([it.name])); ctx(e, menuFor(it, sel.has(it.name) ? selected : [it])); }}>
                <span className="row ellipsis" style={{ gap: 7 }}><Icon n={it.type === 'dir' ? 'folder' : it.link ? 'link' : 'file'} s={14} c={it.type === 'dir' ? 'var(--accent2)' : 'var(--muted)'} /><span className="ellipsis" title={it.name}>{it.name}</span></span>
                {mine.map((k) => { const t = COLS[k][1] === 138 && it[k]; return <span key={k} className={'muted ellipsis' + (k === 'size' ? ' fl-size' : k === 'perm' ? ' mono fl-perm' : '')} title={t && inZone ? `${fmtDate(it[k])} on this computer` : undefined}>{cell(it, k)}</span>; })}
              </div>);
          })}
        </div>
      </div>
      </>}
      {ctxEl}
    </div>
  );
}

export const join = (a, b) => (a.endsWith('/') ? a : a + '/') + b;
export const parent = (p) => { const s = p.replace(/\/+$/, ''); const i = s.lastIndexOf('/'); return i <= 0 ? '/' : s.slice(0, i); };
