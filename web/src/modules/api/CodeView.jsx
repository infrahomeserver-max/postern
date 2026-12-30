import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Icon } from '../../ui.jsx';
import { CHUNK, MAX_MATCHES, indentOf, colour, withMarks, findBlocks, findAll } from './codelib.js';

/** Response text with find (Ctrl+F while the pointer or focus is in it) and, for pretty-printed JSON or XML, blocks that fold:
 *  an arrow at the start of a block, a clickable guide line for each level, and "…N lines" on a folded block. */
export default function CodeView({ text, kind, fold, cmd, wrap = true }) {
  const lines = useMemo(() => String(text ?? '').split('\n'), [text]);
  const rest = useMemo(() => lines.map((l) => (fold ? l.slice(indentOf(l)) : l)), [lines, fold]);
  const ind = useMemo(() => lines.map((l) => (fold ? indentOf(l) : 0)), [lines, fold]);

  const blocks = useMemo(() => (fold ? findBlocks(lines, rest, ind) : new Map()), [lines, rest, ind, fold]);
  const [collapsed, setCollapsed] = useState(() => new Set()); const [hot, setHot] = useState(-1); const [limit, setLimit] = useState(CHUNK);
  useEffect(() => { setCollapsed(new Set()); setLimit(CHUNK); }, [text, fold]);

  // find
  const [findOpen, setFindOpen] = useState(false); const [q, setQ] = useState(''); const [cs, setCs] = useState(false); const [cur, setCur] = useState(0);
  const root = useRef(null); const input = useRef(null); const over = useRef(false);
  const matches = useMemo(() => findAll(rest, q, cs), [q, cs, rest]);
  useEffect(() => { setCur(0); }, [q, cs, text]);
  const byLine = useMemo(() => { const m = new Map(); matches.forEach(([l, a], i) => { if (!m.has(l)) m.set(l, []); m.get(l).push([a, a + q.length, i === cur]); }); return m; }, [matches, q, cur]);

  const reveal = useCallback((line) => {
    setCollapsed((c) => { let ch = false; const n = new Set(c); for (const s of c) { const b = blocks.get(s); if (b && line > s && line <= b.hiddenTo) { n.delete(s); ch = true; } } return ch ? n : c; });
    setLimit((l) => Math.max(l, line + 1 + CHUNK / 2));
  }, [blocks]);
  const go = useCallback((i) => { if (!matches.length) return; const n = (i + matches.length) % matches.length; setCur(n); reveal(matches[n][0]); }, [matches, reveal]);
  useEffect(() => { if (!findOpen || !matches.length) return; const t = setTimeout(() => root.current?.querySelector('.cv-cur')?.scrollIntoView({ block: 'center', inline: 'nearest' }), 30); return () => clearTimeout(t); }, [cur, findOpen, matches, collapsed, limit]);
  useEffect(() => { if (matches.length) reveal(matches[Math.min(cur, matches.length - 1)][0]); }, [matches]); // eslint-disable-line
  useEffect(() => {
    const h = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase(); const r = root.current; if (!r || r.offsetParent === null) return;   // not this viewer, or it is hidden
      const ae = document.activeElement; const typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && !r.contains(ae);
      const mine = over.current || r.contains(ae) || (!typing && (!ae || ae === document.body));
      if (!mine) return;
      if (k === 'f') {
        e.preventDefault();
        const sel = String(window.getSelection?.() || '').trim();   // select a word, press Ctrl+F: it is searched for
        if (sel && sel.length <= 200 && !sel.includes('\n')) setQ(sel);
        setFindOpen(true); setTimeout(() => { input.current?.focus(); input.current?.select(); }, 0);
      } else if (k === 'a' && !(ae && ae === input.current)) {   // Ctrl+A selects the response, not the whole window
        const b = r.querySelector('.cv-body'); if (b) { e.preventDefault(); const rg = document.createRange(); rg.selectNodeContents(b); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(rg); }
      }
    };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, []);
  useEffect(() => { if (!cmd?.n) return; if (cmd.type === 'find') { setFindOpen(true); setTimeout(() => input.current?.focus(), 0); } else if (cmd.type === 'expand') setCollapsed(new Set()); else if (cmd.type === 'collapse') { const s = new Set(); let first = true; for (const b of blocks.values()) { if (first) { first = false; continue; } s.add(b.start); } setCollapsed(s); } }, [cmd?.n]); // eslint-disable-line

  const toggle = (s) => setCollapsed((c) => { const n = new Set(c); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  // which lines are shown, and which guide lines each one carries
  const rows = []; { const stack = []; let i = 0;
    while (i < lines.length && rows.length < limit) {
      while (stack.length && stack[stack.length - 1].guideTo < i) stack.pop();
      const b = blocks.get(i); const folded = b && collapsed.has(i);
      rows.push({ i, b, folded, guides: stack.map((x) => x) });
      if (b && !folded) stack.push(b);
      if (folded) { i = b.hiddenTo + 1; } else i++;
    } }
  const more = rows.length ? (() => { const last = rows[rows.length - 1]; const next = last.folded ? last.b.hiddenTo + 1 : last.i + 1; return next < lines.length ? lines.length - next : 0; })() : 0;
  const status = !q ? '' : matches.length ? `${Math.min(cur + 1, matches.length)} of ${matches.length}${matches.length >= MAX_MATCHES ? '+' : ''}` : 'No matches';

  return (
    <div className="cv" ref={root} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }} onMouseEnter={() => { over.current = true; }} onMouseLeave={() => { over.current = false; }} data-testid="code-view">
      {findOpen && <div className="cv-find" role="search" data-testid="find-bar">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in response" aria-label="Find in response" data-testid="find-input"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(cur + (e.shiftKey ? -1 : 1)); } else if (e.key === 'Escape') { e.preventDefault(); setFindOpen(false); } }} />
        <span className="muted cv-count" data-testid="find-count" aria-live="polite">{status}</span>
        <button className={'icon-btn' + (cs ? ' on' : '')} onClick={() => setCs(!cs)} title="Match case" aria-label="Match case" aria-pressed={cs} data-testid="find-case" style={{ fontWeight: 700, fontSize: 12 }}>Aa</button>
        <button className="icon-btn" onClick={() => go(cur - 1)} disabled={!matches.length} title="Previous (Shift+Enter)" aria-label="Previous match" data-testid="find-prev">▲</button>
        <button className="icon-btn" onClick={() => go(cur + 1)} disabled={!matches.length} title="Next (Enter)" aria-label="Next match" data-testid="find-next">▼</button>
        <button className="icon-btn" onClick={() => setFindOpen(false)} title="Close (Esc)" aria-label="Close find" data-testid="find-close"><Icon n="x" s={13} /></button>
      </div>}
      <div className={'cv-body' + (wrap ? '' : ' cv-nowrap')} tabIndex={0} aria-label="Response body" style={{ overflow: 'auto', flex: 1, minHeight: 0 }}>
        {rows.map(({ i, b, folded, guides }) => {
          const segs = withMarks(colour(rest[i], kind), byLine.get(i) || []);
          const pieces = []; let pos = 0;
          if (fold) { for (const g of guides) { if (g.indent < pos) continue; if (g.indent > pos) pieces.push(<span key={'s' + g.start}>{' '.repeat(g.indent - pos)}</span>); pieces.push(<span key={'g' + g.start} className={'cv-g' + (hot === g.start ? ' hot' : '')} data-testid="fold-guide" title="Click to fold this block" onMouseEnter={() => setHot(g.start)} onMouseLeave={() => setHot(-1)} onClick={() => { if (!String(window.getSelection?.() || '')) toggle(g.start); }}>{' '}</span>); pos = g.indent + 1; }
            if (ind[i] > pos) pieces.push(<span key="pad">{' '.repeat(ind[i] - pos)}</span>); }
          return <div key={i} className="cv-line" data-line={i}>
            <span className="cv-gut">{b && <button className="cv-arrow" aria-label={folded ? 'Expand block' : 'Collapse block'} aria-expanded={!folded} data-testid="fold-arrow" onClick={() => toggle(i)}>{folded ? '▸' : '▾'}</button>}</span>
            <span className="cv-txt">{pieces}{segs.map((s, k) => (s.m ? <mark key={k} className={'cv-mark' + (s.m === 2 ? ' cv-cur' : '')}><span className={s.c}>{s.t}</span></mark> : <span key={k} className={s.c}>{s.t}</span>))}
              {folded && <><button className="cv-more" onClick={() => toggle(i)} data-testid="fold-badge" title="Expand">… {b.hiddenTo - i - (b.closer ? 1 : 0)} lines</button>{b.closer && <span className="muted">{b.closer}</span>}</>}</span>
          </div>;
        })}
        {more > 0 && <div className="row" style={{ padding: 8 }}><span className="muted">{more} more lines.</span><button className="btn sm" onClick={() => setLimit((l) => l + CHUNK)} data-testid="show-more-lines">Show more</button></div>}
      </div>
    </div>
  );
}
