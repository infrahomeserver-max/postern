import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmtBytes } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { Icon, Spinner } from '../../ui.jsx';
import { routesFromRecording, addToMock, nameFor } from './recroutes.js';

const LS = 'dh.recordUrl';
const changed = () => window.dispatchEvent(new Event('postern-public'));   // the sign in the status bar
const time = (t) => new Date(t).toLocaleTimeString([], { hour12: false });
const n = (x, one, many = one + 's') => `${x} ${x === 1 ? one : many}`;

/** Mocks → + → Record a real API: start, watch the calls come in, look through the routes and save them. */
export default function Record({ mocks, create, saveMock, toast, dlg, onClose, onSaved, active }) {
  const [st, setSt] = useState(null); const [full, setFull] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(() => { try { return localStorage.getItem(LS) || ''; } catch { return ''; } }); const [noTls, setNoTls] = useState(false);
  const load = useCallback(() => api('/record').then((s) => { setSt(s); return s; }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const on = !!st?.on;
  useEffect(() => { if (!active || !on) return undefined; load(); const t = setInterval(load, 1200); return () => clearInterval(t); }, [active, on, load]);
  const review = !!st?.active && !st.on;
  useEffect(() => { if (!review) { setFull(null); return; } api('/record?full=1').then(setFull).catch((e) => setErr(e.message)); }, [review]);
  const act = async (f) => { setBusy(true); setErr(''); try { setSt(await f()); changed(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const start = (e) => { e.preventDefault(); act(async () => { const s = await api('/record/start', { method: 'POST', body: { url, verifySsl: noTls ? false : undefined } }); try { localStorage.setItem(LS, s.target); } catch { /* private mode */ } return s; }); };
  const stop = () => act(() => api('/record/stop', { method: 'POST' })), resume = () => act(() => api('/record/resume', { method: 'POST' }));
  const discard = async () => { if (st.calls && !(await dlg.confirm('Discard this recording?', `${n(st.calls, 'recorded call')} will be gone. Nothing was saved yet.`))) return; act(async () => { await api('/record', { method: 'DELETE' }); return { active: false }; }); };
  const finish = async (how) => { await how(); await api('/record', { method: 'DELETE' }).catch(() => {}); changed(); };
  return (
    <div className="grow rec-page" data-testid="record-page">
      <div className="rec-in">
        <div><button className="btn sm ghost" data-testid="page-close" onClick={onClose}><Icon n="chevl" s={13} />Overview</button></div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}><h2 style={{ margin: 0 }} className="grow">{review ? 'Choose what to save' : 'Record a real API'}</h2>
          {on && <span className="rec-on" data-testid="rec-state" role="status"><i />Recording</span>}</div>
        {err && <div className="route-clash" role="alert" data-testid="rec-error"><Icon n="warn" s={15} /><span className="grow">{err}</span></div>}
        {!st ? !err && <Spinner /> : !st.active ? <Start {...{ url, setUrl, noTls, setNoTls, start, busy }} />
          : on ? <Live st={st} busy={busy} onStop={stop} onDiscard={discard} toast={toast} />
            : !full ? <Spinner /> : <Review rec={full} why={st.why} {...{ mocks, create, saveMock, toast, finish, onSaved, busy }} onMore={resume} onDiscard={discard} />}
      </div>
    </div>);
}

function Start({ url, setUrl, noTls, setNoTls, start, busy }) {
  return <form onSubmit={start} className="col" style={{ gap: 14 }}>
    <p className="muted" style={{ margin: 0 }}>Call the real API once through Postern and get a mock that gives the same answers, without the real system.</p>
    <label className="col" style={{ gap: 5 }}><b>Address of the real API</b>
      <input autoFocus className="mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/v1" spellCheck={false} data-testid="rec-url" data-tour="rec-url" />
      <span className="muted" style={{ fontSize: 12 }}>The part that all your calls share. The mock takes its place, so <code>…/v1/orders</code> becomes the route <code>/orders</code>.</span></label>
    <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={noTls} onChange={(e) => setNoTls(e.target.checked)} />Accept a certificate that cannot be checked <span className="muted">(test systems with their own certificate)</span></label>
    <div><button className="btn primary" disabled={busy || !url.trim()} data-testid="rec-start"><Icon n="rec" s={13} />Start recording</button></div>
    <ul className="rec-notes muted">
      <li>Your calls reach the real system. A call that creates or deletes something really does that.</li>
      <li>Passwords, tokens, keys and cookies are left out of the recording.</li>
      <li>Nothing is saved until you have looked through it. A recording you have not saved is gone when Postern closes.</li>
    </ul>
  </form>;
}

function Live({ st, busy, onStop, onDiscard, toast }) {
  const addr = location.origin + st.path; const host = st.target; const rows = [...st.entries].reverse();
  return <>
    <div className="rec-ways">
      <section className="rec-card"><b>From Requests</b><span className="muted">Send your requests as always. Every call to this address is recorded:</span><code className="ellipsis" title={host}>{host}</code>
        <div><button className="btn sm" data-testid="rec-goto" onClick={() => dispatchEvent(new CustomEvent('postern:goto', { detail: 'api' }))}><Icon n="send" s={13} />Open Requests</button></div></section>
      <section className="rec-card"><b>From your own program</b><span className="muted">Use this address there instead of the real one, only while you record:</span><code className="ellipsis" title={addr} data-testid="rec-addr">{addr}</code>
        <div><button className="btn sm" onClick={() => copyWithToast(addr, toast, 'Address copied')}><Icon n="copy" s={13} />Copy</button></div></section>
    </div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <button className="btn primary" onClick={onStop} disabled={busy} data-testid="rec-stop" data-tour="rec-stop"><Icon n="stop" s={13} />Stop and review</button>
      <button className="btn ghost" onClick={onDiscard} disabled={busy} data-testid="rec-discard">Discard</button><span className="grow" />
      <span className="muted" data-testid="rec-count">{n(st.calls, 'call')}{st.full ? ' · the recording is full, more calls are passed on but not kept' : ''}</span></div>
    <Calls rows={rows} empty="No calls yet. They show up here as you make them." />
  </>;
}
function Calls({ rows, empty }) {
  return <div className="rec-list" data-testid="rec-calls">{!rows.length ? <div className="muted" style={{ padding: 14 }}>{empty}</div> : rows.slice(0, 200).map((e) => <div key={e.id} className="rec-call" data-testid="rec-call">
    <span className="muted mono">{time(e.t)}</span><span className={'method m-' + (e.soap ? 'SOAP' : e.method)}>{e.soap ? 'SOAP' : e.method}</span>
    <span className="mono ellipsis grow" title={e.path + (e.query.length ? '?' + e.query.map(([k, v]) => `${k}=${v}`).join('&') : '')}>{e.soap ? e.soap.operation + ' ' : ''}{e.path}{e.query.length ? '?' + e.query.map(([k, v]) => `${k}=${v}`).join('&') : ''}</span>
    {e.times > 1 && <span className="muted" title="The same call with the same answer">×{e.times}</span>}
    {e.hidden > 0 && <span className="chip" title={`${n(e.hidden, 'password, token or key', 'passwords, tokens or keys')} left out of the answer`}><Icon n="lock" s={11} />{e.hidden}</span>}
    {e.skip ? <span className="chip warn ellipsis" title={e.skip}>Not kept: {e.skip}</span> : <><span className="muted">{fmtBytes(e.size)}</span><span className={'chip ' + (e.status < 400 ? 'ok' : 'warn')}>{e.status}</span></>}
  </div>)}</div>;
}

function Review({ rec, why, mocks, create, saveMock, toast, finish, onSaved, busy, onMore, onDiscard }) {
  const [swap, setSwap] = useState(true), [links, setLinks] = useState(true), [group, setGroup] = useState(true); const [keep, setKeep] = useState('status, type, state, currency'); const [keepNow, setKeepNow] = useState(keep);
  useEffect(() => { const t = setTimeout(() => setKeepNow(keep), 400); return () => clearTimeout(t); }, [keep]);
  const [target, setTarget] = useState('new'); const [name, setName] = useState(() => nameFor(rec.target)); const [off, setOff] = useState({}); const [open, setOpen] = useState(''); const [saving, setSaving] = useState(false); const lock = useRef(false);
  const { items, skipped } = useMemo(() => routesFromRecording(rec.entries, { target: rec.target, group, swap, links, keep: keepNow.split(',').map((x) => x.trim()).filter(Boolean) }), [rec, group, swap, links, keepNow]);
  const isOn = (i) => (off[i.key] === undefined ? !i.problem : !off[i.key]); const chosen = items.filter(isOn); const hasLinks = rec.entries.some((e) => e.body?.includes(rec.target) || e.body?.includes(rec.target.replaceAll('/', '\\/'))), hasIds = items.some((i) => i.route.path.includes('/:')) || !group;
  const into = mocks.find((m) => m.id === target);
  const save = async () => {
    if (lock.current) return; lock.current = true; setSaving(true);
    try {
      let id = target, rid = chosen[0].route.id, said;
      await finish(async () => {
        if (into) { const r = addToMock(into.routes, chosen.map((c) => c.route)); await saveMock({ ...into, routes: r.routes }, { immediate: true }); rid = r.routes.find((x) => x.method === chosen[0].route.method && x.path === chosen[0].route.path)?.id || rid; said = `${n(chosen.length, 'route')} saved in “${into.name}”${r.replaced ? `, ${r.replaced} of them replaced` : ''}`; }
        else { const m = await create(name.trim() || 'Recorded API', chosen.map((c) => c.route)); id = m.id; said = `“${m.name}” is ready with ${n(chosen.length, 'route')}`; }
      });
      toast(said, 'success'); onSaved(id, rid);
    } catch (e) { toast(e.message, 'error'); } finally { lock.current = false; setSaving(false); }
  };
  return <>
    {why === 'idle' && <div className="muted" data-testid="rec-idle">The recording stopped by itself after an hour without calls.</div>}
    {!items.length ? <div className="rec-card"><b>Nothing to save yet</b><span className="muted">{skipped.length ? 'The calls gave no answer that a mock can hold. The reasons are below.' : 'No call to this address was recorded.'}</span></div> : <>
      <div className="rec-card" style={{ gap: 10 }}>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={swap} onChange={(e) => setSwap(e.target.checked)} data-testid="rec-swap" /><b>Swap real values for made-up ones</b><span className="muted">Names, ids, amounts and dates change. The same value changes the same way everywhere.</span></label>
        {swap && <label className="row" style={{ gap: 8, paddingLeft: 22 }}><span className="muted" style={{ flex: 'none' }}>Except these fields</span><input className="grow mono" value={keep} onChange={(e) => setKeep(e.target.value)} placeholder="status, currency" spellCheck={false} data-testid="rec-keep" /></label>}
        {!swap && <div className="row rec-warn" role="note"><Icon n="warn" s={14} />The mock will hold the real data. Anyone who can reach the mock can read it.</div>}
        {hasIds && <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} data-testid="rec-group" /><b>One route for all records</b><span className="muted">/orders/17 and /orders/18 become /orders/:orderId with an example each.</span></label>}
        {hasLinks && <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={links} onChange={(e) => setLinks(e.target.checked)} data-testid="rec-links" /><b>Links lead to the mock</b><span className="muted">Links to {new URL(rec.target).host} inside the answers point at the mock instead.</span></label>}
      </div>
      <div className="rec-list" data-testid="rec-routes">{items.map((i) => <Item key={i.key} i={i} on={isOn(i)} setOn={(v) => setOff({ ...off, [i.key]: !v })} open={open === i.key} onOpen={() => setOpen(open === i.key ? '' : i.key)} />)}</div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6 }}><span className="muted">Save as</span><select value={target} onChange={(e) => setTarget(e.target.value)} data-testid="rec-target" style={{ maxWidth: 240 }}><option value="new">A new mock</option>{mocks.length > 0 && <optgroup label="Add to">{mocks.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>}</select></label>
        {target === 'new' ? <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Name of the new mock" data-testid="rec-name" maxLength={80} style={{ width: 220 }} /> : <span className="muted">Routes for the same address are replaced.</span>}
        <button className="btn primary" disabled={!chosen.length || saving} onClick={save} data-testid="rec-save" data-tour="rec-save">{saving ? <Spinner /> : <Icon n="check" s={13} />}Save {n(chosen.length, 'route')}</button></div>
    </>}
    <div className="row" style={{ gap: 8 }}><button className="btn" onClick={onMore} disabled={busy} data-testid="rec-more"><Icon n="rec" s={13} />Record more</button><button className="btn ghost" onClick={onDiscard} disabled={busy} data-testid="rec-discard">Discard</button></div>
    {skipped.length > 0 && <details><summary className="muted">{n(skipped.length, 'call')} not kept</summary><Calls rows={skipped} /></details>}
  </>;
}
function Item({ i, on, setOn, open, onOpen }) {
  const r = i.route; const [ex, setEx] = useState(''); const cur = (r.scenarios || []).find((s) => s.id === ex) || r; const label = (r.soapOperation ? 'SOAP ' + r.soapOperation + ' ' : r.method + ' ') + r.path;
  return <div className={'rec-item' + (on ? '' : ' off')} data-testid="rec-route">
    <div className="rec-call"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} aria-label={'Save ' + label} />
      <button type="button" className="rec-open grow" aria-expanded={open} onClick={onOpen}><span aria-hidden="true">{open ? '▾' : '▸'}</span><span className={'method m-' + (r.soapOperation ? 'SOAP' : r.method)}>{r.soapOperation ? 'SOAP' : r.method}</span><span className="mono ellipsis">{r.soapOperation ? r.soapOperation + ' ' : ''}{r.path}</span></button>
      {i.hidden > 0 && <span className="chip" title={`${n(i.hidden, 'password, token or key', 'passwords, tokens or keys')} left out`}><Icon n="lock" s={11} />{i.hidden}</span>}
      {(i.problem || i.real.length > 0) && <span className="chip warn" title={i.problem || 'These values also appear in the made-up answer: ' + i.real.join(', ')}><Icon n="warn" s={11} />{i.problem ? 'Real values' : 'Check'}</span>}
      <span className="muted">{n(i.calls, 'call')} · {n(i.answers, 'answer')}</span></div>
    {open && <div className="rec-detail">
      {i.problem && <div className="rec-warn">{i.problem}. Tick it only if the answer may be shown.</div>}
      {!i.problem && i.real.length > 0 && <div className="rec-warn">Real values that may still be in the answers: <b>{i.real.slice(0, 8).join(', ')}</b>. This can be chance, for example a common word.</div>}
      {i.left > 0 && <div className="muted">{n(i.left, 'answer')} left out: a route holds at most 20 examples.</div>}
      {r.scenarios && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{[{ id: '', name: 'Default answer', status: r.status }, ...r.scenarios].map((s) => <button key={s.id} type="button" className={'btn sm' + (ex === s.id ? ' primary' : '')} aria-pressed={ex === s.id} onClick={() => setEx(s.id)} title={s.when?.length ? 'Used when ' + s.when.map((w) => `${w.name} ${w.op === 'missing' ? 'is missing' : 'is ' + w.value}`).join(' and ') : s.id ? 'Used only when you choose it' : 'Used for every other call'}>{s.name}{s.id ? '' : ` · ${s.status}`}</button>)}</div>}
      <pre className="code" data-testid="rec-body">{cur.body ? cur.body.slice(0, 20000) + (cur.body.length > 20000 ? '\n…' : '') : '(empty)'}</pre>
    </div>}
  </div>;
}
