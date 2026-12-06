import { useMemo, useState } from 'react';
import { Icon } from '../ui.jsx';
import { GROUPS, TOPICS, WALKTHROUGHS, searchGuide } from '../guide/content.js';

/** Help pages and walkthroughs, searchable, with "Take me there" buttons that jump to the right screen. */
export default function Guide() {
  const [q, setQ] = useState(''); const [sel, setSel] = useState('walk:first-request');
  const found = useMemo(() => searchGuide(q), [q]);
  const groups = useMemo(() => GROUPS.map((n) => [n, found.walks.filter((w) => w.group === n), found.topics.filter((t) => t.group === n)]).filter(([n, w, t]) => w.length || t.length || (n === 'Getting started' && !q)), [found, q]);
  const show = (walk, from = 0) => dispatchEvent(new CustomEvent('postern:coach', { detail: { walk, from } }));
  const kind = sel.split(':')[0], id = sel.split(':')[1];
  const walk = kind === 'walk' ? WALKTHROUGHS.find((w) => w.id === id) : null;
  const topic = kind === 'topic' ? TOPICS.find((t) => t.id === id) : null;
  const none = !found.topics.length && !found.walks.length;
  return (
    <div className="guide" data-testid="guide">
      <aside className="guide-nav" aria-label="Guide contents">
        <div className="guide-search"><Icon n="search" s={14} /><input type="search" placeholder="Search the guide" aria-label="Search the guide" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {none && <p className="muted" style={{ padding: '4px 10px' }}>Nothing matches “{q}”.</p>}
        {groups.map(([n, ws, ts]) => <div key={n} className="guide-grp"><h3>{n}</h3>
          {n === 'Getting started' && !q && <button className="gi walk" onClick={() => dispatchEvent(new Event('postern:tour'))}><Icon n="play" s={11} />Welcome tour</button>}
          {ws.map((w) => <button key={w.id} className={'gi walk' + (sel === 'walk:' + w.id ? ' on' : '')} onClick={() => setSel('walk:' + w.id)}><Icon n="play" s={11} />{w.title}</button>)}
          {ts.map((t) => <button key={t.id} className={'gi' + (sel === 'topic:' + t.id ? ' on' : '')} onClick={() => setSel('topic:' + t.id)}>{t.title}</button>)}</div>)}
      </aside>
      <article className="guide-body" aria-live="polite">
        {walk && <>
          <h1>{walk.title}</h1><p className="muted">About {walk.time}. It opens the real screens and points at each button. Steps marked "click" move on when you press the button yourself.</p>
          <button className="btn primary" onClick={() => show(walk.id)}><Icon n="play" s={13} />Start the guided walkthrough</button>
          <ol className="guide-steps">{walk.steps.map((s, i) => <li key={i}><span><b>{s.title}.</b> {s.text}{s.click && <span className="chip" style={{ marginLeft: 6 }}>you click</span>}</span><button className="btn" onClick={() => show(walk.id, i)}>Show me</button></li>)}</ol>
        </>}
        {topic && <><h1>{topic.title}</h1>{topic.body.map((p, i) => <p key={i}>{p}</p>)}
          <p className="muted" style={{ marginTop: 22 }}>More detail: the full user manual is in Help → User manual.</p></>}
        {!walk && !topic && <p className="muted">Pick something from the list.</p>}
      </article>
    </div>);
}
