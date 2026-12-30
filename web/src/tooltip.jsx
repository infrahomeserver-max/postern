import { useEffect, useRef, useState } from 'react';
import { boxOf, uiZoom } from './ui.jsx';

/** One dark tooltip bubble for everything that has a title="…", instead of the browser's plain one.
    The title is lifted off the element while the bubble is up (so the browser does not also show its own) and put back afterwards. */
export default function Tooltips() {
  const [t, setT] = useState(null); const held = useRef(null); const quiet = useRef(null); const timer = useRef(0); const bubble = useRef();
  useEffect(() => {
    const restore = () => { clearTimeout(timer.current); const h = held.current; if (h) { if (h.el.isConnected && !h.el.hasAttribute('title')) h.el.setAttribute('title', h.text); h.el.removeAttribute('data-title'); held.current = null; } setT(null); };
    const over = (e) => {
      const el = e.target instanceof Element ? e.target.closest('[title]') : null; if (!el || el === held.current?.el || el === quiet.current) return;
      const text = el.getAttribute('title'); if (!text) return;
      restore(); el.setAttribute('data-title', text); el.removeAttribute('title'); if (!el.getAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', text);
      held.current = { el, text };
      timer.current = setTimeout(() => { const r = boxOf(el); setT({ text, x: r.left + r.width / 2, y: r.bottom + 8, top: r.top }); }, 350);
    };
    const out = (e) => { if (quiet.current && !(e.relatedTarget instanceof Node && quiet.current.contains(e.relatedTarget))) quiet.current = null; const h = held.current; if (h && !(e.relatedTarget instanceof Node && h.el.contains(e.relatedTarget))) restore(); };
    const down = () => { quiet.current = held.current?.el || null; restore(); }; // after a click, no bubble until the pointer leaves that button
    const key = (e) => { if (e.key === 'Escape') restore(); };
    addEventListener('mouseover', over, true); addEventListener('mouseout', out, true); addEventListener('mousedown', down, true); addEventListener('keydown', key, true); addEventListener('scroll', restore, true); addEventListener('blur', restore);
    return () => { restore(); removeEventListener('mouseover', over, true); removeEventListener('mouseout', out, true); removeEventListener('mousedown', down, true); removeEventListener('keydown', key, true); removeEventListener('scroll', restore, true); removeEventListener('blur', restore); };
  }, []);
  const [pos, setPos] = useState(null);
  useEffect(() => { // centre under the element, flip above near the bottom edge, keep inside the window
    if (!t || !bubble.current) { setPos(null); return; }
    const w = bubble.current.offsetWidth, h = bubble.current.offsetHeight;
    setPos({ left: Math.min(Math.max(6, t.x - w / 2), window.innerWidth / uiZoom() - w - 6), top: t.y + h + 6 > window.innerHeight / uiZoom() ? t.top - h - 8 : t.y });
  }, [t]);
  if (!t) return null;
  return <div ref={bubble} role="tooltip" className={'tip' + (pos ? ' on' : '')} style={{ left: pos?.left ?? 0, top: pos?.top ?? 0 }}>{t.text}</div>;
}
