import { useEffect, useRef, useState } from 'react';
import { useAppearance } from './theme.js';

const shell = window.posternShell;
export const ownBar = !!shell?.ownBar;   // Linux and Windows: Postern draws the strip at the top of the window, because the system's one ignores the theme
if (ownBar) document.documentElement.dataset.bar = 'own';
const hex = (v) => { const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v); return m ? '#' + m.slice(1).map((c) => c + c).join('') : v; };

/** Tells the window which colours are in use now, so the system's buttons (and the title bar on a Mac) match. */
export function useWindowTheme() {
  const [p] = useAppearance();
  useEffect(() => { if (!shell?.setTheme) return; const c = getComputedStyle(document.documentElement); shell.setTheme({ mode: document.documentElement.dataset.theme, bar: hex(c.getPropertyValue('--panel').trim()), text: hex(c.getPropertyValue('--text').trim()) }); }, [p]);
}

/** The strip with File, Edit, View … The entries come from the app's real menu, so the shortcuts and the menu never differ. */
export default function WinBar() {
  useWindowTheme();
  const [menus, setMenus] = useState([]); const [open, setOpen] = useState(-1); const box = useRef(null); const back = useRef(null);
  useEffect(() => { if (!ownBar) return undefined; const load = () => shell.getMenu().then((m) => setMenus(Array.isArray(m) ? m : [])).catch(() => {}); load(); return shell.onMenuChange(load); }, []);
  const shut = () => { setOpen(-1); back.current?.focus?.({ preventScroll: true }); back.current = null; };
  useEffect(() => {
    if (open < 0) return undefined; const out = (e) => { if (!box.current?.contains(e.target)) setOpen(-1); }; const blur = () => setOpen(-1);
    addEventListener('mousedown', out); addEventListener('blur', blur); return () => { removeEventListener('mousedown', out); removeEventListener('blur', blur); };
  }, [open]);
  useEffect(() => { // Alt alone goes to the menu, as in other programs
    if (!ownBar) return undefined; let alone = false;
    const down = (e) => { alone = e.key === 'Alt' && !e.ctrlKey && !e.shiftKey && !e.repeat; }; const up = (e) => { if (e.key === 'Alt' && alone && menus.length) { e.preventDefault(); back.current = document.activeElement; box.current?.querySelector('.wb-top')?.focus(); } alone = false; }; const no = () => { alone = false; };
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('mousedown', no); addEventListener('blur', no); return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('mousedown', no); removeEventListener('blur', no); };
  }, [menus.length]);
  if (!ownBar) return null;
  const run = (path) => { shut(); setTimeout(() => shell.runMenu(path), 0); };   // the focus goes back first, so Copy and Paste act on the box you were in
  const move = (d) => { const n = (open < 0 ? 0 : open) + d, to = (n + menus.length) % menus.length; setOpen((o) => (o < 0 ? o : to)); setTimeout(() => box.current?.querySelectorAll('.wb-top')[to]?.focus(), 0); };
  const keys = (e, i) => {
    const items = () => [...(box.current?.querySelectorAll('.wb-menu .mi:not(:disabled)') || [])];
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const cur = i; const to = (cur + (e.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length; if (open < 0) box.current.querySelectorAll('.wb-top')[to].focus(); else move(to - open); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (open < 0) { setOpen(i); setTimeout(() => items()[0]?.focus(), 0); return; } const l = items(), at = l.indexOf(document.activeElement); l[(at + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus(); }
  };
  return (
    <header className="winbar" data-testid="winbar">
      {menus.length ? <div className="wb-menus" role="menubar" aria-label="Application menu" ref={box}>
        {menus.map((m, i) => <div key={m.label} className="wb-item">
          <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === i} className={'wb-top' + (open === i ? ' on' : '')} data-testid="wb-top"
            onMouseDown={(e) => { e.preventDefault(); if (open < 0) back.current = document.activeElement; setOpen(open === i ? -1 : i); }} onMouseEnter={() => open >= 0 && setOpen(i)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(i); setTimeout(() => box.current?.querySelector('.wb-menu .mi:not(:disabled)')?.focus(), 0); } else keys(e, i); }}>{m.label}</button>
          {open === i && <div className="tree-menu wb-menu" role="menu" aria-label={m.label} onKeyDown={(e) => keys(e, i)}>
            {m.items.map((it, k) => (it.sep ? <div key={k} className="mpop-sep" /> : <button key={k} type="button" role="menuitem" className="mi" disabled={!it.enabled} onMouseDown={(e) => e.preventDefault()} onClick={() => run(it.path)}><span className="grow">{it.label}</span><span className="wb-key">{it.keys}</span></button>))}</div>}
        </div>)}</div> : <span className="wb-name">Postern</span>}
    </header>);
}
