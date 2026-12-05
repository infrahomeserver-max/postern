import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui.jsx';
import { TOUR } from './guide/content.js';
import { loadUi, setUi } from './prefs.js';

/** A short welcome tour. Shows once after the first sign-in, can be skipped at any time and replayed from the Guide. */
export default function Tour({ ready, openGuide }) {
  const [open, setOpen] = useState(false); const [i, setI] = useState(0); const ref = useRef();
  useEffect(() => { if (ready && !loadUi().tourDone) { setI(0); setOpen(true); } }, [ready]);
  useEffect(() => { const h = () => { setI(0); setOpen(true); }; addEventListener('postern:tour', h); return () => removeEventListener('postern:tour', h); }, []);
  useEffect(() => { if (open) ref.current?.focus(); }, [open, i]);
  if (!open) return null;
  const done = (guide) => { setUi({ tourDone: true }); setOpen(false); if (guide) openGuide(); };
  const s = TOUR[i], last = i === TOUR.length - 1;
  return (
    <div className="tour-back" role="presentation" onKeyDown={(e) => { if (e.key === 'Escape') done(false); }}>
      <div className="tour" role="dialog" aria-modal="true" aria-label="Welcome tour">
        <div className="tour-ic"><Icon n={s.icon} s={26} /></div>
        <h2>{s.title}</h2><p>{s.text}</p>
        <div className="tour-dots" aria-hidden="true">{TOUR.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</div>
        <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
          <button className="btn" onClick={() => done(false)}>{last ? 'Close' : 'Skip tour'}</button>
          <div className="row" style={{ gap: 8 }}>
            {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Back</button>}
            {last ? <button ref={ref} className="btn primary" onClick={() => done(true)}>Open the Guide</button> : <button ref={ref} className="btn primary" onClick={() => setI(i + 1)}>Next</button>}
          </div>
        </div>
      </div>
    </div>);
}
