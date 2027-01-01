import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { Icon } from '../../ui.jsx';
import { copyWithToast } from '../../clip.js';
import { setPendingReq } from '../api/pending.js';

/** One flat list from the server's answer: other accounts on this computer first, then other computers. */
export function othersOf(d) {
  if (!d) return []; const here = `http://${d.machine}.local:${d.port}`;
  return [...(d.others || []).map((m) => ({ ...m, url: `${here}/${m.path}`, on: 'this computer' })),
    ...(d.peers || []).flatMap((p) => (p.data?.mocks || []).map((m) => ({ ...m, url: `${p.url}/${m.path}`, on: p.data.name || p.url })))];
}
/** Mocks other people share right now, at the end of the Mocks panel. The actions appear on the right of a row when it is pointed at. */
export default function SharedByOthers({ active, q, toast, onAll }) {
  const [d, setD] = useState(null); const [open, setOpen] = useState(() => { try { return localStorage.getItem('dh.mockOthers') !== '0'; } catch { return true; } });
  useEffect(() => { if (!active) return undefined; let on = true; const load = () => api('/public/shared').then((x) => on && setD(x)).catch(() => {}); load(); const t = setInterval(load, 15000); return () => { on = false; clearInterval(t); }; }, [active]);
  const list = useMemo(() => othersOf(d).filter((m) => !q || `${m.name} ${m.system || ''} ${m.owner} ${m.path} ${m.on}`.toLowerCase().includes(q)), [d, q]);
  const flip = () => setOpen((o) => { try { localStorage.setItem('dh.mockOthers', o ? '0' : '1'); } catch { /* private mode */ } return !o; });
  const inRequests = (m) => { setPendingReq({ name: m.name, method: 'GET', url: 'mock://' + m.path, headers: m.requireKey ? [{ key: 'X-Mock-Key', value: '', enabled: true }] : [] }); dispatchEvent(new CustomEvent('postern:goto', { detail: 'api' })); };
  return (
    <div className="mt-others" data-testid="shared-others">
      <div className="tree-item mt-folder" onClick={flip}><button type="button" className="tree-arrow" aria-label={open ? 'Fold shared by others' : 'Open shared by others'} aria-expanded={open}><Icon n={open ? 'chevd' : 'chev'} s={12} /></button><Icon n="globe" s={14} c="var(--accent2)" /><b className="grow ellipsis">Shared by others</b><span className="muted num">{list.length}</span></div>
      {open && <div className="mt-children">
        {list.map((m) => <div key={m.on + '|' + m.url} className="tree-item mt-other" tabIndex={0} data-testid="shared-row" title={`${m.name}\n${m.url}\nShared by ${m.owner} on ${m.on}${m.requireKey ? '\nNeeds a key: ask ' + m.owner : ''}`}>
          <Icon n={m.requireKey ? 'lock' : 'braces'} s={13} c="var(--muted)" /><span className="ellipsis" style={{ minWidth: 0 }}>{m.name}</span><span className="muted ellipsis grow" style={{ fontSize: 10.5, minWidth: 0 }}>{m.owner}</span>
          <span className="row-tools">
            <button type="button" className="icon-btn" data-testid="shared-copy" title="Copy the address" aria-label={'Copy the address of ' + m.name} onClick={() => copyWithToast(m.url, toast, 'Address copied')}><Icon n="copy" s={13} /></button>
            <button type="button" className="icon-btn" data-testid="shared-mock" title="Copy the mock:// address, for a Postern request" aria-label={'Copy the mock:// address of ' + m.name} onClick={() => copyWithToast('mock://' + m.path, toast, 'mock:// address copied')}><Icon n="link" s={13} /></button>
            <button type="button" className="icon-btn" data-testid="shared-open" title="Open in Requests" aria-label={'Open ' + m.name + ' in Requests'} onClick={() => inRequests(m)}><Icon n="send" s={13} /></button>
          </span></div>)}
        {!list.length && <div className="muted" style={{ fontSize: 11.5, padding: '3px 10px' }}>{q ? 'No match.' : d ? 'Nobody shares a mock with you right now.' : 'Looking…'}</div>}
        <button type="button" className="tree-add" onClick={onAll}>See all, with addresses</button>
      </div>}
    </div>);
}
