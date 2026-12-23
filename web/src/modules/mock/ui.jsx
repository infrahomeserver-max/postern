import { useMemo, useRef, useState } from 'react';

/** A titled block that folds. The open or closed state is remembered per id. `right` stays visible when it is folded. */
export function Fold({ id, title, hint, right, defaultOpen = true, children, testid }) {
  const key = 'dh.fold.' + id;
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(key); return v === null ? defaultOpen : v === '1'; } catch { return defaultOpen; } });
  const toggle = () => setOpen((o) => { try { localStorage.setItem(key, o ? '0' : '1'); } catch { /* ignore */ } return !o; });
  return (
    <section className="fold" data-testid={testid || 'fold-' + id}>
      <div className="fold-head">
        <button type="button" className="fold-btn" aria-expanded={open} onClick={toggle} title={open ? 'Fold this section' : 'Open this section'}>
          <span className="fold-arrow" aria-hidden="true">{open ? '▾' : '▸'}</span><b>{title}</b>{hint && <span className="muted fold-hint">{hint}</span>}
        </button>
        {right && <span className="fold-right">{right}</span>}
      </div>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}

export const BIG_TEXT = 200000;
const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
/** A text box that stays fast with megabytes of text: above 200 KB the text is shown as a short preview (the first lines) instead of a text box,
 *  and a large paste or file never goes through the text box at all. */
export function BigText({ value, onChange, label, placeholder, minHeight = 180, rows, className, style, noFile, wrapClass, onKeyDown }) {
  const [force, setForce] = useState(false); const file = useRef();
  const big = value.length > BIG_TEXT && !force;
  const preview = useMemo(() => (big ? value.slice(0, 30000).split('\n').slice(0, 200).map((l) => (l.length > 300 ? l.slice(0, 300) + '…' : l)).join('\n') : ''), [big, value]);
  const load = (f) => { if (!f) return; const r = new FileReader(); r.onload = () => { setForce(false); onChange(String(r.result || '')); }; r.readAsText(f); };
  const onPaste = (e) => { const t = e.clipboardData?.getData('text') || ''; if (t.length > BIG_TEXT) { e.preventDefault(); setForce(false); onChange(t); } };
  return (
    <div className={'bigtext' + (wrapClass ? ' ' + wrapClass : '')} data-testid="bigtext">
      {big ? <>
        <div className="row bigtext-bar" data-testid="big-body">
          <b>Large text · {fmtSize(value.length)}</b><span className="muted">Showing the first lines only, so scrolling stays smooth.</span><span className="grow" />
          <button type="button" className="btn sm" onClick={() => file.current?.click()}>Replace from file…</button>
          <button type="button" className="btn sm ghost" onClick={() => onChange('')}>Clear</button>
          <button type="button" className="btn sm ghost" data-testid="big-edit" onClick={() => setForce(true)} title="Opens the whole text in a text box. This can be slow.">Edit anyway</button>
        </div>
        <pre className="code bigtext-pre" aria-label={label}>{preview}</pre>
      </> : <>
        <textarea className={className} style={{ minHeight, width: '100%', resize: 'vertical', ...style }} rows={rows} spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} onPaste={onPaste} onKeyDown={onKeyDown} aria-label={label} />
        {!noFile && <div className="row bigtext-foot"><button type="button" className="btn sm ghost" onClick={() => file.current?.click()}>Choose a file…</button><span className="muted" style={{ fontSize: 11.5 }}>Text up to several MB is fine. Large text is shown as a preview.</span></div>}
      </>}
      <input ref={file} type="file" hidden accept=".json,.xml,.txt,.csv,.html,.wsdl,.xsd,text/*,application/json,application/xml" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
