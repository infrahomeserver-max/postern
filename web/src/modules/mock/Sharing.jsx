import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { Icon, Spinner } from '../../ui.jsx';
import { ModeSwitch } from '../PublicServer.jsx';

const norm = (p) => String(p || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

/** Sharing row in the mock editor: friendly public path, system label, Share on LAN and labelled keys. */
export function Sharing({ mock, mocks, toast, dlg }) {
  const [path, setPath] = useState(mock.publicPath || ''); const [system, setSystem] = useState(mock.system || ''); const [err, setErr] = useState('');
  const [info, setInfo] = useState(null); const [open, setOpen] = useState(false); const [label, setLabel] = useState('');
  useEffect(() => { setPath(mock.publicPath || ''); setSystem(mock.system || ''); setErr(''); }, [mock.id]); // eslint-disable-line
  const loadInfo = useCallback(() => api('/public/info').then(setInfo).catch(() => {}), []);
  useEffect(() => { loadInfo(); window.addEventListener('postern-public', loadInfo); return () => window.removeEventListener('postern-public', loadInfo); }, [loadInfo, mock.id]);
  // Saves are queued and always merged into the latest saved copy, so two quick edits (e.g. System, then the
  // Share checkbox) can't overwrite each other with a stale snapshot.
  const latest = useRef(mock); const queue = useRef(Promise.resolve());
  useEffect(() => { latest.current = mock; }, [mock]);
  const put = useCallback((patch) => {
    const run = async () => {
      setErr('');
      const next = { ...latest.current, ...patch };
      try { await api(`/docs/mock/${mock.id}`, { method: 'PUT', body: next }); latest.current = next; mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, ...patch } : x))); return true; }
      catch (e) { setErr(e.message); return false; }
    };
    const p = queue.current.then(run, run); queue.current = p.catch(() => {}); return p;
  }, [mock.id, mocks]);
  const applyPath = async () => { const n = norm(path); if (n === (mock.publicPath || '')) return; if (await put({ publicPath: n })) setPath(n); };
  const applySystem = async () => { if (system.trim() !== (mock.system || '')) await put({ system: system.trim() }); };
  const addKey = async () => {
    setErr('');
    try { const r = await api(`/mocks/${mock.id}/keys`, { method: 'POST', body: { label } }); mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, keys: [...(x.keys || []), r] } : x))); setLabel(''); toast(`Key “${r.label}” added`, 'success'); }
    catch (e) { setErr(e.message); }
  };
  const delKey = async (k) => { if (!(await dlg.confirm(`Delete key “${k.label}”?`, 'Anyone using it will get 401 until they have a new key.', true))) return; await api(`/mocks/${mock.id}/keys/${encodeURIComponent(k.label)}`, { method: 'DELETE' }); mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, keys: (x.keys || []).filter((y) => y.label !== k.label) } : x))); };
  const copy = (t, m = 'Copied') => copyWithToast(t, toast, m);
  const host = info ? (info.mdnsName || info.addresses[0]?.ip || 'localhost') + ':' + info.port : '';
  const lanUrl = mock.publicPath && info && info.mode !== 'off' ? `http://${host}/${mock.publicPath}` : '';
  const keys = mock.keys || [];
  const netUrl = mock.publicPath && info?.publicBase ? `${info.publicBase}/${mock.publicPath}` : '';
  const showNet = info?.mode === 'internet' && mock.shared && mock.publicPath && netUrl;
  const note = () => [`${mock.name}${mock.system ? ' (' + mock.system + ')' : ''}`,
    showNet ? `Internet: ${netUrl}` : null, lanUrl ? `Local network: ${lanUrl}` : null,
    mock.requireKey ? 'Send your key in the header  X-Mock-Key: <your key>' : null, `In Postern: mock://${mock.publicPath}`].filter(Boolean).join('\n');
  return (
    <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--line)' }}>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <span className="muted">Public path</span>
        <input data-tour="mock-path" value={path} onChange={(e) => setPath(e.target.value)} onBlur={applyPath} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder="gltran/mock/orders" aria-label="Public path" style={{ width: 210 }} />
        <span className="muted">System</span>
        <input value={system} onChange={(e) => setSystem(e.target.value)} onBlur={applySystem} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder="Workday" aria-label="System" style={{ width: 120 }} maxLength={40} />
        <label data-tour="mock-share" className="row" style={{ gap: 5 }} title="Allow other computers to call this mock (when the network mode below lets them in)"><input type="checkbox" checked={mock.shared === true} onChange={(e) => put({ shared: e.target.checked })} />Share this mock</label>
        <button data-tour="mock-keys" className="btn sm" onClick={() => setOpen(!open)} aria-expanded={open}><Icon n="lock" s={12} />Keys ({keys.length + (mock.key ? 1 : 0)})</button>
        {lanUrl && <><code className="mono ellipsis grow" style={{ fontSize: 12, minWidth: 120 }} title={lanUrl}>{lanUrl}</code><button className="btn sm" onClick={() => copy(lanUrl, 'LAN address copied')}><Icon n="copy" s={12} />Copy</button><button className="btn sm" onClick={() => copy('mock://' + mock.publicPath, 'mock:// address copied')} title="Use this in a Postern request: it finds the mock for you">mock://</button></>}
      </div>
      {showNet && <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}><span className="muted" style={{ fontSize: 12 }}>Internet address</span><code className="mono ellipsis grow" style={{ fontSize: 12, minWidth: 120 }} title={netUrl}>{netUrl}</code><button className="btn sm" onClick={() => copy(netUrl, 'Internet address copied')}><Icon n="copy" s={12} />Copy</button>{!mock.requireKey && <span className="err-text" style={{ fontSize: 12 }}>Turn on “Require key”: without it the internet is refused.</span>}</div>}
      {info?.mode === 'internet' && mock.shared && mock.publicPath && !info.publicBase && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>To show the internet address, set it in Settings → Mock sharing → Internet address (Detect fills it in).</div>}
      {mock.shared && mock.publicPath && info && (info.mode === 'lan' || info.mode === 'internet') && <div className="row" style={{ marginTop: 6 }}><button className="btn sm" onClick={() => copy(note(), 'Share note copied')} title="Name, addresses and how to send the key, ready to paste into a message (the key itself is not included)"><Icon n="copy" s={12} />Copy share note</button></div>}
      {mock.shared && !mock.publicPath && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Shared, but it needs a public path to appear in the list other computers see.</div>}
      {info && <div data-tour="mock-mode" className="row" style={{ gap: 10, marginTop: 6, flexWrap: 'wrap' }}><span className="muted" style={{ fontSize: 12 }}>Who can connect</span><ModeSwitch mode={info.mode} admin={info.isAdmin} until={info.internetUntil} compact />
        <span className="muted" style={{ fontSize: 12 }}>{info.mode === 'off' ? 'The mock server is off, so shared addresses do not answer. Turn it on to share.' : info.mode === 'local' ? (mock.shared ? 'Marked as shared, but only this computer can reach it right now.' : 'Only this computer can reach your mocks.') : mock.shared ? (mock.publicPath ? 'This mock is reachable as shown above.' : 'Add a public path so others can find it.') : 'Tick “Share this mock” to let others call it.'}</span></div>}
      {err && <div className="err-text" role="alert" style={{ fontSize: 12, marginTop: 4 }}>{err}</div>}
      {open && <div className="col" style={{ gap: 6, marginTop: 8 }}>
        <div className="muted" style={{ fontSize: 12 }}>Callers send a key as <code className="mono">X-Mock-Key</code>. The label appears in the log and in Usage. Keys are only checked when “Require key” is on.</div>
        {mock.key && <div className="row" style={{ gap: 8 }}><b style={{ width: 120 }}>default</b><code className="mono chip">{mock.key}</code><button className="btn sm ghost" onClick={() => copy(mock.key, 'Key copied')} aria-label="Copy default key"><Icon n="copy" s={12} /></button></div>}
        {keys.map((k) => <div key={k.label} className="row" style={{ gap: 8 }}><b style={{ width: 120 }} className="ellipsis" title={k.label}>{k.label}</b><code className="mono chip">{k.key}</code><button className="btn sm ghost" onClick={() => copy(k.key, 'Key copied')} aria-label={'Copy key ' + k.label}><Icon n="copy" s={12} /></button><button className="btn sm ghost" onClick={() => delKey(k)} aria-label={'Delete key ' + k.label}><Icon n="trash" s={12} /></button></div>)}
        <div className="row" style={{ gap: 8 }}><input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. carol or qa-team" aria-label="New key label" style={{ width: 220 }} maxLength={40} onKeyDown={(e) => e.key === 'Enter' && label.trim() && addKey()} /><button className="btn" disabled={!label.trim() || keys.length >= 20} onClick={addKey}><Icon n="plus" s={12} />Add key</button></div>
      </div>}
    </div>
  );
}

const Row = ({ m, url, onCopy }) => (
  <div className="row" style={{ gap: 8, padding: '6px 0', borderTop: '1px solid var(--line)', flexWrap: 'wrap' }}>
    <b style={{ minWidth: 140 }}>{m.name}</b>{m.system && <span className="chip">{m.system}</span>}{m.requireKey && <span className="chip">key required</span>}{m.shared === false && <span className="chip warn">not shared</span>}
    <code className="mono grow ellipsis" style={{ fontSize: 12, minWidth: 160 }} title={url}>{url}</code>
    <button className="btn sm" onClick={() => onCopy(url)}><Icon n="copy" s={12} />Copy</button>
    <button className="btn sm ghost" onClick={() => onCopy('mock://' + m.path, 'mock:// address copied')} title="For Postern requests">mock://</button>
  </div>
);
/** "On the network": every shared mock this machine knows about, grouped by machine and user. */
export function OnNetwork({ toast }) {
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => api('/public/shared').then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const copy = (t, m = 'Address copied') => copyWithToast(t, toast, m);
  if (!d) return <div className="empty grow">{err ? <span className="err-text">{err}</span> : <Spinner />}</div>;
  const here = `http://${d.machine}.local:${d.port}`; const group = (list) => { const g = new Map(); for (const m of list) (g.get(m.owner) || g.set(m.owner, []).get(m.owner)).push(m); return [...g]; };
  return (
    <div className="col grow" style={{ padding: 18, overflow: 'auto', minWidth: 0 }}>
      <div className="row" style={{ gap: 10 }}><h3 style={{ margin: 0 }} className="grow">Mocks on the network</h3><button className="btn" onClick={() => api('/public/peers/refresh', { method: 'POST' }).then(load)}><Icon n="refresh" s={13} />Refresh</button></div>
      <p className="muted">Shared mocks keep the same address for everyone. Copy <code className="mono">mock://…</code> into a Postern request and it finds the right machine.{!d.shareOnLan && ' Sharing is off on this computer, so only you can call your mocks (Settings → Mock sharing).'}</p>
      <h4>This computer ({d.machine})</h4>
      {d.local.length ? d.local.map((m) => <Row key={m.path} m={m} url={`${here}/${m.path}`} onCopy={copy} />) : <p className="muted">You have no mocks with a public path yet. Set one in a mock’s Public path box.</p>}
      {group(d.others).map(([owner, list]) => <div key={owner}><h4>{owner} <span className="muted" style={{ fontWeight: 400 }}>on this computer</span></h4>{list.map((m) => <Row key={m.path} m={m} url={`${here}/${m.path}`} onCopy={copy} />)}</div>)}
      {d.peers.map((p) => <div key={p.url}><h4>{p.data.name || p.url} <span className="muted" style={{ fontWeight: 400 }}>{p.url}</span></h4>
        {group(p.data.mocks).map(([owner, list]) => <div key={owner}><div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{owner}</div>{list.map((m) => <Row key={m.path} m={m} url={`${p.url}/${m.path}`} onCopy={copy} />)}</div>)}
        {!p.data.mocks.length && <p className="muted">Nothing shared there yet.</p>}</div>)}
      {!d.peers.length && <p className="muted">No other Posterns found. Add one by address or switch on automatic discovery in Settings → Mock sharing.</p>}
    </div>
  );
}
