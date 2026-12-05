import { useMemo, useState } from 'react';
import { Icon } from '../ui.jsx';
import { TOPICS, WALKTHROUGHS, searchGuide } from '../guide/content.js';

const GOTO = { home: 'Home', api: 'Requests', sftp: 'Transfer', mock: 'Mocks', settings: 'Settings', sharing: 'Mock sharing settings' };

/** Help pages and walkthroughs, searchable, with "Take me there" buttons that jump to the right screen. */
export default function Guide({ go, openNet }) {
  const [q, setQ] = useState(''); const [sel, setSel] = useState('walk:first-request');
  const found = useMemo(() => searchGuide(q), [q]);
  const groups = useMemo(() => { const g = new Map(); for (const t of found.topics) g.set(t.group, [...(g.get(t.group) || []), t]); return [...g]; }, [found]);
  const there = (id) => (id === 'sharing' ? openNet() : go(id));
  const kind = sel.split(':')[0], id = sel.split(':')[1];
  const walk = kind === 'walk' ? WALKTHROUGHS.find((w) => w.id === id) : null;
  const topic = kind === 'topic' ? TOPICS.find((t) => t.id === id) : null;
  const none = !found.topics.length && !found.walks.length;
  return (
    <div className="guide" data-testid="guide">
      <aside className="guide-nav" aria-label="Guide contents">
        <div className="guide-search"><Icon n="search" s={14} /><input type="search" placeholder="Search the guide" aria-label="Search the guide" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <button className="btn guide-tour" onClick={() => dispatchEvent(new Event('postern:tour'))}><Icon n="play" s={13} />Replay the tour</button>
        {none && <p className="muted" style={{ padding: '4px 10px' }}>Nothing matches “{q}”.</p>}
        {found.walks.length > 0 && <><h3>Walkthroughs</h3>{found.walks.map((w) => <button key={w.id} className={'gi' + (sel === 'walk:' + w.id ? ' on' : '')} onClick={() => setSel('walk:' + w.id)}>{w.title}</button>)}</>}
        {groups.map(([g, ts]) => <div key={g}><h3>{g}</h3>{ts.map((t) => <button key={t.id} className={'gi' + (sel === 'topic:' + t.id ? ' on' : '')} onClick={() => setSel('topic:' + t.id)}>{t.title}</button>)}</div>)}
      </aside>
      <article className="guide-body" aria-live="polite">
        {walk && <>
          <h1>{walk.title}</h1><p className="muted">About {walk.time}. Press “Take me there” to open the right screen, then come back with the Guide button.</p>
          <ol className="guide-steps">{walk.steps.map((s, i) => <li key={i}><span>{s.text}</span>{s.go && <button className="btn" onClick={() => there(s.go)}>Take me there<span className="muted" style={{ marginLeft: 6 }}>{GOTO[s.go]}</span></button>}</li>)}</ol>
        </>}
        {topic && <><h1>{topic.title}</h1>{topic.body.map((p, i) => <p key={i}>{p}</p>)}
          <p className="muted" style={{ marginTop: 22 }}>More detail: the full user manual is in Help → User manual.</p></>}
        {!walk && !topic && <p className="muted">Pick something from the list.</p>}
      </article>
    </div>);
}
