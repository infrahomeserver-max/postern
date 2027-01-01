import { useRef, useState } from 'react';
import { Icon, useContextMenu } from '../../ui.jsx';
import { TabTools } from '../../panels.jsx';
import { closeTab, dropTab } from './tabs.js';

/** The routes that are open, above the editor. A click switches, the middle button or × closes, dragging reorders. */
export default function MockTabs({ tabs, setTabs, mocks, sel, rsel, saveState, onOpen, onNone }) {
  const [ctx, menuEl] = useContextMenu(); const box = useRef(null); const drag = useRef(null); const [at, setAt] = useState(null);
  if (!tabs.length) return null;
  const several = new Set(tabs.map((t) => t.m)).size > 1;
  const close = (list) => { // list = the tabs to close
    let rest = tabs, next = null, was = false;
    for (const t of list) { const r = closeTab(rest, t, t.m === sel && t.r === rsel ? t : null); if (t.m === sel && t.r === rsel) { was = true; next = r.next; } rest = r.tabs; }
    if (was && next && !rest.some((t) => t.m === next.m && t.r === next.r)) next = rest[rest.length - 1] || null;
    setTabs(rest); if (was) { if (next) onOpen(next.m, next.r); else onNone(); }
  };
  return (
    <div className="tabbar"><div className="tabs tabstrip mock-tabs" role="tablist" aria-label="Open routes" data-testid="mock-tabs" ref={box}>
      {tabs.map((t) => {
        const m = mocks.find((x) => x.id === t.m), r = m?.routes?.find((x) => x.id === t.r); if (!r) return null;
        const on = t.m === sel && t.r === rsel; const soap = r.soapOperation || r.soapAction; const k = t.m + '|' + t.r; const name = r.name || (soap ? r.soapOperation || r.soapAction : r.path);
        return (
          <div key={k} role="tab" tabIndex={0} aria-selected={on} data-testid="mock-tab" className={'tab' + (on ? ' active' : '') + (at?.k === k ? (at.after ? ' dropafter' : ' dropbefore') : '')} draggable
            title={`${m.name}\n${soap ? 'SOAP ' + soap : r.method + ' ' + r.path}\nMiddle-click to close, drag to reorder`}
            onClick={() => onOpen(t.m, t.r)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(t.m, t.r); } if (e.key === 'Delete') close([t]); }}
            onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }} onAuxClick={(e) => { if (e.button === 1) close([t]); }}
            onContextMenu={(e) => ctx(e, [{ label: 'Close', run: () => close([t]) }, { label: 'Close other tabs', disabled: tabs.length < 2, run: () => { close(tabs.filter((x) => x !== t)); onOpen(t.m, t.r); } }, { label: 'Close all tabs', run: () => close([...tabs]) }])}
            onDragStart={(e) => { drag.current = t; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name); }} onDragEnd={() => { drag.current = null; setAt(null); }}
            onDragOver={(e) => { if (!drag.current) return; e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); setAt({ k, after: e.clientX > b.left + b.width / 2 }); }}
            onDrop={(e) => { if (!drag.current) return; e.preventDefault(); setTabs(dropTab(tabs, drag.current, t, !!at?.after)); drag.current = null; setAt(null); }}>
            <span className={'m-' + (soap ? 'SOAP' : r.method)} style={{ fontSize: 10, fontWeight: 700 }}>{soap ? 'SOAP' : r.method}</span>
            <span className="ellipsis" style={{ maxWidth: 150 }}>{name}</span>
            {several && <span className="muted ellipsis" style={{ fontSize: 11, maxWidth: 90 }}>{m.name}</span>}
            {on && saveState !== 'saved' && <span className={'tab-dot' + (saveState === 'saving' ? '' : ' err')} title={saveState === 'saving' ? 'Saving…' : 'Not saved'} />}
            <button type="button" className="tab-x" tabIndex={-1} aria-label={'Close ' + name} data-testid="mock-tab-close" onClick={(e) => { e.stopPropagation(); close([t]); }}><Icon n="x" s={11} /></button>
          </div>);
      })}
      {menuEl}
    </div><TabTools strip={box} tabs={tabs.map((t) => { const m = mocks.find((x) => x.id === t.m), r = m?.routes?.find((x) => x.id === t.r); return r && { label: `${r.soapOperation || r.soapAction ? 'SOAP' : r.method}  ${r.name || r.soapOperation || r.path}${several ? '  · ' + m.name : ''}`, on: t.m === sel && t.r === rsel, run: () => onOpen(t.m, t.r) }; }).filter(Boolean)} /></div>);
}
