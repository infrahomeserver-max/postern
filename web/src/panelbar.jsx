import { useEffect, useState } from 'react';
import { Icon, boxOf, uiZoom } from './ui.jsx';

/** A small dropdown for the side panels: `items` = [{ label, icon, run, danger, disabled } | '-']. Opens under the button, closes on a click elsewhere or Escape. */
export function PanelMenu({ icon, title, items, primary, testid, tour }) {
  const [at, setAt] = useState(null);
  useEffect(() => {
    if (!at) return undefined;
    const h = (e) => { if (!e.target.closest?.('.tree-menu')) setAt(null); }; const k = (e) => { if (e.key === 'Escape') setAt(null); };
    addEventListener('mousedown', h); addEventListener('keydown', k); return () => { removeEventListener('mousedown', h); removeEventListener('keydown', k); };
  }, [at]);
  return (<>
    <button type="button" className={'icon-btn' + (primary ? ' pb-primary' : '')} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={!!at} data-testid={testid} data-tour={tour}
      onClick={(e) => { const r = boxOf(e.currentTarget); setAt(at ? null : { x: r.left, y: r.bottom + 4 }); }}><Icon n={icon} /></button>
    {at && <div className="tree-menu" role="menu" style={{ left: Math.min(at.x, innerWidth / uiZoom() - 240), top: at.y }}>
      {items.map((it, i) => (it === '-' ? <div key={i} className="mpop-sep" /> : it.heading ? <div key={i} className="muted" style={{ fontSize: 11, padding: i ? '8px 10px 2px' : '4px 10px 2px' }}>{it.heading}</div> :
        <button key={i} role="menuitem" className="mi" disabled={it.disabled} style={it.danger ? { color: 'var(--err)' } : undefined} onClick={() => { setAt(null); it.run(); }}>{it.icon && <Icon n={it.icon} s={13} />}{it.label}</button>))}
    </div>}
  </>);
}

/** The top row every side panel shares: search, collapse all, New (+), Import / Export (⇅) and hide the panel. */
export default function PanelBar({ search, setSearch, placeholder = 'Search', onCollapse, plus, 'plus-tour': plusTour, more, onHide }) {
  return (
    <div className="row panel-bar" style={{ padding: 8, gap: 4 }}>
      <div className="grow row" style={{ position: 'relative', minWidth: 0 }}><span style={{ position: 'absolute', left: 8, color: 'var(--muted)', display: 'flex' }}><Icon n="search" s={13} /></span>
        <input style={{ width: '100%', paddingLeft: 28 }} placeholder={placeholder} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={placeholder} /></div>
      {onCollapse && <button type="button" className="icon-btn" title="Collapse all folders" aria-label="Collapse all" onClick={onCollapse}><Icon n="collapse" /></button>}
      {plus && <PanelMenu icon="plus" title="New…" items={plus} primary testid="panel-new" tour={plusTour} />}
      {more && <PanelMenu icon="swap" title="Import / Export" items={more} testid="panel-more" />}
      {onHide && <button type="button" className="icon-btn" title="Hide side panel (Ctrl+B)" aria-label="Hide side panel" onClick={onHide}><Icon n="panel" /></button>}
    </div>
  );
}
