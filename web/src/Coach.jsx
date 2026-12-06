import { useCallback, useEffect, useRef, useState } from 'react';
import { TOUR, WALKTHROUGHS } from './guide/content.js';
import { loadUi, setUi } from './prefs.js';

const find = (names) => { for (const n of String(names || '').split('|').filter(Boolean)) { const el = [...document.querySelectorAll(`[data-tour="${n}"]`)].find((e) => e.getClientRects().length && !e.closest('.hidden')); if (el) return el; } return null; };
const same = (a, b) => a && b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;

/** The spotlight guide: dims the screen, rings the real button a step is about, and explains it in a small card next to it.
    Used for the first-run tour and for every walkthrough in the Guide. Steps can open a screen first (go) and name their target (data-tour). */
export default function Coach({ ready, go, openNet }) {
  const [run, setRun] = useState(null); // { name, title, steps, i, first }
  const [rect, setRect] = useState(null); const nextRef = useRef();
  const stop = useCallback((r) => { if (r?.first) setUi({ tourDone: true }); setRun(null); setRect(null); }, []);
  useEffect(() => { if (ready && !loadUi().tourDone) setRun({ name: 'tour', title: 'Welcome tour', steps: TOUR, i: 0, first: true }); }, [ready]);
  useEffect(() => {
    const onTour = () => setRun({ name: 'tour', title: 'Welcome tour', steps: TOUR, i: 0, first: true });
    const onCoach = (e) => { const w = WALKTHROUGHS.find((x) => x.id === e.detail?.walk); if (w) setRun({ name: w.id, title: w.title, steps: w.steps, i: Math.min(Math.max(0, e.detail.from || 0), w.steps.length - 1) }); };
    addEventListener('postern:tour', onTour); addEventListener('postern:coach', onCoach);
    return () => { removeEventListener('postern:tour', onTour); removeEventListener('postern:coach', onCoach); };
  }, []);
  const step = run?.steps[run.i];
  useEffect(() => { // enter a step: open its screen, then keep the ring on its target (it may take a moment to appear)
    if (!step) return undefined;
    if (step.go === 'sharing') openNet(); else if (step.go) go(step.go);
    setRect(null); let el = null;
    const tp = setTimeout(() => window.dispatchEvent(new CustomEvent('postern:open-pop', { detail: step.open || 'close' })), step.go ? 250 : 0); // steps can open a drop-down panel (open: name); others close it
    const tick = () => { const f = step.target ? find(step.target) : null;
      if (f) { if (f !== el) { el = f; f.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); } const b = f.getBoundingClientRect(); const n = { x: b.left, y: b.top, w: b.width, h: b.height }; setRect((p) => (same(p, n) ? p : n)); }
      else { el = null; setRect((p) => (p ? null : p)); } };
    const t0 = setTimeout(tick, 60); const iv = setInterval(tick, 150);
    return () => { clearTimeout(t0); clearTimeout(tp); clearInterval(iv); };
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (step) nextRef.current?.focus(); }, [step]);
  if (!run || !step) return null;
  const last = run.i === run.steps.length - 1;
  const vw = window.innerWidth, vh = window.innerHeight, W = 340;
  let pos = { left: Math.round(vw / 2 - W / 2), top: Math.round(vh / 2 - 100) }, side = 'center';
  if (rect) {
    if (rect.x + rect.w < 140) { side = 'right'; pos = { left: rect.x + rect.w + 18, top: Math.min(Math.max(8, rect.y - 8), vh - 240) }; }
    else if (rect.y + rect.h + 230 < vh) { side = 'below'; pos = { left: Math.min(Math.max(8, rect.x), vw - W - 8), top: rect.y + rect.h + 16 }; }
    else { side = 'above'; pos = { left: Math.min(Math.max(8, rect.x), vw - W - 8), bottom: vh - rect.y + 16 }; }
  }
  const pad = 6;
  return (
    <div className="coach" role="presentation" onKeyDown={(e) => { if (e.key === 'Escape') stop(run); else if (e.key === 'ArrowRight' && !last) setRun({ ...run, i: run.i + 1 }); else if (e.key === 'ArrowLeft' && run.i > 0) setRun({ ...run, i: run.i - 1 }); }}>
      {rect ? <div className="coach-hole" style={{ left: rect.x - pad, top: rect.y - pad, width: rect.w + pad * 2, height: rect.h + pad * 2 }} aria-hidden="true"><i /></div> : <div className="coach-dim" aria-hidden="true" />}
      <div key={run.name + run.i} className={'coach-card ' + side} style={{ width: W, ...pos }} role="dialog" aria-modal="false" aria-label={run.title}>
        <div className="coach-top"><span>{run.title}</span><span>{run.i + 1} / {run.steps.length}</span></div>
        <h2>{step.title}</h2><p>{step.text}</p>
        <div className="coach-dots" aria-hidden="true">{run.steps.map((_, k) => <i key={k} className={k === run.i ? 'on' : k < run.i ? 'done' : ''} />)}</div>
        <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
          <button className="btn sm" onClick={() => stop(run)}>{last ? 'Close' : 'Skip'}</button>
          <div className="row" style={{ gap: 8 }}>
            {run.i > 0 && <button className="btn sm" onClick={() => setRun({ ...run, i: run.i - 1 })}>Back</button>}
            <button ref={nextRef} className="btn sm primary" onClick={() => (last ? stop(run) : setRun({ ...run, i: run.i + 1 }))}>{last ? 'Done' : 'Next'}</button>
          </div>
        </div>
      </div>
    </div>);
}
