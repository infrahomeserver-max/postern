import { useState, useEffect, useCallback } from 'react';
import { api, docsChanged } from '../../api.js';
import { Icon, Modal, Spinner } from '../../ui.jsx';

/** Switches "keep cookies between requests" (Settings → Network) without touching the other network settings. */
export async function setKeepCookies(on) { const cur = (await api('/docs/settings')).find((d) => d.id === 'network') || {}; const { _updated, ...d } = cur; await api('/docs/settings/network', { method: 'PUT', body: { ...d, id: 'network', keepCookies: on } }); docsChanged('settings'); }
const when = (c) => (c.expires ? new Date(c.expires).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'no end date');
export function CookieJar({ onClose, onChange }) {
  const [d, setD] = useState(null); const [shown, setShown] = useState({}); const load = useCallback(() => api('/http/cookies').then((r) => { setD(r); onChange?.(r); }), [onChange]); useEffect(() => { load().catch(() => setD({ on: false, cookies: [] })); }, []); // eslint-disable-line
  const del = (p) => api('/http/cookies?' + new URLSearchParams(p), { method: 'DELETE' }).then(load); const sites = [...new Set((d?.cookies || []).map((c) => c.domain))];
  return <Modal title="Saved cookies" wide onClose={onClose} footer={<>{sites.length > 0 && <button className="btn danger" data-testid="cookies-clear" onClick={() => del({})}>Delete all</button>}<span className="grow" /><button className="btn" onClick={onClose}>Close</button></>}>
    {!d ? <Spinner /> : <>
      <label className="row" style={{ gap: 6, marginBottom: 10 }}><input type="checkbox" data-testid="cookies-keep" checked={d.on} onChange={async (e) => { await setKeepCookies(e.target.checked); load(); }} /><b>Keep cookies between requests</b><span className="muted">A cookie a site sets goes along on your next request to that site</span></label>
      {!sites.length ? <div className="muted" style={{ padding: '18px 0' }}>No saved cookies.{!d.on && ' Switch it on above, then send a request that signs in.'}</div> : sites.map((s) => <div key={s} style={{ marginBottom: 14 }} data-testid="cookie-site"><div className="row"><b className="grow mono">{s}</b><button className="btn sm ghost" onClick={() => del({ domain: s })} aria-label={'Delete site ' + s}><Icon n="trash" s={12} />Delete site</button></div>
        <table className="kv"><thead><tr><th>Name</th><th>Value</th><th>Path</th><th>Until</th><th /></tr></thead><tbody>{d.cookies.filter((c) => c.domain === s).map((c) => { const k = s + c.path + c.name; return <tr key={k}><td style={{ padding: '5px 8px' }}>{c.name}</td>
          <td className="mono" style={{ padding: '5px 8px', wordBreak: 'break-all' }}><button type="button" className="linklike mono" title={shown[k] ? 'Hide the value' : 'Show the value'} onClick={() => setShown((x) => ({ ...x, [k]: !x[k] }))}>{shown[k] ? c.value || '(empty)' : '••••••'}</button></td><td className="mono" style={{ padding: '5px 8px' }}>{c.path}</td><td className="muted" style={{ padding: '5px 8px' }}>{when(c)}{c.secure ? ' · https only' : ''}</td>
          <td className="del"><button className="icon-btn" aria-label={'Delete cookie ' + c.name} title="Delete" onClick={() => del({ domain: c.domain, path: c.path, name: c.name })}><Icon n="x" s={12} /></button></td></tr>; })}</tbody></table></div>)}
      <div className="muted" style={{ fontSize: 12 }}>Encrypted on this computer, like everything you save. Not part of a backup.</div></>}
  </Modal>;
}
/** The line above the cookies of a response. */
export function CookieBar({ sent }) {
  const [open, setOpen] = useState(false); const [d, setD] = useState(null); useEffect(() => { let live = true; api('/http/cookies').then((r) => live && setD(r)).catch(() => {}); return () => { live = false; }; }, [sent]);
  return <div className="row" style={{ padding: '8px 12px', gap: 8, borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }} data-testid="cookie-bar">
    <span className="muted">{sent?.length ? <>Saved cookies sent along: <b className="mono">{sent.join(', ')}</b></> : d?.on ? 'No saved cookie was sent along.' : 'Cookies are not kept between requests.'}</span><span className="grow" />
    {d && !d.on && <button className="btn sm" data-testid="cookies-on" onClick={async () => { await setKeepCookies(true); setD({ ...d, on: true }); }}>Keep cookies</button>}<button className="btn sm" data-testid="cookies-open" onClick={() => setOpen(true)}>Saved cookies{d?.cookies.length ? ` (${d.cookies.length})` : ''}</button>{open && <CookieJar onClose={() => setOpen(false)} onChange={setD} />}</div>;
}
