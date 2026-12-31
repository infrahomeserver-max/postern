import { useState, useEffect, useCallback } from 'react';
import { api, pickFile, download } from '../api.js';
import { copyWithToast } from '../clip.js';
import { Icon, useToast, Modal, PasswordInput } from '../ui.jsx';

const Block = ({ title, children, hint }) => (
  <section style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, padding: 20, marginBottom: 16 }}>
    <h3 style={{ margin: '0 0 12px', fontSize: 14 }}>{title}</h3>{hint && <p className="muted" style={{ marginTop: -6 }}>{hint}</p>}{children}
  </section>
);
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
function Alerts() {
  const [on, setOn] = useState(lsGet('dh.notify', '1') !== '0'); const [nw, setNw] = useState(lsGet('dh.notifyNew', '0') === '1');
  const save = (k, v, set) => { set(v); try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* ignore */ } if (v && typeof Notification !== 'undefined' && !window.posternShell && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); };
  return (<>
    <label>Alerts</label><div className="col" style={{ gap: 6 }}>
      <Toggle label="Desktop notification when internet access starts or ends" hint="Shown by this computer. The status bar chip and the red bar are always shown." checked={on} onChange={(v) => save('dh.notify', v, setOn)} />
      <Toggle label="Tell me when a caller I have not seen before appears" hint="For your own mocks; the first calls after you open Postern are not reported." checked={nw} onChange={(v) => save('dh.notifyNew', v, setNw)} /></div></>);
}
const Toggle = ({ label, hint, checked, onChange, disabled }) => (
  <label className="set-toggle" style={{ opacity: disabled ? 0.55 : 1 }}><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span><b>{label}</b>{hint && <span className="muted"> {hint}</span>}</span></label>
);
const lines = (s) => String(s || '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);


export const MODES = [
  ['off', 'Nobody', 'Sharing is off: nothing listens on the mock port. Mocks still work on this computer at their own local address (Base URL in each mock). Choose a wider level only when you need to share.'],
  ['local', 'This computer only', 'Nobody else can reach your mocks.'],
  ['lan', 'My network', 'Computers on your Wi-Fi or office network can call mocks you set to My network or Internet.'],
  ['internet', 'Internet', 'Also reachable from public addresses, but only mocks set to Anyone online, and they need a key. You must forward the port on your router.'],
];
/** One switch for who may connect. Applies at once; the internet asks how long, and switches itself off again. */
const DURATIONS = [[1, '1 hour (recommended)'], [8, '8 hours'], [0, 'Until I switch it off, also after a restart']];
export function ModeSwitch({ mode, admin, until, onDone, compact = false }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ask, setAsk] = useState(false); const [hours, setHours] = useState(1); const [needHost, setNeedHost] = useState(false); const [look, setLook] = useState(true);
  const apply = async (m, h, detect = false) => {
    setBusy(true); setErr('');
    try { await api('/public/mode', { method: 'PUT', body: m === 'internet' ? { mode: m, hours: h, detectAddress: detect } : { mode: m } }); window.dispatchEvent(new Event('postern-public')); toast(`Mock server: ${MODES.find((x) => x[0] === m)[1]}`, 'success'); onDone?.(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const pick = (m) => { if (m === mode || busy) return; setErr(''); if (m === 'internet') { setHours(1); setLook(true); api('/public/info').then((i) => setNeedHost(!i.publicHost)).catch(() => setNeedHost(false)); setAsk(true); } else apply(m); };
  const cur = MODES.find((x) => x[0] === mode) || MODES[0];
  const when = mode === 'internet' ? (until ? ` Switches off at ${new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : ' Stays on until you switch it off.') : '';
  return (
    <div className="col" style={{ gap: 4 }}>
      <span className="seg" role="group" aria-label="Network mode">{MODES.map(([v, l]) => <button key={v} type="button" className={mode === v ? 'on' : ''} aria-pressed={mode === v} disabled={!admin || busy} onClick={() => pick(v)} style={compact ? { padding: '2px 8px', fontSize: 12 } : undefined}>{l}</button>)}</span>
      {!compact && <span className="muted" style={{ fontSize: 12 }}>{cur[2]}{when}{!admin && ' Only the first account on this machine can change this.'}</span>}
      {err && <span className="err-text" role="alert" style={{ fontSize: 12 }}>{err}</span>}
      {ask && <Modal title="Allow access from the internet?" onClose={() => setAsk(false)} footer={<><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn danger" autoFocus onClick={() => { setAsk(false); apply('internet', hours, needHost && look); }}>Allow internet access</button></>}>
        <p>Only mocks that <b>require a key</b> will answer public addresses, and only if your router forwards the port. Traffic is not encrypted unless you put HTTPS in front.</p>
        <label style={{ display: 'block', margin: '10px 0 4px' }} htmlFor="inet-hours">How long?</label>
        <select id="inet-hours" className="input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>{DURATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {needHost && <label className="row" style={{ gap: 6, margin: '8px 0', alignItems: 'flex-start' }}><input type="checkbox" checked={look} onChange={(e) => setLook(e.target.checked)} /><span>Look up my public IP address once, so Postern can show the link to share. <span className="muted">It asks api.ipify.org, which sees your address; nothing else is sent.</span></span></label>}
        <p className="muted" style={{ fontSize: 12 }}>A red bar stays at the top of Postern while it is on.</p></Modal>}
    </div>
  );
}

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

/** The same mocks over https, on a port of their own. Applies at once. */
function Https({ st, admin, reload }) {
  const toast = useToast(); const t = st.tls || {}; const c = t.cert; const [port, setPort] = useState(String(st.settings.httpsPort)); const [err, setErr] = useState(''); const [own, setOwn] = useState(null); const [busy, setBusy] = useState(false);
  const run = async (f, said) => { setErr(''); setBusy(true); try { await f(); await reload(); window.dispatchEvent(new Event('postern-public')); if (said) toast(said, 'success'); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  const put = (body, said) => run(() => api('/public/settings', { method: 'PUT', body }), said); const off = st.mode === 'off';
  const savePort = () => { if (Number(port) !== st.settings.httpsPort) put({ httpsPort: Number(port) }, 'HTTPS port saved'); }; const pick = (k) => async () => { const f = await pickFile('.pem,.crt,.cer,.key,.txt'); if (f) { const x = await f.text(); setOwn((o) => ({ ...o, [k]: x })); } };
  return <Block title="HTTPS" hint="Answers the same mocks over https as well, for programs that refuse plain http."><div className="form" style={{ maxWidth: 640 }}>
    <span /><Toggle label="Also answer over HTTPS" hint="Your http addresses keep working." checked={!!t.on} disabled={!admin || busy} onChange={(v) => put({ https: v })} />
    <label htmlFor="mps">HTTPS port</label><input id="mps" type="number" min="443" max="65535" value={port} disabled={!admin} onChange={(e) => setPort(e.target.value)} onBlur={savePort} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} style={{ maxWidth: 140 }} />
    {t.on && <><label>Status</label><span role="status" data-testid="https-status">{t.listening ? <>Answering at <code className="mono">https://localhost:{t.port}</code></> : off ? <span className="muted">Waits until the mock server is on (My network, above).</span> : <span className="err-text">{t.error || 'Not running'}</span>}</span></>}
    {c && <><label>Certificate</label><div className="col" style={{ gap: 6 }}><span>{c.own ? 'Your own' : 'Made by Postern for this computer'}, valid until {new Date(c.validTo).toLocaleDateString([], { dateStyle: 'medium' })}</span><span className="muted" style={{ fontSize: 12 }}>For {c.names.filter((n) => !/^0:0/.test(n)).join(', ')}</span>
      <code className="mono muted" style={{ fontSize: 11, wordBreak: 'break-all' }} title="SHA-256 fingerprint">{c.fingerprint}</code>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><button className="btn sm" data-testid="cert-download" onClick={() => download('postern-mocks.crt', c.pem, 'application/x-pem-file')}><Icon n="download" s={12} />Download certificate</button>{admin && <><button className="btn sm" data-testid="cert-renew" disabled={busy} onClick={() => run(() => api('/public/tls/renew', { method: 'POST' }), 'New certificate in use')} title="For new network addresses, or to go back from your own certificate. Programs that trusted the old one must trust the new one.">Make a new one</button><button className="btn sm" onClick={() => setOwn({ cert: '', key: '', passphrase: '' })}>Use my own…</button></>}</div>
      {!c.own && <span className="muted" style={{ fontSize: 12 }}>Postern’s own requests trust it already. Other programs must be told once: download it and give it to them, for example <code className="mono">curl --cacert postern-mocks.crt …</code>. The private key never leaves this computer.</span>}</div></>}
    {err && <><span /><span className="err-text" role="alert">{err}</span></>}
  </div>
  {own && <Modal title="Use my own certificate" onClose={() => setOwn(null)} footer={<><button className="btn" onClick={() => setOwn(null)}>Cancel</button><button className="btn primary" disabled={busy || !own.cert || !own.key} onClick={async () => { if (await run(() => api('/public/tls/own', { method: 'PUT', body: own }), 'Your certificate is in use')) setOwn(null); }}>Use it</button></>}>
    {[['cert', 'Certificate (PEM, with the chain if there is one)', '-----BEGIN CERTIFICATE-----'], ['key', 'Private key (PEM)', '-----BEGIN PRIVATE KEY-----']].map(([k, l, ph]) => <div key={k} style={{ marginBottom: 12 }}><div className="row" style={{ marginBottom: 4 }}><label htmlFor={'own-' + k} className="grow">{l}</label><button className="btn sm" onClick={pick(k)}>Choose a file…</button></div><textarea id={'own-' + k} rows={4} className="mono" style={{ width: '100%', fontSize: 12 }} value={own[k]} placeholder={ph} spellCheck={false} autoComplete="off" onChange={(e) => setOwn({ ...own, [k]: e.target.value })} /></div>)}
    <label htmlFor="own-pass">Password of the key, if it has one</label><PasswordInput id="own-pass" autoComplete="new-password" value={own.passphrase} onChange={(e) => setOwn({ ...own, passphrase: e.target.value })} style={{ width: '100%' }} />
    <p className="muted" style={{ fontSize: 12 }}>The key is kept in Postern’s data folder, readable only by you, and is never shown again.</p>{err && <div className="err-text" role="alert">{err}</div>}</Modal>}
  </Block>;
}

const formOf = (c) => ({ port: String(c.port), nets: c.allowedNets.join('\n'), trust: c.trustProxy.join('\n'), announce: c.announce, discover: c.discover, recordMac: !!c.recordMac });

export default function PublicServer() {
  const toast = useToast();
  const [st, setSt] = useState(null); const [info, setInfo] = useState(null); const [f, setF] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [test, setTest] = useState(null);
  const [ph, setPh] = useState(''); const [pp, setPp] = useState(''); const [detecting, setDetecting] = useState(false); const [pubMsg, setPubMsg] = useState(null);
  const load = useCallback(async () => {
    const [s, i] = await Promise.all([api('/public/settings'), api('/public/info')]);
    setSt(s); setInfo(i); setF(formOf(s.settings)); setPh(i.publicHost || ''); setPp(i.publicPort ? String(i.publicPort) : '');
  }, []);
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [load]);
  if (!st || !f || !info) return <p className="muted">{err || 'Loading…'}</p>;
  const admin = st.isAdmin; const live = st.status; const mode = st.mode; const lan = mode === 'lan' || mode === 'internet'; const off = mode === 'off';
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(formOf(st.settings));
  const save = async () => {
    setErr(''); setBusy(true);
    try { const r = await api('/public/settings', { method: 'PUT', body: { port: Number(f.port), allowedNets: lines(f.nets), trustProxy: lines(f.trust), announce: f.announce, discover: f.discover, recordMac: f.recordMac } }); toast('Saved. The mock server is now on port ' + r.settings.port, 'success'); await load(); setTest(null); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const copy = (t, m) => copyWithToast(t, toast, m);
  const savePub = async (host = ph, port = pp) => {
    setPubMsg(null);
    if (host === info.publicHost && String(Number(port) || '') === String(info.publicPort || '')) return;
    try { await api('/public/settings', { method: 'PUT', body: { publicHost: host.trim(), publicPort: port === '' ? 0 : Number(port) } }); window.dispatchEvent(new Event('postern-public')); await load(); }
    catch (e) { setPubMsg({ err: true, text: e.message }); }
  };
  const detect = async () => {
    setDetecting(true); setPubMsg(null);
    try {
      const r = await api('/public/detect-ip', { method: 'POST' });
      if (!r.usable) { setPubMsg({ err: true, text: `The lookup returned ${r.ip}, which is not a public address. Type the address yourself.` }); return; }
      setPh(r.ip); await savePub(r.ip, pp); setPubMsg({ text: `Found ${r.ip} (via ${r.source}). Edit it if your router or domain differs.` });
    } catch (e) { setPubMsg({ err: true, text: e.message }); } finally { setDetecting(false); }
  };
  const names = [info.mdnsName && `http://${info.mdnsName}:${info.port}`, ...info.addresses.map((a) => `http://${a.ip}:${info.port}`)].filter(Boolean);
  const runTest = async () => { setTest('running'); try { setTest((await api('/public/test', { method: 'POST' })).results); } catch (e) { setTest(e.message); } };
  return <>
    <Block title="My network" hint="How other computers reach the mocks on this one.">
      <div className="form" style={{ maxWidth: 640 }}>
        <label>Sharing allowed up to</label><ModeSwitch mode={mode} admin={admin} until={st.internetUntil} onDone={() => load().then(() => setTest(null))} />
        <span /><Toggle label="Remember the sharing level when Postern restarts" hint="Off by default: every start begins at Nobody, so nothing is shared until you choose. Internet still switches itself off after the time you set." checked={!!info.rememberLevel} disabled={!admin} onChange={async (v) => { try { await api('/public/settings', { method: 'PUT', body: { rememberLevel: v } }); await load(); } catch (e) { setErr(e.message); } }} />
        <label>Status</label><span><span className="dot" style={{ background: off ? 'var(--muted, #888)' : live.listening ? 'var(--ok)' : 'var(--err, #e5484d)', display: 'inline-block', marginRight: 6 }} />{off ? <span>Switched off. Nothing listens on port <b className="mono">{live.port}</b>.</span> : live.listening ? <>Listening on <code className="mono">{live.host === '0.0.0.0' ? 'all networks' : 'this computer only'}</code>, port <b className="mono">{live.port}</b></> : <span className="err-text">Not running: {live.error}</span>}</span>
        <label>This computer</label><span><b>{info.machine}</b> <span className="muted">{info.mdnsName ? `(${info.mdnsName})` : ''}</span></span>
        <label>Addresses</label><div className="col" style={{ gap: 4 }}>{info.addresses.length ? info.addresses.map((a) => <span key={a.ip}><code className="mono">{a.ip}</code> <span className="muted">{a.iface}{a.private ? '' : ' · public address'}</span></span>) : <span className="muted">No network connection found</span>}</div>
        <label>Base address</label><div className="col" style={{ gap: 4 }}>{names.map((n) => <span key={n} className="row" style={{ gap: 6 }}><code className="mono">{n}</code><button className="btn sm ghost" onClick={() => copy(n)} aria-label={'Copy ' + n}><Icon n="copy" s={12} /></button></span>)}
          {lan && <span className="muted">List of shared mocks: <code className="mono">{names[0]}/</code></span>}</div>
        <label htmlFor="pub-host">Internet address</label>
        <div className="col" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <input data-tour="net-address" id="pub-host" value={ph} onChange={(e) => setPh(e.target.value)} onBlur={() => savePub()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} disabled={!admin} placeholder="public IP or name, e.g. 203.0.113.7" aria-label="Public address" className="mono" style={{ width: 230 }} />
            <span className="muted">:</span>
            <input id="pub-port" value={pp} onChange={(e) => setPp(e.target.value.replace(/\D/g, '').slice(0, 5))} onBlur={() => savePub()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} disabled={!admin} placeholder={String(info.port)} aria-label="Public port" className="mono" style={{ width: 80 }} />
            <button data-tour="net-detect" className="btn" onClick={detect} disabled={!admin || detecting}>{detecting ? 'Looking…' : 'Detect'}</button>
          </div>
          {info.publicBase ? <span className="row" style={{ gap: 6 }}><code className="mono">{info.publicBase}</code><button className="btn sm ghost" onClick={() => copy(info.publicBase, 'Internet address copied')} aria-label={'Copy ' + info.publicBase}><Icon n="copy" s={12} /></button></span> : <span className="muted">Not set. Detect asks api.ipify.org once for the address the internet sees.</span>}
          <span className="muted">The address people outside your network use. The port is the one your router forwards to this computer's {info.port}; leave it empty if both are the same. Only mocks that require a key answer there, and only while Internet is switched on.</span>
          {pubMsg && <span className={pubMsg.err ? 'err-text' : 'muted'} role={pubMsg.err ? 'alert' : 'status'}>{pubMsg.text}</span>}
        </div>
        <label>Shared mocks</label><span>{info.sharedCount} <span className="muted">(a mock is listed when it is shared and has a public path)</span></span>
        <span /><div className="row" style={{ gap: 8 }}><button data-tour="net-test" className="btn" onClick={runTest} disabled={test === 'running' || off} title={off ? 'Turn the mock server on first' : undefined}>Test my address</button></div>
        {Array.isArray(test) && <><span /><div className="col" style={{ gap: 4 }} role="status">{test.map((t) => <span key={t.ip}><span style={{ color: t.ok ? 'var(--ok)' : 'var(--err, #e5484d)' }}>{t.ok ? '✓' : '✗'}</span> <code className="mono">{t.ip}</code> <span className="muted">{t.label}</span> {t.ok ? `${t.ms} ms` : <span className="err-text">{t.error}</span>}</span>)}
          {test.some((t) => !t.ok && t.ip !== '127.0.0.1') && <span className="muted">{lan ? `If it still fails, the firewall may block the port. On Ubuntu: sudo ufw allow ${info.port}/tcp` : 'Choose “Local network” above first: until then only this computer can reach the mocks.'}</span>}</div></>}
        {typeof test === 'string' && test !== 'running' && <><span /><span className="err-text" role="alert">{test}</span></>}
      </div>
    </Block>
    <Block title="Mock sharing" hint={admin ? 'The switch above applies at once; the options below apply when you save. Mock addresses keep this port, whatever the app window uses.' : 'Only the first account on this machine can change these settings.'}>
      <div className="form" style={{ maxWidth: 640 }}>
        <label htmlFor="mp">Mock port</label><div className="row" style={{ gap: 8 }}><input id="mp" type="number" min="80" max="65535" value={f.port} disabled={!admin} onChange={(e) => set('port')(e.target.value)} style={{ maxWidth: 140 }} /><span className="muted">App itself uses {st.appPort}</span></div>
        <label htmlFor="nets">Allowed networks</label><div className="col" style={{ gap: 4 }}><textarea id="nets" rows={3} value={f.nets} disabled={!admin || !lan} placeholder="192.168.1.0/24" onChange={(e) => set('nets')(e.target.value)} className="mono" style={{ maxWidth: 360 }} /><span className="muted">One per line. Empty means any private network (192.168.x.x, 10.x.x.x, 172.16-31.x.x).</span></div>
        <span /><Toggle label="Announce on the network" hint="Other Posterns can find this machine automatically (mDNS)." checked={f.announce} disabled={!admin || !lan} onChange={set('announce')} />
        <span /><Toggle label="Find other Posterns automatically" hint="Lists their shared mocks under Mocks → On the network." checked={f.discover} disabled={!admin} onChange={set('discover')} />
        <span /><Toggle label="Record device address (MAC)" hint="Adds the caller's hardware address to the mock log. Best effort: only for computers on the same network segment, and phones often change theirs. It is a hint, not proof of who called." checked={f.recordMac} disabled={!admin || !lan} onChange={set('recordMac')} />
        <Alerts />
        <label htmlFor="trust">Trusted proxies</label><div className="col" style={{ gap: 4 }}><textarea id="trust" rows={2} value={f.trust} disabled={!admin} placeholder="(none)" onChange={(e) => set('trust')(e.target.value)} className="mono" style={{ maxWidth: 360 }} /><span className="muted">Only if nginx or Caddy sits in front: its address, so real caller addresses are read from X-Forwarded-For.</span></div>
        {st.mdnsError && <><span /><span className="err-text" role="alert">Network announcements are unavailable: {st.mdnsError}</span></>}
        {err && <><span /><span className="err-text" role="alert">{err}</span></>}
        {admin && <><span /><div><button className="btn primary" disabled={!dirty || busy} onClick={save}>Save</button></div></>}
      </div>
    </Block>
    <Https st={st} admin={admin} reload={load} />
    <Peers admin={admin} discover={st.settings.discover} />
  </>;
}
