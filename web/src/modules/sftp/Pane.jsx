import { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import FolderTree from './FolderTree.jsx';
import { Icon, useContextMenu } from '../../ui.jsx';
import { fmtBytes, fmtDate } from '../../api.js';

const ROW = 26;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/* Windowed list: only the rows in view are in the DOM, so 100k-entry directories stay smooth. */
export default function Pane({ id, kind, title, path, items, loading, error, onGo, onAction, onDropItems, onDropFiles, menuFor, selection, setSelection, onStatus, home = '/', copyTo, style, fetchDir, onDropToDir }) {
  const [sort, setSort] = useState({ by: 'name', dir: 1 });
  const [scroll, setScroll] = useState(0); const [h, setH] = useState(400);
  const [filter, setFilter] = useState(''); const [addr, setAddr] = useState(path); const [over, setOver] = useState(false);
  const box = useRef(); const last = useRef(null);
  const [ctx, ctxEl] = useContextMenu();
  const [treeOn, setTreeOnS] = useState(() => { try { return localStorage.getItem('dh.txTree') !== '0'; } catch { return true; } });
  const setTreeOn = (v) => { setTreeOnS(v); try { localStorage.setItem('dh.txTree', v ? '1' : '0'); } catch { /* */ } };
  const [treeH, setTreeH] = useState(() => { try { return Math.min(400, Math.max(50, Number(localStorage.getItem('dh.txTreeH')) || 120)); } catch { return 120; } });
  const startTreeDrag = (e) => { e.preventDefault(); const y0 = e.clientY, h0 = treeH; let h = h0; const mv = (ev) => { h = Math.min(400, Math.max(50, h0 + ev.clientY - y0)); setTreeH(h); }; const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); try { localStorage.setItem('dh.txTreeH', String(h)); } catch { /* */ } }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); };
  const [hidden, setHiddenS] = useState(() => { try { return localStorage.getItem('dh.txHidden') === '1'; } catch { return false; } });   // true = hide dot-files
  const setHidden = (v) => { setHiddenS(v); try { localStorage.setItem('dh.txHidden', v ? '1' : '0'); } catch { /* */ } };
  const nav = useRef({ stack: [], i: -1, skip: false }); const [, force] = useState(0);
  useEffect(() => { const n = nav.current; if (n.skip) { n.skip = false; return; } if (n.stack[n.i] === path) return; n.stack = n.stack.slice(0, n.i + 1); n.stack.push(path); n.i = n.stack.length - 1; force(x => x + 1); }, [path]);
  const step = (d) => { const n = nav.current; const t = n.stack[n.i + d]; if (t == null) return; n.i += d; n.skip = true; force(x => x + 1); onGo(t); };

  useEffect(() => setAddr(path), [path]);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setH(el.clientHeight)); ro.observe(el); setH(el.clientHeight); return () => ro.disconnect(); }, []);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; setFilter(''); }, [path]);

  const rows = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = (items || []).filter(i => (!hidden || !i.name.startsWith('.')) && (!f || i.name.toLowerCase().includes(f)));
    const k = sort.by, d = sort.dir;
    return list.sort((a, b) => {
      if ((a.type === 'dir') !== (b.type === 'dir')) return a.type === 'dir' ? -1 : 1;
      const r = k === 'name' ? collator.compare(a.name, b.name) : (a[k] ?? 0) - (b[k] ?? 0);
      return r * d;
    });
  }, [items, sort, filter, hidden]);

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
    <div className={'pane' + (over ? ' dropping' : '')} style={style} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop={drop}>
      <div className="pane-bar">
        <span className="chip" style={{ maxWidth: 150 }} title={kind === 'local' ? 'This computer' : 'Server'}><Icon n={kind === 'local' ? 'panel' : 'server'} s={12} /><span className="ellipsis">{title}</span></span>
        <button className="icon-btn" title="Back" onClick={() => step(-1)} disabled={nav.current.i <= 0} aria-label="Back"><Icon n="chevl" s={15} /></button>
        <button className="icon-btn" title="Forward" onClick={() => step(1)} disabled={nav.current.i >= nav.current.stack.length - 1} aria-label="Forward"><Icon n="chev" s={15} /></button>
        <button className="icon-btn" title="Parent folder" onClick={() => onGo(parent(path))} disabled={path === '/'} aria-label="Parent folder"><Icon n="up" s={15} /></button>
        <button className="icon-btn" title="Home folder" onClick={() => onGo(home)} aria-label="Home folder"><Icon n="home" s={15} /></button>
        <button className="icon-btn" title="Refresh (F5)" onClick={() => onAction('refresh', [])} aria-label="Refresh"><Icon n="refresh" s={15} /></button>
        <input className="grow mono pane-addr" value={addr} onChange={(e) => setAddr(e.target.value)} aria-label={title + ' path'}
          onKeyDown={(e) => e.key === 'Enter' && onGo(addr || '/')} onBlur={() => setAddr(path)} spellCheck={false} />
        <button className={'icon-btn' + (hidden ? '' : ' on')} title={hidden ? 'Hidden files are hidden — click to show' : 'Showing hidden files — click to hide'} onClick={() => setHidden(!hidden)} aria-label="Toggle hidden files" aria-pressed={!hidden}><Icon n="eye" s={15} /></button>
        {fetchDir && <button className={'icon-btn' + (treeOn ? ' on' : '')} title={treeOn ? 'Hide folder tree' : 'Show folder tree'} onClick={() => setTreeOn(!treeOn)} aria-label="Toggle folder tree" aria-pressed={treeOn} data-testid="tree-toggle"><Icon n="collapse" s={15} /></button>}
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
        <span className="grow" />
        <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 110, padding: '3px 8px', fontSize: 12 }} aria-label="Filter files" />
      </div>
      {fetchDir && treeOn && <><div className="pane-tree" style={{ height: treeH }}><FolderTree fetchDir={fetchDir} path={path} items={items} onGo={onGo} onDropTo={(d, target) => d.id !== id || target !== path ? onDropToDir(d, target) : null} /></div><div className="tree-gutter" role="separator" aria-orientation="horizontal" title="Drag to resize the folder tree" onPointerDown={startTreeDrag} /></>}
      <div ref={box} tabIndex={0} onKeyDown={keys} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} style={{ flex: 1, overflow: 'auto', position: 'relative', outline: 'none' }}
        onContextMenu={(e) => { if (e.target === e.currentTarget || e.target.dataset.fill) ctx(e, menuFor(null, [])); }} onClick={(e) => { if (e.target === e.currentTarget || e.target.dataset.fill) setSelection(new Set()); }}>
        <div className="fl-head" style={{ position: 'sticky', top: 0, zIndex: 2 }}><span onClick={() => sortBy('name')}>Name{arrow('name')}</span><span onClick={() => sortBy('size')} className="fl-size">Size{arrow('size')}</span><span onClick={() => sortBy('mtime')}>Modified{arrow('mtime')}</span><span>{kind === 'remote' ? 'Perms' : ''}</span></div>
        {loading && !items && [...Array(8)].map((_, i) => <div key={i} className="skeleton" style={{ height: 16, margin: '5px 10px', width: `${40 + (i * 13) % 50}%` }} />)}
        {error && <div className="empty" role="alert"><div><div className="chip err" style={{ marginBottom: 8 }}>{error}</div></div></div>}
        {!error && items && !rows.length && <div className="empty">{filter ? 'No matches' : 'This folder is empty'}</div>}
        <div data-fill="1" style={{ height: rows.length * ROW, position: 'relative', opacity: loading && items ? 0.55 : 1, transition: 'opacity .15s' }}>
          {rows.slice(start, end).map((it, k) => {
            const i = start + k;
            return (
              <div key={it.name} className={'fl-row' + (sel.has(it.name) ? ' sel' : '')} style={{ top: i * ROW }} draggable onDragStart={(e) => dragStart(e, it)}
                onClick={(e) => click(e, it, i)} onDoubleClick={() => open(it)}
                onContextMenu={(e) => { if (!sel.has(it.name)) setSelection(new Set([it.name])); ctx(e, menuFor(it, sel.has(it.name) ? selected : [it])); }}>
                <span className="row ellipsis" style={{ gap: 7 }}><Icon n={it.type === 'dir' ? 'folder' : it.link ? 'link' : 'file'} s={14} c={it.type === 'dir' ? 'var(--warn)' : 'var(--muted)'} /><span className="ellipsis" title={it.name}>{it.name}</span></span>
                <span className="muted fl-size">{it.type === 'file' ? fmtBytes(it.size) : ''}</span>
                <span className="muted ellipsis">{fmtDate(it.mtime)}</span>
                <span className="muted mono" style={{ fontSize: 11 }}>{it.perm}</span>
              </div>);
          })}
        </div>
      </div>
      {ctxEl}
    </div>
  );
}

export const join = (a, b) => (a.endsWith('/') ? a : a + '/') + b;
export const parent = (p) => { const s = p.replace(/\/+$/, ''); const i = s.lastIndexOf('/'); return i <= 0 ? '/' : s.slice(0, i); };
