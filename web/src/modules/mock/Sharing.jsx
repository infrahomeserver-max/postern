import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { Icon, Spinner } from '../../ui.jsx';
import { MODE_LABEL } from '../../net.jsx';

const norm = (p) => String(p || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

export const REACH = [['me', 'Private'], ['network', 'My network'], ['internet', 'Public']];
const RANK = { off: 0, local: 1, lan: 2, internet: 3 };
/** Same rule as the server: older mocks only have "shared" (shared = My network, shared with a key = Public). */
export const reachOf = (m) => (m?.reach === 'me' || m?.reach === 'network' || m?.reach === 'internet' ? m.reach : m?.shared === true ? (m.requireKey === true ? 'internet' : 'network') : 'me');
/** The address other people use, when this mock is really shared (else ''). */
export const sharedUrl = (mock, info) => { const r = reachOf(mock); if (r === 'me' || !mock.publicPath || !info || info.mode === 'off' || !reachActive(r, info.mode)) return ''; if (r === 'internet' && info.mode === 'internet' && info.publicBase) return `${info.publicBase}/${mock.publicPath}`; return `http://${info.mdnsName || info.addresses?.[0]?.ip || 'localhost'}:${info.port}/${mock.publicPath}`; };

/** Is a mock's chosen reach actually in effect, given what the server allows? */
export const reachActive = (reach, serverMode) => reach === 'me' || (RANK[serverMode] ?? 0) >= (reach === 'internet' ? 3 : 2);

/** The Sharing panel in the mock header: visible to, public path, keys, and what the server allows, in the order you set them up. */
export function Sharing({ mock, mocks, toast, dlg }) {
  const [path, setPath] = useState(mock.publicPath || ''); const [system, setSystem] = useState(mock.system || ''); const [err, setErr] = useState('');
  const [info, setInfo] = useState(null); const [label, setLabel] = useState('');
  useEffect(() => { setPath(mock.publicPath || ''); setSystem(mock.system || ''); setErr(''); }, [mock.id]); // eslint-disable-line
  const loadInfo = useCallback(() => api('/public/info').then(setInfo).catch(() => {}), []);
  useEffect(() => { loadInfo(); window.addEventListener('postern-public', loadInfo); return () => window.removeEventListener('postern-public', loadInfo); }, [loadInfo, mock.id]);
  // Saves are queued and always merged into the latest saved copy, so two quick edits can't overwrite each other with a stale snapshot.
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
  const keys = mock.keys || []; const nKeys = keys.length + (mock.key ? 1 : 0); const reach = reachOf(mock);
  const applyPath = async () => { const n = norm(path); if (n === (mock.publicPath || '')) return; if (await put({ publicPath: n })) setPath(n); };
  const applySystem = async () => { if (system.trim() !== (mock.system || '')) await put({ system: system.trim() }); };
  const setReach = async (r) => {
    if (r === reach) return; const patch = { reach: r, shared: r !== 'me' };
    if (r === 'internet') { // reachable by anyone who has the address, so a key is always required
      if (!nKeys) { const k = await api(`/mocks/${mock.id}/rotate-key`, { method: 'POST' }).catch(() => null); if (k) { mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, key: k.key } : x))); latest.current = { ...latest.current, key: k.key }; } }
      patch.requireKey = true;
    }
    if ((await put(patch)) && info && !reachActive(r, info.mode)) await raiseLimit(r);
  };
  /** Choosing My network or Public on a mock raises the server limit to match, and says so. Lowering a mock never changes the limit. */
  const raiseLimit = async (r) => {
    if (!info.isAdmin) return; // the warning below explains who can change it
    try {
      if (r === 'network') { await api('/public/mode', { method: 'PUT', body: { mode: 'lan' } }); toast('Sharing limit raised to My network. Lower it any time in Settings → Mock sharing.', 'success'); }
      else {
        const yes = await dlg.confirm('Allow access from the internet?', 'Public needs the sharing limit set to Internet. Only mocks that require a key will answer, your router must forward the port, and it switches itself off again after 1 hour. A red bar stays at the top of Postern while it is on.', true);
        if (!yes) return;
        await api('/public/mode', { method: 'PUT', body: { mode: 'internet', hours: 1, detectAddress: false } }); toast('Internet access is on for 1 hour', 'success');
      }
      window.dispatchEvent(new Event('postern-public')); loadInfo();
    } catch (e) { setErr(e.message); }
  };
  const openSettings = () => { try { localStorage.setItem('dh.settingsTab', 'sharing'); } catch { /* private mode */ } window.dispatchEvent(new CustomEvent('postern:goto', { detail: 'settings' })); setTimeout(() => window.dispatchEvent(new CustomEvent('postern:settings-tab', { detail: 'sharing' })), 60); };
  const setRequire = async (on) => { if (on && !nKeys) { const k = await api(`/mocks/${mock.id}/rotate-key`, { method: 'POST' }).catch(() => null); if (k) { mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, key: k.key } : x))); latest.current = { ...latest.current, key: k.key }; } } await put({ requireKey: on }); };
  const addKey = async () => {
    setErr('');
    try { const r = await api(`/mocks/${mock.id}/keys`, { method: 'POST', body: { label } }); mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, keys: [...(x.keys || []), r] } : x))); setLabel(''); toast(`Key “${r.label}” added`, 'success'); }
    catch (e) { setErr(e.message); }
  };
  const delKey = async (k) => { if (!(await dlg.confirm(`Delete key “${k.label}”?`, 'Anyone using it will get 401 until they have a new key.', true))) return; await api(`/mocks/${mock.id}/keys/${encodeURIComponent(k.label)}`, { method: 'DELETE' }); mocks.setItems((p) => p.map((x) => (x.id === mock.id ? { ...x, keys: (x.keys || []).filter((y) => y.label !== k.label) } : x))); };
  const copy = (t, m = 'Copied') => copyWithToast(t, toast, m);
  const host = info ? (info.mdnsName || info.addresses[0]?.ip || 'localhost') + ':' + info.port : '';
  const lanUrl = reach !== 'me' && mock.publicPath && info && info.mode !== 'off' ? `http://${host}/${mock.publicPath}` : '';
  const netUrl = reach === 'internet' && mock.publicPath && info?.publicBase ? `${info.publicBase}/${mock.publicPath}` : '';
  const showNet = info?.mode === 'internet' && netUrl;
  const active = info ? reachActive(reach, info.mode) : true;
  const note = () => [`${mock.name}${mock.system ? ' (' + mock.system + ')' : ''}`,
    showNet ? `Internet: ${netUrl}` : null, lanUrl ? `My network: ${lanUrl}` : null,
    mock.requireKey ? 'Send your key in the header  X-Mock-Key: <your key>' : null, `In Postern: mock://${mock.publicPath}`].filter(Boolean).join('\n');
  const hint = { me: 'Only this computer can use this mock.', network: 'People on your network can call it at the address below.', internet: 'Anyone with the address and a key can call it. A key is always required.' }[reach];
  return (
    <div className="share-panel" data-testid="share-panel">
      <div className="sp-row"><span className="n">1</span><b>Visible to</b>
        <span data-tour="mock-reach" className="seg" role="group" aria-label="Visible to">{REACH.map(([v, l]) => <button key={v} type="button" className={reach === v ? 'on' : ''} aria-pressed={reach === v} onClick={() => setReach(v)}>{l}</button>)}</span></div>
      <div className="muted sp-note">{hint}{reach !== 'me' && !mock.publicPath && ' It needs a public path (step 2) to be found.'}</div>
      {!active && info && <div className="sp-warn" role="status">The server currently allows up to <b>{MODE_LABEL[info.mode]}</b>, so this is not reachable yet. {info.isAdmin ? 'Choose the reach again to raise it, or change it in Settings → Mock sharing.' : 'Only the first account on this machine can change it (Settings → Mock sharing).'}</div>}
      <div className="sp-row"><span className="n">2</span><b>Public path</b>
        <input data-tour="mock-path" value={path} onChange={(e) => setPath(e.target.value)} onBlur={applyPath} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder="acme/mock/orders" aria-label="Public path" style={{ width: 200 }} />
        <span className="muted">System</span><input value={system} onChange={(e) => setSystem(e.target.value)} onBlur={applySystem} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} placeholder="Workday" aria-label="System" style={{ width: 110 }} maxLength={40} /></div>
      <div className="sp-row"><span className="n">3</span><b>Keys</b><span className="muted">{nKeys ? `${nKeys} key${nKeys === 1 ? '' : 's'}` : 'none yet'}</span>
        <label data-tour="mock-requirekey" className="row" style={{ gap: 5, marginLeft: 'auto' }} title={reach === 'internet' ? 'Always on for Anyone online' : 'Callers must send a valid key'}><input type="checkbox" checked={reach === 'internet' ? true : !!mock.requireKey} disabled={reach === 'internet'} onChange={(e) => setRequire(e.target.checked)} />Require key</label></div>
      <div data-tour="mock-keys" className="col sp-keys" style={{ gap: 6 }}>
        <div className="muted" style={{ fontSize: 12 }}>Callers send a key as <code className="mono">X-Mock-Key</code>. The label appears in the log and in Usage. Keys are only checked when “Require key” is on.</div>
        {mock.key && <div className="row" style={{ gap: 8 }}><b style={{ width: 110 }}>default</b><code className="mono chip">{mock.key}</code><button className="btn sm ghost" onClick={() => copy(mock.key, 'Key copied')} aria-label="Copy default key"><Icon n="copy" s={12} /></button></div>}
        {keys.map((k) => <div key={k.label} className="row" style={{ gap: 8 }}><b style={{ width: 110 }} className="ellipsis" title={k.label}>{k.label}</b><code className="mono chip">{k.key}</code><button className="btn sm ghost" onClick={() => copy(k.key, 'Key copied')} aria-label={'Copy key ' + k.label}><Icon n="copy" s={12} /></button><button className="btn sm ghost" onClick={() => delKey(k)} aria-label={'Delete key ' + k.label}><Icon n="trash" s={12} /></button></div>)}
        <div className="row" style={{ gap: 8 }}><input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label, e.g. carol or qa-team" aria-label="New key label" style={{ width: 220 }} maxLength={40} onKeyDown={(e) => e.key === 'Enter' && label.trim() && addKey()} /><button className="btn" disabled={!label.trim()} onClick={addKey}><Icon n="plus" s={12} />Add key</button></div>
      </div>
      {info && <div className="sp-row" data-tour="mock-mode"><span className="n">4</span><b>Sharing allowed up to</b><span className="chip" data-testid="share-limit">{MODE_LABEL[info.mode]}</span><button className="btn sm ghost" onClick={openSettings}>Change in Settings</button></div>}
      {info && <div className="muted sp-note">{info.mode === 'off' ? 'Nobody: shared addresses do not answer. Choose a wider level to share.' : info.mode === 'local' ? 'This computer only: other computers cannot connect yet.' : info.mode === 'lan' ? 'My network: computers on your network can reach mocks set to My network or Anyone online (Anyone online ones need their key).' : 'Internet: Anyone online mocks answer public addresses with a key.'}{!info.isAdmin && ' Only the first account on this machine can change this.'}</div>}
      {lanUrl && <div className="sp-row"><span className="muted">Address</span><code className="mono ellipsis grow" style={{ fontSize: 12, minWidth: 120 }} title={lanUrl}>{lanUrl}</code><button className="btn sm" onClick={() => copy(lanUrl, 'Address copied')}><Icon n="copy" s={12} />Copy</button><button className="btn sm ghost" onClick={() => copy('mock://' + mock.publicPath, 'mock:// address copied')} title="For Postern requests">mock://</button></div>}
      {showNet && <div className="sp-row"><span className="muted">Internet address</span><code className="mono ellipsis grow" style={{ fontSize: 12, minWidth: 120 }} title={netUrl}>{netUrl}</code><button className="btn sm" onClick={() => copy(netUrl, 'Internet address copied')}><Icon n="copy" s={12} />Copy</button></div>}
      {reach === 'internet' && info?.mode === 'internet' && !info.publicBase && <div className="muted sp-note">To show the internet address, set it in Settings → Mock sharing → Internet address (Detect fills it in).</div>}
      {reach !== 'me' && mock.publicPath && info && (info.mode === 'lan' || info.mode === 'internet') && <div className="row" style={{ marginTop: 6 }}><button className="btn sm" onClick={() => copy(note(), 'Share note copied')} title="Name, addresses and how to send the key, ready to paste into a message (the key itself is not included)"><Icon n="copy" s={12} />Copy share note</button></div>}
      {err && <div className="err-text" role="alert" style={{ fontSize: 12, marginTop: 4 }}>{err}</div>}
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
export function OnNetwork({ toast, onClose }) {
  const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => api('/public/shared').then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const copy = (t, m = 'Address copied') => copyWithToast(t, toast, m);
  if (!d) return <div className="empty grow">{err ? <span className="err-text">{err}</span> : <Spinner />}</div>;
  const here = `http://${d.machine}.local:${d.port}`; const group = (list) => { const g = new Map(); for (const m of list) (g.get(m.owner) || g.set(m.owner, []).get(m.owner)).push(m); return [...g]; };
  return (
    <div className="col grow" style={{ padding: 18, overflow: 'auto', minWidth: 0 }}>
      <div className="row" style={{ gap: 10 }}>{onClose && <button className="btn sm ghost" data-testid="page-close" onClick={onClose}><Icon n="chevl" s={13} />Overview</button>}<h3 style={{ margin: 0 }} className="grow">Mocks on the network</h3><button className="btn" onClick={() => api('/public/peers/refresh', { method: 'POST' }).then(load)}><Icon n="refresh" s={13} />Refresh</button></div>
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
