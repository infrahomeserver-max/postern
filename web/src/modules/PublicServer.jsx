import { useState, useEffect, useCallback } from 'react';
import { api } from '../api.js';
import { Icon, useToast } from '../ui.jsx';

const Block = ({ title, children, hint }) => (
  <section style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, padding: 20, marginBottom: 16 }}>
    <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>{title}</h3>{hint && <p className="muted" style={{ marginTop: -6 }}>{hint}</p>}{children}
  </section>
);
const Toggle = ({ label, hint, checked, onChange, disabled }) => (
  <label className="set-toggle" style={{ opacity: disabled ? 0.55 : 1 }}><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span><b>{label}</b>{hint && <span className="muted"> {hint}</span>}</span></label>
);
const lines = (s) => String(s || '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

function Peers({ admin, discover }) {
  const toast = useToast(); const [peers, setPeers] = useState(null); const [addr, setAddr] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/public/peers').then((r) => setPeers(r.peers)).catch(() => setPeers([])), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const manual = (peers || []).filter((p) => p.source === 'manual').map((p) => p.url);
  const save = async (urls) => { setMsg(''); try { const r = await api('/public/peers', { method: 'PUT', body: { peers: urls } }); setPeers(r.peers); } catch (e) { setMsg(e.message); } };
  const check = async () => { setMsg(''); setBusy(true); try { const r = await api('/public/peers/check', { method: 'POST', body: { url: addr } }); setMsg(r.ok ? `Reachable in ${r.ms} ms: ${r.name || 'Postern'} shares ${r.mocks} mock${r.mocks === 1 ? '' : 's'}` : r.error); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const add = async () => { if (!addr.trim()) return; await save([...new Set([...manual, addr.trim()])]); setAddr(''); toast('Added. It is checked every minute.', 'success'); };
  return (
    <Block title="Other Posterns" hint={discover ? 'Found automatically on this network, plus any you add by address.' : 'Add a Postern by address, or switch on automatic discovery above.'}>
      {peers === null ? <span className="muted">Loading…</span> : !peers.length ? <p className="muted" style={{ margin: 0 }}>None yet.</p> : (
        <div className="col" style={{ gap: 6 }}>{peers.map((p) => (
          <div key={p.url} className="row" style={{ gap: 10, flexWrap: 'wrap', borderTop: '1px solid var(--line)', paddingTop: 6 }}>
            <span className="dot" style={{ background: p.ok ? 'var(--ok)' : p.ok === false ? 'var(--err, #e5484d)' : 'var(--muted)' }} />
            <b>{p.data?.name || p.name || p.url}</b><code className="mono muted">{p.url}</code>
            <span className="chip">{p.source === 'manual' ? 'added by you' : 'found on network'}</span>
            <span className="muted grow">{p.ok ? `${p.data.mocks.length} shared · ${p.ms} ms` : p.ok === false ? p.error : 'checking…'}</span>
            {admin && p.source === 'manual' && <button className="btn sm ghost" onClick={() => save(manual.filter((x) => x !== p.url))} aria-label={'Remove ' + p.url}><Icon n="trash" s={12} /></button>}
          </div>))}</div>)}
      {admin && <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="http://192.168.1.20:18080" aria-label="Peer address" style={{ width: 260 }} />
        <button className="btn" disabled={!addr.trim() || busy} onClick={check}>Check</button><button className="btn primary" disabled={!addr.trim()} onClick={add}>Add</button>
        <button className="btn ghost" onClick={() => api('/public/peers/refresh', { method: 'POST' }).then((r) => setPeers(r.peers))}><Icon n="refresh" s={13} />Refresh</button></div>}
      {msg && <p role="status" className="muted" style={{ marginBottom: 0 }}>{msg}</p>}
    </Block>
  );
}

export default function PublicServer() {
  const toast = useToast();
  const [st, setSt] = useState(null); const [info, setInfo] = useState(null); const [f, setF] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [test, setTest] = useState(null);
  const load = useCallback(async () => {
    const [s, i] = await Promise.all([api('/public/settings'), api('/public/info')]);
    setSt(s); setInfo(i); setF({ port: String(s.settings.port), shareOnLan: s.settings.shareOnLan, nets: s.settings.allowedNets.join('\n'), internetExposure: s.settings.internetExposure, trust: s.settings.trustProxy.join('\n'), announce: s.settings.announce, discover: s.settings.discover });
  }, []);
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [load]);
  if (!st || !f || !info) return <p className="muted">{err || 'Loading…'}</p>;
  const admin = st.isAdmin; const live = st.status;
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify({ port: String(st.settings.port), shareOnLan: st.settings.shareOnLan, nets: st.settings.allowedNets.join('\n'), internetExposure: st.settings.internetExposure, trust: st.settings.trustProxy.join('\n'), announce: st.settings.announce, discover: st.settings.discover });
  const save = async () => {
    setErr(''); setBusy(true);
    try { const r = await api('/public/settings', { method: 'PUT', body: { port: Number(f.port), shareOnLan: f.shareOnLan, allowedNets: lines(f.nets), internetExposure: f.internetExposure, trustProxy: lines(f.trust), announce: f.announce, discover: f.discover } }); toast('Saved. The mock server is now on port ' + r.settings.port, 'success'); await load(); setTest(null); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => toast('Copied', 'success'));
  const names = [info.mdnsName && `http://${info.mdnsName}:${info.port}`, ...info.addresses.map((a) => `http://${a.ip}:${info.port}`)].filter(Boolean);
  const runTest = async () => { setTest('running'); try { setTest((await api('/public/test', { method: 'POST' })).results); } catch (e) { setTest(e.message); } };
  return <>
    <Block title="My network" hint="How other computers reach the mocks on this one.">
      <div className="form" style={{ maxWidth: 640 }}>
        <label>Status</label><span><span className="dot" style={{ background: live.listening ? 'var(--ok)' : 'var(--err, #e5484d)', display: 'inline-block', marginRight: 6 }} />{live.listening ? <>Listening on <code className="mono">{live.host === '0.0.0.0' ? 'all networks' : 'this computer only'}</code>, port <b className="mono">{live.port}</b></> : <span className="err-text">Not running: {live.error}</span>}</span>
        <label>This computer</label><span><b>{info.machine}</b> <span className="muted">{info.mdnsName ? `(${info.mdnsName})` : ''}</span></span>
        <label>Addresses</label><div className="col" style={{ gap: 4 }}>{info.addresses.length ? info.addresses.map((a) => <span key={a.ip}><code className="mono">{a.ip}</code> <span className="muted">{a.iface}{a.private ? '' : ' · public address'}</span></span>) : <span className="muted">No network connection found</span>}</div>
        <label>Base address</label><div className="col" style={{ gap: 4 }}>{names.map((n) => <span key={n} className="row" style={{ gap: 6 }}><code className="mono">{n}</code><button className="btn sm ghost" onClick={() => copy(n)} aria-label={'Copy ' + n}><Icon n="copy" s={12} /></button></span>)}
          {st.settings.shareOnLan && <span className="muted">List of shared mocks: <code className="mono">{names[0]}/</code></span>}</div>
        <label>Shared mocks</label><span>{info.sharedCount} <span className="muted">(a mock is listed when it is marked Share on LAN and has a public path)</span></span>
        <span /><div className="row" style={{ gap: 8 }}><button className="btn" onClick={runTest} disabled={test === 'running'}>Test my address</button></div>
        {Array.isArray(test) && <><span /><div className="col" style={{ gap: 4 }} role="status">{test.map((t) => <span key={t.ip}><span style={{ color: t.ok ? 'var(--ok)' : 'var(--err, #e5484d)' }}>{t.ok ? '✓' : '✗'}</span> <code className="mono">{t.ip}</code> <span className="muted">{t.label}</span> {t.ok ? `${t.ms} ms` : <span className="err-text">{t.error}</span>}</span>)}
          {test.some((t) => !t.ok && t.ip !== '127.0.0.1') && <span className="muted">{st.settings.shareOnLan ? `If it still fails, the firewall may block the port. On Ubuntu: sudo ufw allow ${info.port}/tcp` : 'Switch on Share on LAN first: until then only this computer can reach the mocks.'}</span>}</div></>}
        {typeof test === 'string' && test !== 'running' && <><span /><span className="err-text" role="alert">{test}</span></>}
      </div>
    </Block>
    <Block title="Mock sharing" hint={admin ? 'Applies when you save. Mock addresses keep this port, whatever the app window uses.' : 'Only the first account on this machine can change these settings.'}>
      <div className="form" style={{ maxWidth: 640 }}>
        <label htmlFor="mp">Mock port</label><div className="row" style={{ gap: 8 }}><input id="mp" type="number" min="80" max="65535" value={f.port} disabled={!admin} onChange={(e) => set('port')(e.target.value)} style={{ maxWidth: 140 }} /><span className="muted">App itself uses {st.appPort}</span></div>
        <span /><Toggle label="Share on LAN" hint="Let other computers on your network call the mocks you mark as shared." checked={f.shareOnLan} disabled={!admin} onChange={(v) => setF((x) => ({ ...x, shareOnLan: v, announce: v ? x.announce : false, internetExposure: v ? x.internetExposure : false }))} />
        <label htmlFor="nets">Allowed networks</label><div className="col" style={{ gap: 4 }}><textarea id="nets" rows={3} value={f.nets} disabled={!admin || !f.shareOnLan} placeholder="192.168.1.0/24" onChange={(e) => set('nets')(e.target.value)} className="mono" style={{ maxWidth: 360 }} /><span className="muted">One per line. Empty means any private network (192.168.x.x, 10.x.x.x, 172.16-31.x.x).</span></div>
        <span /><Toggle label="Announce on the network" hint="Other Posterns can find this machine automatically (mDNS)." checked={f.announce} disabled={!admin || !f.shareOnLan} onChange={set('announce')} />
        <span /><Toggle label="Find other Posterns automatically" hint="Lists their shared mocks under Mocks → On the network." checked={f.discover} disabled={!admin} onChange={set('discover')} />
        <span /><Toggle label="Allow access from the internet" hint="Off is safest. When on, only mocks that require a key can be reached from public addresses; you still need to forward the port on your router." checked={f.internetExposure} disabled={!admin || !f.shareOnLan} onChange={set('internetExposure')} />
        <label htmlFor="trust">Trusted proxies</label><div className="col" style={{ gap: 4 }}><textarea id="trust" rows={2} value={f.trust} disabled={!admin} placeholder="(none)" onChange={(e) => set('trust')(e.target.value)} className="mono" style={{ maxWidth: 360 }} /><span className="muted">Only if nginx or Caddy sits in front: its address, so real caller addresses are read from X-Forwarded-For.</span></div>
        {st.mdnsError && <><span /><span className="err-text" role="alert">Network announcements are unavailable: {st.mdnsError}</span></>}
        {err && <><span /><span className="err-text" role="alert">{err}</span></>}
        {admin && <><span /><div><button className="btn primary" disabled={!dirty || busy} onClick={save}>Save</button></div></>}
      </div>
    </Block>
    <Peers admin={admin} discover={st.settings.discover} />
  </>;
}
