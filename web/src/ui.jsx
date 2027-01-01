import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';

const P = {
  dots: 'M5 11.500v1M12 11.500v1M19 11.500v1', sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6', filter: 'M4 5h16l-6 8v6l-4-2v-4z', wrap: 'M4 6h16M4 12h13a3 3 0 010 6h-4M15 16l-2 2 2 2M4 18h5', table: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14', swap: 'M7 4v13M3 13l4 4 4-4M17 20V7M13 11l4-4 4 4',
  api: 'M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4',
  transfer: 'M7 20V5M3 9l4-4 4 4M17 4v15M13 15l4 4 4-4',
  mock: 'M6 20V10a6 6 0 0112 0v10l-2.5-2-2 2L12 18l-1.5 2-2-2zM10 11h.01M14 11h.01',
  pulse: 'M4 12h4l2-6 4 12 2-6h4',
  folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M5 12l7 7 7-7',
  collapse: 'M7 9l5-5 5 5M7 15l5 5 5-5', panel: 'M3 5h18v14H3zM9 5v14', expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', chevl: 'M15 6l-6 6 6 6',
  plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18',
  refresh: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7',
  lines: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  send: 'M4 12l16-8-6 17-3-7z', save: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.5 4 8l-1 3 2 1v2l-2 1 1 3 2-.5L7.5 19l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3-2-1z',
  term: 'M4 5h16v14H4zM8 10l3 2-3 2M13 15h4', db: 'M5 6c0-1.5 3-3 7-3s7 1.5 7 3-3 3-7 3-7-1.5-7-3zM5 6v12c0 1.5 3 3 7 3s7-1.5 7-3V6M5 12c0 1.5 3 3 7 3s7-1.5 7-3',
  mockback: 'M9 12H2M5 9l-3 3 3 3M12 19.500v-8.500a5 5 0 0110 0v8.500l-1.700-1.500-1.650 1.500-1.650-1.500-1.650 1.500-1.700-1.500zM15.500 11.500h.01M18.500 11.500h.01',
  braces: 'M9 4C5.500 4 7.500 10.500 4 12c3.500 1.500 1.500 8 5 8M15 4c3.500 0 1.500 6.500 5 8-3.500 1.500-1.500 8-5 8M12 9.500v.01M12 14.500v.01',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01', sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  moon: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z', copy: 'M9 9h11v11H9zM5 15V5h10', download: 'M12 3v12M7 10l5 5 5-5M5 20h14', upload: 'M12 17V5M7 10l5-5 5 5M5 20h14',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', warn: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', chev: 'M9 6l6 6-6 6', chevd: 'M6 9l6 6 6-6', play: 'M7 4l13 8-13 8z', rec: 'M12 18a6 6 0 100-12 6 6 0 000 12z', stop: 'M6 6h12v12H6z', search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3', link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  logout: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9', hist: 'M3 12a9 9 0 109-9 9 9 0 00-7 3.5M3 4v4h4M12 8v4l3 2', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16', check: 'M5 12l5 5 9-10',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z', eyeoff: 'M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.4 0 10 7 10 7a17 17 0 01-3.2 4M6.5 6.6A17 17 0 002 12s3.6 7 10 7a10 10 0 004.2-.9M9.9 9.9a3 3 0 004.2 4.2',
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.2M12 17h.01',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10', globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
};
const BIG = new Set(['0,3', '1,2', '2,1', '3,0', '1,0', '2,0', '3,1', '3,2']);
export const Logo = ({ s = 18 }) => (
  <svg width={s} height={s} viewBox="0 0 64 64" style={{ flex: 'none' }}>
    {[0, 1, 2, 3].flatMap(i => [0, 1, 2, 3].map(j => { const b = BIG.has(i + ',' + j); return <circle key={i + ',' + j} cx={11 + 14 * i} cy={11 + 14 * j} r={b ? 5.6 : 2.6} fill={b ? 'var(--brand)' : 'var(--muted)'} opacity={b ? 1 : 0.7} />; }))}
  </svg>
);
export const Icon = ({ n, s = 16, c }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c || 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={P[n]} /></svg>
);

/* toasts */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [list, setList] = useState([]);
  const push = useCallback((msg, kind = 'info', { action, ms } = {}) => {   // action: { label, run }, for example Undo
    const id = Math.random();
    setList(l => [...l.slice(-3), { id, msg, kind, action }]);
    setTimeout(() => setList(l => l.filter(t => t.id !== id)), ms || (action ? 10000 : kind === 'error' ? 6000 : 3000));
  }, []);
  return <ToastCtx.Provider value={push}>{children}<div className="toasts">{list.map(t => <div key={t.id} className={'toast ' + t.kind} role="status">{t.msg}{t.action && <button type="button" className="btn sm" data-testid="toast-action" onClick={() => { setList((l) => l.filter((x) => x.id !== t.id)); t.action.run(); }}>{t.action.label}</button>}</div>)}</div></ToastCtx.Provider>;
}

export function Modal({ title, onClose, children, footer, wide, expandable }) {
  const [full, setFull] = useState(false);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '') + (wide === 'x' ? ' xwide' : '') + (full ? ' full' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-h"><span className="grow">{title}</span>{expandable && <button className="icon-btn" onClick={() => setFull(!full)} aria-label={full ? 'Shrink window' : 'Expand window'} title={full ? 'Shrink window' : 'Expand window'}><Icon n={full ? 'shrink' : 'expand'} /></button>}<button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>
  );
}

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="tabs" role="tablist">
    {tabs.map(t => <button key={t.id} role="tab" aria-selected={value === t.id} className={'tab' + (value === t.id ? ' active' : '')} onClick={() => onChange(t.id)}>
      {t.label}{t.badge ? <span className="badge">{t.badge}</span> : null}{t.dot ? <span className="dot" /> : null}</button>)}
  </div>
);

/* HTTP method picker: custom menu so every verb keeps its colour on every OS */
export function MethodSelect({ value, onChange, methods }) {
  const [open, setOpen] = useState(false); const ref = useRef(null);
  useOneMenu(open, () => setOpen(false));
  return (
    <div className="mpick" ref={ref}>
      <button type="button" className={'btn m-' + value} aria-haspopup="listbox" aria-expanded={open} aria-label="Method" onClick={() => setOpen(o => !o)}>{value}<Icon n="chevd" s={12} c="var(--muted)" /></button>
      {open && <div className="mpick-menu" role="listbox">{methods.map(m => <button key={m} role="option" aria-selected={m === value} className={'m-' + m + (m === value ? ' on' : '')} onClick={() => { onChange(m); setOpen(false); }}>{m}</button>)}</div>}
    </div>);
}

/* key/value editor (params, headers, form fields).
   The last, empty row is only a placeholder: it has no checkbox/delete until you type in it, so
   unticking or clearing rows never leaves a stray ticked row behind. Every real row can be removed. */
export function KVEditor({ rows, onChange, keyPh = 'Key', valPh = 'Value', secretValues }) {
  const edit = (i, patch) => onChange(i >= rows.length ? [...rows, { key: '', value: '', enabled: true, ...patch }] : rows.map((r, j) => j === i ? { ...r, ...patch } : r));
  const list = [...rows, null]; // null = the placeholder row; same React key as the row it becomes, so typing keeps focus
  return (
    <table className="kv"><thead><tr><th></th><th>{keyPh}</th><th>{valPh}</th>{secretValues && <th style={{ width: 30 }}></th>}<th></th></tr></thead>
      <tbody>{list.map((r, i) => r ? (
        <tr key={i} className={r.enabled === false ? 'off' : ''}>
          <td className="chk"><input type="checkbox" checked={r.enabled !== false} onChange={(e) => edit(i, { enabled: e.target.checked })} aria-label="enabled" /></td>
          <td><input value={r.key} placeholder={keyPh} spellCheck={false} onChange={(e) => edit(i, { key: e.target.value })} /></td>
          <td><input value={r.value} type={secretValues && r.secret ? 'password' : 'text'} placeholder={valPh} spellCheck={false} onChange={(e) => edit(i, { value: e.target.value })} /></td>
          {secretValues && <td className="del">{(r.key || r.value) && <button className="icon-btn" title={r.secret ? 'Secret (masked): click to reveal' : 'Mask this value'} aria-label="toggle secret" onClick={() => edit(i, { secret: !r.secret })}><Icon n="lock" s={13} c={r.secret ? 'var(--accent2)' : undefined} /></button>}</td>}
          <td className="del"><button className="icon-btn" title="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="remove"><Icon n="x" s={13} /></button></td>
        </tr>) : (
        <tr key={i} className="ph">
          <td className="chk"><input type="checkbox" disabled checked={false} aria-hidden="true" tabIndex={-1} /></td>
          <td><input value="" placeholder={keyPh} spellCheck={false} aria-label={keyPh + ' (new row)'} onChange={(e) => edit(i, { key: e.target.value })} /></td>
          <td><input value="" type="text" placeholder={valPh} spellCheck={false} aria-label={valPh + ' (new row)'} onChange={(e) => edit(i, { value: e.target.value })} /></td>
          {secretValues && <td className="del" />}<td className="del" />
        </tr>))}
      </tbody></table>
  );
}

/* tiny, fast JSON highlighter (no dependency) */
export function highlightJson(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return esc(text).replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (m, str, colon, lit) => str ? (colon ? `<span class="tok-k">${str}</span>${colon}` : `<span class="tok-s">${str}</span>`) : lit ? `<span class="tok-b">${m}</span>` : `<span class="tok-n">${m}</span>`);
}

/** The interface zoom (Settings → Interface) scales the page, but the mouse position is in screen pixels: divide by this to place something at the pointer. */
export const boxOf = (el) => { const r = el.getBoundingClientRect(), z = uiZoom(); return { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z }; };
export const uiZoom = () => Number(document.documentElement.style.zoom) || 1;

/** A number box that lets you type freely: a value outside min..max is not used until it fits, and the limits are shown. */
export function NumBox({ value, min = 0, max = Infinity, empty, onChange, className, style, ...rest }) {
  const [txt, setTxt] = useState(null); const [note, setNote] = useState(false); const t = useRef(0);
  useEffect(() => () => clearTimeout(t.current), []);
  const n = (x) => Number.isFinite(x) ? x.toLocaleString('en-US') : ''; const range = max === Infinity ? `${n(min)} or more` : `${n(min)} to ${n(max)}`;
  const ok = (v) => Number.isFinite(v) && v >= min && v <= max;
  const type = (e) => { const s = e.target.value; setTxt(s); clearTimeout(t.current); const v = Math.trunc(Number(s)); if (s !== '' && ok(v)) { setNote(false); if (v !== value) onChange(v); } else setNote(s !== '' && !ok(v) && v > max); };
  const leave = () => { if (txt === null) return; const v = Math.trunc(Number(txt)); setTxt(null); if (txt === '') { if (empty !== undefined) onChange(empty); setNote(false); return; }
    if (!ok(v)) { onChange(Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value); setNote(true); clearTimeout(t.current); t.current = setTimeout(() => setNote(false), 6000); } };
  return (<span className={'numbox' + (className ? ' ' + className : '')}>
    <input type="number" inputMode="numeric" min={min} max={max === Infinity ? undefined : max} title={`Allowed: ${range}`} {...rest} style={style} value={txt ?? value ?? ''} onChange={type} onBlur={leave} onKeyDown={(e) => { if (e.key === 'Enter') leave(); rest.onKeyDown?.(e); }} />
    {note && <span className="numbox-note" role="status">Allowed: {range}</span>}</span>);
}

/** Arrow keys in an open menu: up and down, Home and End, right into a submenu and left out of it. */
function menuKeys(e) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return; const on = document.activeElement; if (on?.matches?.('input:not([type=checkbox]), textarea, select')) return;
  const main = [...document.querySelectorAll('.ctx:not(.ctx-sub), .tree-menu, .mpop-list:not(.panel)')].pop(); if (!main) return; const sub = on?.closest?.('.ctx-sub');
  const items = (box) => [...box.querySelectorAll('button, a[href], input[type=checkbox]')].filter((x) => !x.disabled && x.offsetParent && (x.closest('.ctx-sub') || main) === (sub === box ? sub : main));
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const has = on?.closest?.('.has-sub'); const to = e.key === 'ArrowRight' && !sub ? has?.querySelector('.ctx-sub button:not(:disabled)') : e.key === 'ArrowLeft' && sub ? has?.querySelector(':scope > button') : null; if (to) { e.preventDefault(); to.focus(); } return; }
  const list = items(sub || main); if (!list.length) return; const i = list.indexOf(on); e.preventDefault(); list[e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : i < 0 ? (e.key === 'ArrowUp' ? list.length - 1 : 0) : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
}
/** Only one menu is open at a time: opening one tells the others to close. Also closes on a press or right-click elsewhere, on scrolling and on Escape. */
export function useOneMenu(open, close, inside = '.tree-menu, .ctx, .mpop, .mpick, [aria-haspopup="menu"][aria-expanded="true"]') {
  const me = useRef(Symbol('menu')); const shut = useRef(close); shut.current = close;
  useEffect(() => {
    if (!open) return undefined; const mine = me.current; dispatchEvent(new CustomEvent('postern:menu', { detail: mine }));
    const other = (e) => { if (e.detail !== mine) shut.current(); }; const press = (e) => { if (!e.target.closest?.(inside)) shut.current(); }; const key = (e) => { if (e.key === 'Escape') shut.current(); else menuKeys(e); };
    addEventListener('postern:menu', other); addEventListener('mousedown', press, true); addEventListener('keydown', key); addEventListener('blur', close);
    return () => { removeEventListener('postern:menu', other); removeEventListener('mousedown', press, true); removeEventListener('keydown', key); removeEventListener('blur', close); };
  }, [open]); // eslint-disable-line
}
/** Right-click and "…" menus: items are { label, icon, run, danger, disabled, checked, sub } or '-'. */
export function useContextMenu() {
  const [menu, setMenu] = useState(null); const close = useCallback(() => setMenu(null), []);
  useOneMenu(menu, close);
  useEffect(() => { if (!menu) return undefined; const h = (e) => { if (!e.target.closest?.('.ctx')) setMenu(null); }; addEventListener('scroll', h, true); return () => removeEventListener('scroll', h, true); }, [menu]);
  const fit = (el) => { if (!el || !menu) return; const z = uiZoom(); el.style.left = Math.max(4, Math.min(menu.x, innerWidth / z - el.offsetWidth - 6)) + 'px'; el.style.top = Math.max(4, Math.min(menu.y, innerHeight / z - el.offsetHeight - 6)) + 'px'; };
  const icons = (list) => list.some((x) => x?.icon || x?.checked !== undefined);
  const face = (it, has) => <>{has && <span className="ctx-i">{it.checked ? <Icon n="check" s={13} /> : it.icon ? <Icon n={it.icon} s={13} /> : null}</span>}<span className="grow ellipsis">{it.label}</span></>;
  const entry = (it, i, has) => it === '-' ? <hr key={i} /> : it.heading ? <div key={i} className="ctx-h">{it.heading}</div> : it.sub ? (
    <div key={i} className="has-sub"><button type="button" role="menuitem" aria-haspopup="menu" disabled={it.disabled}>{face(it, has)}<span className="ctx-more"><Icon n="chev" s={12} /></span></button>
      <div role="menu" className={'ctx ctx-sub' + (menu.x > innerWidth / uiZoom() - 460 ? ' flip' : '') + (menu.y > innerHeight / uiZoom() * 0.55 ? ' up' : '')}>{it.sub.map((s, j) => entry(s, j, icons(it.sub)))}</div></div>
  ) : <button key={i} type="button" role="menuitem" title={it.title} className={it.danger ? 'danger' : undefined} disabled={it.disabled} onClick={() => { setMenu(null); it.run(); }}>{face(it, has)}</button>;
  const el = menu && <div className="ctx" role="menu" ref={fit} style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>{menu.items.map((it, i) => entry(it, i, icons(menu.items)))}</div>;
  return [(e, items) => { e.preventDefault(); e.stopPropagation?.(); const z = uiZoom(); setMenu({ x: e.clientX / z, y: e.clientY / z, items }); }, el];
}
/** Opens a menu made with useContextMenu under a button instead of at the pointer. */
export const under = (e) => { const b = e.currentTarget.getBoundingClientRect(); return { preventDefault() { e.preventDefault(); }, stopPropagation() { e.stopPropagation(); }, clientX: b.left, clientY: b.bottom + 2 }; };

export function useDebounced(value, ms = 200) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/* Side panel that can be dragged to any width (240-700 px), hidden with Ctrl+B and remembered between sessions. */
// Each section keeps its own width (what they list differs); shown or hidden is one state for all three. The width of 0.2.52 and earlier is the start value.
export function useSidePanel(key, def = 340, active = true) {
  const kw = 'dh.sideW.' + key, kc = 'dh.sideC.shared';
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  const read = () => { let n = 0, v = null; try { n = Number(localStorage.getItem(kw) || localStorage.getItem('dh.sideW.shared')); v = localStorage.getItem(kc); } catch { /* */ } return { w: n >= 240 && n <= 700 ? n : def, c: v === null ? innerWidth < 780 : v === '1' }; };
  const [st, setSt] = useState(read);
  useEffect(() => { const h = () => setSt(read()); addEventListener('postern:side', h); return () => removeEventListener('postern:side', h); }, []); // eslint-disable-line
  const publish = () => dispatchEvent(new Event('postern:side'));
  const toggle = useCallback(() => { let v = null; try { v = localStorage.getItem(kc); } catch { /* */ } const cur = v === null ? innerWidth < 780 : v === '1'; save(kc, cur ? '0' : '1'); publish(); }, [kc]);
  useEffect(() => {
    if (!active) return;
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggle(); } };
    const m = (e) => { if (e.detail === 'toggleSide') toggle(); };
    addEventListener('keydown', h); addEventListener('postern:cmd', m); return () => { removeEventListener('keydown', h); removeEventListener('postern:cmd', m); };
  }, [active, toggle]);
  const clamp = (n) => Math.round(Math.min(Math.max(240, n), Math.min(700, innerWidth * 0.7)));
  const startDrag = (e) => {
    e.preventDefault(); const x0 = e.clientX, w0 = st.w; let last = st.w; document.body.classList.add('resizing-x');
    const mv = (ev) => { last = clamp(w0 + (ev.clientX - x0) / uiZoom()); setSt((x) => ({ ...x, w: last })); };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); document.body.classList.remove('resizing-x'); save(kw, String(last)); publish(); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const n = clamp(st.w + (e.key === 'ArrowRight' ? 16 : -16)); save(kw, String(n)); publish(); }
    else if (e.key === 'Enter') toggle();
  };
  return { w: st.w, collapsed: st.c, toggle, startDrag, onKey };
}
export const SideResizer = ({ p }) => <div className="side-resizer" onMouseDown={p.startDrag} onDoubleClick={p.toggle} onKeyDown={p.onKey} tabIndex={0} role="separator" aria-orientation="vertical" aria-valuenow={Math.round(p.w || 0)} aria-label="Resize side panel" title="Drag to resize · double-click to hide" />;
export const SideRestore = ({ p }) => <div className="side-collapsed"><button className="icon-btn" onClick={p.toggle} title="Show side panel (Ctrl+B)" aria-label="Show side panel"><Icon n="panel" /></button></div>;

// A password field with a show / hide (eye) button. Takes the same props as <input>; the value is only revealed while the eye is on.
export function PasswordInput({ style, className, ...rest }) {
  const [show, setShow] = useState(false);
  return (
    <span className={'pw' + (className ? ' ' + className : '')} style={style}>
      <input {...rest} type={show ? 'text' : 'password'} spellCheck={false} autoCapitalize="off" />
      <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} title={show ? 'Hide' : 'Show'} tabIndex={-1}><Icon n={show ? 'eyeoff' : 'eye'} s={16} /></button>
    </span>);
}
export const Spinner = () => <span className="spin" role="status" aria-label="Loading" />;
export const ModuleLoading = () => <div className="empty"><div className="col" style={{ gap: 10, alignItems: 'center' }}><Spinner /><span>Loading module…</span></div></div>;
