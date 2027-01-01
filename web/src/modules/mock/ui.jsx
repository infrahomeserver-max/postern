import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FindBox, useStep } from '../../panels.jsx';
import { prettyXml } from '../api/xml.js';
import { Icon } from '../../ui.jsx';

/** A titled block that folds. The open or closed state is remembered per id. `right` stays visible when it is folded. */
export function Fold({ id, title, hint, right, defaultOpen = true, children, testid }) {
  const key = 'dh.fold.' + id;
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(key); return v === null ? defaultOpen : v === '1'; } catch { return defaultOpen; } });
  const toggle = () => setOpen((o) => { try { localStorage.setItem(key, o ? '0' : '1'); } catch { /* ignore */ } return !o; });
  return (
    <section className="fold" data-testid={testid || 'fold-' + id}>
      <div className="fold-head">
        <button type="button" className="fold-btn" aria-expanded={open} onClick={toggle} title={open ? 'Fold this section' : 'Open this section'}>
          <span className="fold-arrow" aria-hidden="true"><Icon n={open ? 'chevd' : 'chev'} s={14} /></span><b>{title}</b>{hint && <span className="muted fold-hint">{hint}</span>}
        </button>
        {right && <span className="fold-right">{right}</span>}
      </div>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}

export const BIG_TEXT = 200000;
const LH = 18, CUT = 1500;
/** Every line of a large text, in a scroll box that only draws the lines on screen. Very long lines are cut for display (the text itself is untouched). */
function LineView({ text, label, hits, at }) {
  const lines = useMemo(() => text.split('\n'), [text]); const [top, setTop] = useState(0); const h = 900;
  const widest = useMemo(() => Math.min(CUT, lines.reduce((m, l) => (l.length > m ? l.length : m), 0)), [lines]);
  const start = Math.max(0, Math.floor(top / LH) - 10), end = Math.min(lines.length, Math.ceil((top + h) / LH) + 10);
  const box = useRef(); const lineOf = (pos) => { let n = 0, i = -1; while ((i = text.indexOf('\n', i + 1)) >= 0 && i < pos) n++; return n; }; const now = hits?.length ? lineOf(hits[at][0]) : -1;
  useEffect(() => { if (now >= 0 && box.current) box.current.scrollTop = Math.max(0, now * LH - 120); }, [now]);
  return (
    <div ref={box} className="lineview" style={{ height: h }} onScroll={(e) => setTop(e.currentTarget.scrollTop)} tabIndex={0} aria-label={label} data-testid="lineview">
      <div style={{ height: lines.length * LH, width: widest * 7.8 + 56, position: 'relative' }}>
        {lines.slice(start, end).map((l, i) => <div key={start + i} className={'lv-row' + (start + i === now ? ' hit-now' : '')} style={{ top: (start + i) * LH }}><span className="lv-n">{start + i + 1}</span>{l.length > CUT ? l.slice(0, CUT) + ' … (' + (l.length - CUT) + ' more characters)' : l}</div>)}
      </div>
    </div>);
}
/** Pretty-print JSON or XML. Returns the new text, or throws a short message. */
export function formatText(t) {
  const x = t.trim(); if (!x) throw new Error('Nothing to format');
  if (x[0] === '{' || x[0] === '[') { try { return JSON.stringify(JSON.parse(x), null, 2); } catch { throw new Error('Not valid JSON, so it was left as it is'); } }
  if (x[0] === '<') return prettyXml(x);
  throw new Error('Only JSON and XML can be formatted');
}
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
/** A text box that stays fast with megabytes of text: above 200 KB the text is shown as a short preview (the first lines) instead of a text box,
 *  and a large paste or file never goes through the text box at all. */
/** Ctrl+F in a text box: every match is marked, Enter and Shift+Enter (or ▼ ▲) go from one to the next. The marks sit in a layer behind the text, so the text itself is never touched. */
function Marks({ area, text, hits, at }) {
  const box = useRef(); const [st, setSt] = useState(null);
  useLayoutEffect(() => {
    const el = area.current; if (!el) return undefined;
    const look = () => { const c = getComputedStyle(el); setSt({ top: el.offsetTop, left: el.offsetLeft, width: el.clientWidth + parseFloat(c.borderLeftWidth), height: el.clientHeight, font: c.font, letterSpacing: c.letterSpacing, lineHeight: c.lineHeight, tabSize: c.tabSize, padding: c.padding, paddingLeft: parseFloat(c.paddingLeft) + parseFloat(c.borderLeftWidth), paddingTop: parseFloat(c.paddingTop) + parseFloat(c.borderTopWidth) }); };
    const roll = () => { if (box.current) { box.current.scrollTop = el.scrollTop; box.current.scrollLeft = el.scrollLeft; } }; look(); const ro = new ResizeObserver(look); ro.observe(el); el.addEventListener('scroll', roll); requestAnimationFrame(roll); return () => { ro.disconnect(); el.removeEventListener('scroll', roll); };
  }, [area]);
  useEffect(() => { const el = area.current, m = box.current?.querySelector('.ta-now'); if (!el || !m) return; const y = m.offsetTop; if (y < el.scrollTop + 10 || y > el.scrollTop + el.clientHeight - 30) el.scrollTop = Math.max(0, y - el.clientHeight / 2); box.current.scrollTop = el.scrollTop; }, [at, hits, st, area]);
  if (!st) return null; const out = []; let p = 0; hits.slice(0, 2000).forEach(([a, b], i) => { out.push(text.slice(p, a), <mark key={i} className={i === at ? 'ta-now' : undefined}>{text.slice(a, b)}</mark>); p = b; }); out.push(text.slice(p), '\n');
  return <div ref={box} className="ta-marks" aria-hidden="true" style={st}>{out}</div>;
}
export function BigText({ value, onChange, label, placeholder, minHeight = 180, rows, className, style, noFile, wrapClass, onKeyDown, areaRef }) {
  const own = useRef(null); const area = areaRef || own; const [finding, setFinding] = useState(false); const [q, setQ] = useState('');
  const hits = useMemo(() => { const w = q.toLowerCase(); if (!finding || !w) return []; const t = value.toLowerCase(), out = []; for (let i = t.indexOf(w); i >= 0 && out.length < 5000; i = t.indexOf(w, i + w.length)) out.push([i, i + w.length]); return out; }, [q, finding, value]); const [at, step] = useStep(q, hits.length);
  const findKey = (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); const el = area.current; const s0 = el && document.activeElement === el ? value.slice(el.selectionStart, el.selectionEnd) : ''; if (s0 && s0.length < 200 && !s0.includes('\n')) setQ(s0); setFinding(true); } else if (e.key === 'Escape' && finding) { e.stopPropagation(); endFind(); } };
  const endFind = () => { setFinding(false); const el = area.current, h = hits[at]; if (el) { el.focus(); if (h) el.setSelectionRange(h[0], h[1]); } };
  const [force, setForce] = useState(false); const file = useRef(); const [fmtErr, setFmtErr] = useState('');
  const doFormat = () => { try { onChange(formatText(value), 'format'); setFmtErr(''); } catch (e) { setFmtErr(e.message); } };
  const nLines = useMemo(() => (value.length > BIG_TEXT ? value.split('\n').length : 0), [value]);
  const big = value.length > BIG_TEXT && !force;
  const load = (f) => { if (!f) return; const r = new FileReader(); r.onload = () => { setForce(false); onChange(String(r.result || ''), 'file'); }; r.readAsText(f); };
  const onPaste = (e) => { const t = e.clipboardData?.getData('text') || ''; if (t.length > BIG_TEXT) { e.preventDefault(); setForce(false); onChange(t, 'file'); } };
  return (
    <div className={'bigtext' + (wrapClass ? ' ' + wrapClass : '') + (finding ? ' finding' : '')} data-testid="bigtext" onKeyDown={findKey}>
      {finding && <div className="row ta-find" ref={(el) => { if (el && !el.dataset.on) { el.dataset.on = '1'; const i = el.querySelector('input'); i.focus(); i.select(); } }}><FindBox value={q} onChange={setQ} at={at} count={hits.length} go={step} label="Find in the text" testid="text-find" onEsc={endFind} /><button type="button" className="icon-btn" title="Close (Esc)" aria-label="Close find" onClick={endFind}><Icon n="x" s={13} /></button></div>}
      {big ? <>
        <div className="row bigtext-bar" data-testid="big-body">
          <b>Large text · {fmtSize(value.length)} · {nLines.toLocaleString()} line{nLines === 1 ? '' : 's'}</b><span className="muted">Scroll to see all of it. Long lines are cut on screen only.</span><span className="grow" />
          <button type="button" className="btn sm" data-testid="big-format" onClick={doFormat} title="Pretty-print JSON or XML: one item per line, indented"><Icon n="code" s={13} />Format</button>
          <button type="button" className="btn sm" onClick={() => setFinding(true)} title="Find (Ctrl+F)"><Icon n="search" s={13} />Find</button>
          <button type="button" className="btn sm" onClick={() => file.current?.click()}>Replace from file…</button>
          <button type="button" className="btn sm ghost" onClick={() => onChange('', 'clear')}>Clear</button>
          <button type="button" className="btn sm ghost" data-testid="big-edit" onClick={() => setForce(true)} title="Opens the whole text in a text box. This can be slow.">Edit anyway</button>
        </div>
        {fmtErr && <div className="err-text" style={{ fontSize: 12 }}>{fmtErr}</div>}
        <LineView text={value} label={label} hits={hits} at={at} />
      </> : <>
        {finding && hits.length > 0 && <Marks area={area} text={value} hits={hits} at={at} />}
        <textarea ref={area} className={className} style={{ minHeight, width: '100%', resize: 'vertical', ...style }} rows={rows} spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onPaste={onPaste} onKeyDown={onKeyDown} aria-label={label} />
        <div className="row bigtext-foot"><button type="button" className="btn sm" data-testid="fmt" onClick={doFormat} disabled={!value.trim()} title="Pretty-print JSON or XML: one item per line, indented"><Icon n="code" s={13} />Format</button><button type="button" className="btn sm" data-testid="text-find-open" onClick={() => setFinding(true)} title="Find (Ctrl+F)"><Icon n="search" s={13} />Find</button>{!noFile && <button type="button" className="btn sm" onClick={() => file.current?.click()}><Icon n="upload" s={13} />Choose a file…</button>}{fmtErr ? <span className="err-text" style={{ fontSize: 11.5 }}>{fmtErr}</span> : !noFile && <span className="muted" style={{ fontSize: 11.5 }}>Text up to several MB is fine.</span>}</div>
      </>}
      <input ref={file} type="file" hidden accept=".json,.xml,.txt,.csv,.html,.wsdl,.xsd,text/*,application/json,application/xml" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
