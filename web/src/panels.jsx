import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, useContextMenu, uiZoom, boxOf } from './ui.jsx';

const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

/** One panel that can be folded to its bar, filled up, and dragged to another size. `mode`: '' (normal), 'min' or 'max'. Kept in this browser. */
export function usePanel(key, { size = 0, min = 60, max = 900, mode = '' } = {}) {
  const k = 'dh.panel.' + key;
  const [s, setS] = useState(() => { const v = get(k) || {}; const n = Number(v.size); return { mode: ['', 'min', 'max'].includes(v.mode) ? v.mode : mode, size: n >= min && n <= max ? n : size }; });
  const change = useCallback((p) => setS((o) => { const n = { ...o, ...p }; put(k, n); return n; }), [k]);
  const fold = () => change({ mode: s.mode === 'min' ? '' : 'min' }), fill = () => change({ mode: s.mode === 'max' ? '' : 'max' });
  // `dir` 1: dragging down makes it larger, -1: dragging up does
  const drag = (dir = 1) => (e) => {
    e.preventDefault(); const y0 = e.clientY, h0 = s.size; document.body.classList.add('resizing-y');
    const at = (ev) => Math.round(Math.min(max, Math.min(innerHeight / uiZoom() * 0.75, Math.max(min, h0 + dir * (ev.clientY - y0) / uiZoom()))));
    const mv = (ev) => setS((o) => ({ ...o, mode: '', size: at(ev) })); const up = (ev) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.classList.remove('resizing-y'); if (Math.abs(ev.clientY - y0) > 2) change({ mode: '', size: at(ev) }); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  const key2 = (dir = 1) => (e) => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d) { e.preventDefault(); change({ mode: '', size: Math.min(max, Math.max(min, s.size + dir * d * 16)) }); } };
  return { ...s, isMin: s.mode === 'min', isMax: s.mode === 'max', fold, fill, change, drag, onKey: key2, reset: () => change({ mode: '', size }) };
}

/** The bar on top of a panel, the same on every page: arrow and title, details, then on the right find, buttons and maximize. */
export function SectionBar({ title, p, info, children, testid, tour, mini, style, noMax }) {
  return (
    <div className={'row pbar' + (mini ? ' mini' : '')} data-testid={testid} style={style} onDoubleClick={(e) => { if (!noMax && e.target === e.currentTarget) p.fill(); }}>
      {p.only ? <b>{title}</b> : <button type="button" className="fold-btn" aria-expanded={!p.isMin} onClick={p.fold} title={p.isMin ? `Show ${title}` : `Minimize ${title}`}><Icon n={p.isMin ? 'chev' : 'chevd'} s={14} /><b data-tour={tour}>{title}</b></button>}
      {info}<span className="grow" />
      {!p.isMin && children}
      {!noMax && <button type="button" className="icon-btn" onClick={p.fill} title={p.isMax ? 'Back to normal size' : `Maximize ${title}`} aria-label={p.isMax ? `Normal size: ${title}` : `Maximize ${title}`} aria-pressed={p.isMax}><Icon n={p.isMax ? 'shrink' : 'expand'} s={14} /></button>}
    </div>);
}

/** A find box for a list: shows "2 of 9", Enter and ▼ go on, Shift+Enter and ▲ go back. */
export function FindBox({ value, onChange, at, count, go, label, testid, onEsc }) {
  return (
    <span className="row findbox" role="search">
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} spellCheck={false} data-testid={testid}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (count) go(e.shiftKey ? -1 : 1); } if (e.key === 'Escape' && onEsc) { e.preventDefault(); e.stopPropagation(); onEsc(); } else if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }} />
      {value.trim() && <><span className="muted" role="status" data-testid={testid && testid + '-count'}>{count ? `${at + 1} of ${count}` : 'No match'}</span>
        <button type="button" className="icon-btn" disabled={!count} onClick={() => go(-1)} title="Previous (Shift+Enter)" aria-label="Previous match">▲</button>
        <button type="button" className="icon-btn" disabled={!count} onClick={() => go(1)} title="Next (Enter)" aria-label="Next match">▼</button></>}
    </span>);
}
/** Which match of a list is the current one; starts again when the words change. */
export function useStep(words, count) {
  const [at, setAt] = useState(0); useEffect(() => setAt(0), [words]);
  const i = count ? Math.min(at, count - 1) : 0;
  return [i, (d) => setAt(count ? (i + d + count) % count : 0)];
}

/** ‹ › and a list of all tabs, shown only when the tabs do not fit. `strip` is the ref of the scrolling row, `tabs` = [{ label, on, run }]. */
export function TabTools({ strip, tabs }) {
  const [s, setS] = useState({ more: false, l: false, r: false }); const [ctx, el] = useContextMenu(); const active = tabs.findIndex((t) => t.on);
  const look = useCallback(() => { const b = strip.current; if (!b) return; const more = b.scrollWidth > b.clientWidth + 2; const n = { more, l: b.scrollLeft > 2, r: b.scrollLeft + b.clientWidth < b.scrollWidth - 2 }; setS((o) => (o.more === n.more && o.l === n.l && o.r === n.r ? o : n)); }, [strip]);
  useEffect(() => { const b = strip.current; if (!b) return undefined; const ro = new ResizeObserver(look); ro.observe(b); b.addEventListener('scroll', look, { passive: true });
    const wheel = (e) => { if (!e.deltaX && e.deltaY && b.scrollWidth > b.clientWidth) { e.preventDefault(); b.scrollLeft += e.deltaY; } }; b.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); b.removeEventListener('scroll', look); b.removeEventListener('wheel', wheel); }; }, [strip, look]);
  useEffect(() => { look(); });
  useEffect(() => { strip.current?.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [active, tabs.length, s.more, strip]);
  const by = (d) => strip.current?.scrollBy({ left: d * Math.max(160, strip.current.clientWidth * 0.7), behavior: 'smooth' });
  if (!s.more) return null;
  return <span className="row tab-tools" data-testid="tab-tools">
    <button type="button" className="icon-btn" disabled={!s.l} onClick={() => by(-1)} title="Earlier tabs" aria-label="Earlier tabs"><Icon n="chevl" s={14} /></button>
    <button type="button" className="icon-btn" disabled={!s.r} onClick={() => by(1)} title="More tabs" aria-label="More tabs"><Icon n="chev" s={14} /></button>
    <button type="button" className="icon-btn" title="All open tabs" aria-label="All open tabs" data-testid="tab-list" onClick={(e) => { const r = boxOf(e.currentTarget), z = uiZoom(); ctx({ preventDefault() {}, stopPropagation: () => e.stopPropagation(), clientX: r.left * z, clientY: (r.bottom + 4) * z }, tabs.map((t) => ({ label: t.label, checked: t.on, run: t.run }))); }}><Icon n="chevd" s={14} /></button>{el}</span>;
}
export const useStrip = () => useRef(null);
