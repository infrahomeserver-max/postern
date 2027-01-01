import { useState, useEffect, useRef, useCallback } from 'react';
import { Icon } from '../../ui.jsx';
const join = (a, b) => (a.endsWith('/') ? a : a + '/') + b;

const ancestors = (p) => { const out = ['/']; let acc = ''; for (const part of String(p || '/').split('/').filter(Boolean)) { acc += '/' + part; out.push(acc); } return out; };
const ci = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/* Folders-only tree above a file list. Folders load when opened. Drop files on a folder to copy them into it. */
export default function FolderTree({ fetchDir, path, items, onGo, onDropTo }) {
  const [kids, setKids] = useState({}); const [open, setOpen] = useState(() => new Set(['/'])); const [over, setOver] = useState(null);
  const asked = useRef(new Set());
  const load = useCallback((p) => {
    if (asked.current.has(p)) return; asked.current.add(p);
    fetchDir(p).then(r => setKids(k => ({ ...k, [p]: r.items.filter(i => i.type === 'dir').map(i => i.name).sort(ci) }))).catch(() => { asked.current.delete(p); setKids(k => ({ ...k, [p]: [] })); });
  }, [fetchDir]);
  useEffect(() => { const a = ancestors(path); a.forEach(load); setOpen(o => new Set([...o, ...a])); }, [path, load]);
  useEffect(() => { if (items) setKids(k => ({ ...k, [path]: items.filter(i => i.type === 'dir').map(i => i.name).sort(ci) })); }, [items, path]);   // keeps the current folder's children fresh after create / delete
  const toggle = (p) => setOpen(o => { const n = new Set(o); if (n.has(p)) n.delete(p); else { n.add(p); load(p); } return n; });
  const row = (p, name, depth) => {
    const isOpen = open.has(p), list = kids[p], cur = p === path;
    return (
      <div key={p} role="treeitem" aria-label={name} aria-selected={cur} aria-expanded={isOpen}>
        <div className={'ft-row' + (cur ? ' cur' : '') + (over === p ? ' over' : '')} style={{ paddingLeft: 6 + depth * 14 }} data-testid="ft-row"
          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(p); }} onDragLeave={() => setOver(o => o === p ? null : o)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(null); try { const d = JSON.parse(e.dataTransfer.getData('application/x-devhub')); onDropTo(d, p); } catch { /* not ours */ } }}>
          <button className="ft-arrow" aria-label={isOpen ? 'Collapse ' + name : 'Expand ' + name} onClick={() => toggle(p)}>{list && !list.length ? null : <Icon n={isOpen ? 'chevd' : 'chev'} s={12} />}</button>
          <button className="ft-name" onClick={() => onGo(p)} title={p}><Icon n="folder" s={13} c="var(--accent2)" />{name}</button>
        </div>
        {isOpen && list?.length > 0 && <div role="group">{list.map(n => row(join(p, n), n, depth + 1))}</div>}
      </div>);
  };
  return <div className="ft" role="tree" aria-label="Folders">{row('/', '/', 0)}</div>;
}
