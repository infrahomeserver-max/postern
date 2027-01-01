import { MockNetBadge, useNet } from '../../net.jsx';
import { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from 'react';
import { api, useDocs, download, fmtDate } from '../../api.js';
import { Icon, Modal, useToast, Spinner, useSidePanel, SideResizer, SideRestore, NumBox, uiZoom, useOneMenu } from '../../ui.jsx';
import { usePanel, SectionBar, FindBox, useStep } from '../../panels.jsx';
import AddRoute from './AddRoute.jsx';
import History from './History.jsx';
import { pickFile } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { useDialogs } from '../../dialogs.jsx';
import Samples from './Samples.jsx';
import Record from './Record.jsx';
import { Sharing, OnNetwork, reachOf, reachActive, sharedUrl } from './Sharing.jsx';
import { FORMATS } from './formats.js';
import { anonymize } from './anonymize.js';
import SampleStep from './SampleStep.jsx';
import MockTabs from './MockTabs.jsx';
import { loadTabs, saveTabs, openTab, closeTab, pruneTabs } from './tabs.js';
import FieldRules from './FieldRules.jsx';
import { mockPrefs, useMockPrefs } from './mockprefs.js';
import { FaultSelect, Memory, Sequence, faultName, answerHint, canRemember } from './Behave.jsx';
import { Fold, BigText } from './ui.jsx';
import MockTree from './Tree.jsx';
import DocNotices from '../../DocNotices.jsx';
import { clashes, routeLabel, takenBy, freePath } from './clash.js';
import { exampleOf as phExample, findPlaceholders } from './placeholders.js';
import Filters from './Filters.jsx';
import { takePendingMock, takeWantedRoute } from './pending.js';
import { setPendingReq } from '../api/pending.js';

const METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const newId = () => { const b = crypto.getRandomValues(new Uint8Array(16)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const rid = () => Math.random().toString(36).slice(2, 9);
const base = (id) => `${location.origin}/mock/${id}`;

/* "{{baseUrl}}/users/{{id}}?x=1" → "/users/:id" */
export const toRoutePath = (url) => {
  let u = String(url || '').split('?')[0].replace(/^(https?:\/\/[^/]+|\{\{[^}]+\}\})/, '').replace(/\{\{\s*([\w.-]+)\s*\}\}/g, ':$1');
  return u.startsWith('/') ? u : '/' + u;
};

export function routesFromCollection(col) {
  const out = [];
  const walk = (items) => items.forEach(it => {
    if (it.type === 'folder') return walk(it.items);
    const exs = it.examples?.length ? it.examples : [null];
    if (it.ws) return;
    exs.slice(0, 3).forEach((ex, i) => out.push({
      id: rid(), enabled: true, method: it.soap ? 'POST' : it.method, path: it.soap ? '/' : toRoutePath(it.url), name: it.name + (ex && exs.length > 1 ? ` (${ex.name || ex.status})` : ''),
      ...(it.soap ? { soapOperation: it.soap.operation || it.name, soapAction: it.soap.action || '' } : {}),
      status: ex?.status || 200, headers: ex?.headers?.length ? ex.headers : [{ key: 'Content-Type', value: it.soap ? (it.soap.version === '1.2' ? 'application/soap+xml; charset=utf-8' : 'text/xml; charset=utf-8') : 'application/json', enabled: true }], body: ex?.body ?? (it.soap ? '<?xml version="1.0"?>\n<soapenv:Envelope xmlns:soapenv="' + (it.soap.version === '1.2' ? 'http://www.w3.org/2003/05/soap-envelope' : 'http://schemas.xmlsoap.org/soap/envelope/') + '">\n   <soapenv:Body>\n      \n   </soapenv:Body>\n</soapenv:Envelope>' : '{\n  "ok": true\n}'), delay: 0, skipDup: i > 0,
    }));
  });
  walk(col.items);
  // later duplicates of the same method+path are kept but placed after the first (first match wins)
  return out.map(({ skipDup, ...r }) => r);
}

function Logs({ mock, active, p }) { const show = !p.isMin;
  const [logs, setLogs] = useState(null); const [open, setOpen] = useState(null); const have = useRef([]); const [max, setMax] = useState(mockPrefs().logMax); const [find, setFind] = useState(''); const [room, setRoom] = useState(200);
  const load = useCallback(async function load(all) { // only what is new is fetched; everything again when the numbers do not add up (cleared elsewhere, Postern restarted)
    try { const old = all === true ? [] : have.current; const r = await api(`/mocks/${mock.id}/logs?after=${old[0]?.n || 0}`); const next = [...r.items, ...old].slice(0, r.count); if (old.length && (next.length !== r.count || (!r.items.length && r.count < old.length))) { await load(true); return; } setMax(r.max); if (r.items.length || next.length !== old.length || !old.length) { have.current = next; setLogs(next); } } catch { if (!have.current.length) setLogs([]); }
  }, [mock.id]);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean); const hits = !words.length ? logs || [] : (logs || []).filter((l) => { const t = `${l.method} ${l.path} ${l.status} ${l.scenario || ''} ${l.fault ? faultName(l.fault) : ''} ${l.caller || ''} ${l.ip || ''} ${l.body || ''}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  const [at, step] = useStep(find, hits.length); const list = useRef();
  useEffect(() => { if (!find.trim()) return; if (at >= room) setRoom(at + 50); const t = setTimeout(() => list.current?.querySelector('.hit-now')?.scrollIntoView({ block: 'nearest' }), 20); return () => clearTimeout(t); }, [at, find]); // eslint-disable-line
  useEffect(() => { have.current = []; setLogs(null); setOpen(null); setRoom(200); load(true); if (!active) return; const t = setInterval(load, 2000); return () => clearInterval(t); }, [load, active]);
  return (
    <div className="col" style={{ minHeight: 0, flex: 1 }}>
      <SectionBar title="Request log" p={p} testid="log-bar" tour="mock-log" info={<span className="muted" title="Change the length in Settings → Mock sharing" data-testid="log-size">live · last {max.toLocaleString()}</span>}>
        {logs?.length > 0 && <FindBox value={find} onChange={(v) => { setFind(v); setOpen(null); }} at={at} count={hits.length} go={step} label="Find in the log" testid="log-find" />}
        <button type="button" className="btn sm" disabled={!logs?.length} onClick={() => api(`/mocks/${mock.id}/logs`, { method: 'DELETE' }).then(() => load(true))}>Clear</button>
      </SectionBar>
      {show && <div ref={list} style={{ overflow: 'auto', flex: 1 }} tabIndex={0} role="region" aria-label="Request log">
        {logs === null ? <div className="empty"><Spinner /></div> : !logs.length ? <div className="empty"><div>No requests yet.<br />Call <span className="mono">{base(mock.id)}/…</span> from anywhere.</div></div> : !hits.length ? <div className="empty"><div>No call in the log has these words.</div></div> : hits.slice(0, room).map((l, i) => (
          <div key={l.n} className={words.length && i === at ? 'hit-now' : undefined} style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="tree-item" onClick={() => setOpen(open === l.n ? null : l.n)} style={{ borderRadius: 0 }}>
              <span className="muted mono" style={{ fontSize: 11, width: 62 }}>{new Date(l.t).toLocaleTimeString([], { hour12: false })}</span>
              <span className={'method m-' + l.method}>{l.method}</span><span className="grow ellipsis mono" style={{ fontSize: 12 }}>{l.path}</span>
              <span className={'chip ' + (l.matched ? (l.status < 400 && !l.fault ? 'ok' : 'warn') : 'err')} style={{ padding: '0 6px' }}>{['drop', 'hang', 'garbage'].includes(l.fault) ? 'no answer' : l.status}</span>{l.scenario && l.scenario !== faultName(l.fault) && <span className="chip" style={{ padding: '0 6px' }} title="Scenario used for this call">{l.scenario}</span>}{l.fault && l.fault !== '' && <span className="chip warn" style={{ padding: '0 6px' }} title="Simulated fault">{faultName(l.fault).toLowerCase()}</span>}<span className="muted ellipsis" style={{ fontSize: 11, maxWidth: 110 }} title={(l.verified ? 'Key: ' + l.caller : l.caller ? 'Self-declared: ' + l.caller : l.ip) + (l.ip && l.caller ? ' · ' + l.ip : '') + (l.mac ? ' · device ' + l.mac : '')}>{l.caller || l.ip}</span>{l.mac && <span className="muted mono" style={{ fontSize: 11 }} title="Device (MAC) address, best effort">{l.mac}</span>}<span className="muted" style={{ fontSize: 11, width: 44, textAlign: 'right' }}>{l.ms} ms</span>
            </div>
            {open === l.n && <div style={{ padding: '4px 12px 10px', background: 'var(--panel2)' }}>
              {!l.matched && <div className="chip err" style={{ marginBottom: 6 }}>No route matched</div>}
              <pre className="code" style={{ padding: 0, fontSize: 11.5 }}>{Object.entries(l.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}{l.body ? '\n\n' + l.body : ''}</pre>
              {l.jwt && <div style={{ marginTop: 8 }} data-testid="log-jwt"><div className="row" style={{ gap: 6, marginBottom: 4 }}><b style={{ fontSize: 12 }}>Bearer token (decoded)</b><span className="chip" style={{ padding: '0 6px' }} title="Postern only reads the token. It does not check the signature.">signature not checked</span>{l.jwt.valid === false && <span className="chip err" style={{ padding: '0 6px' }}>not a readable JWT</span>}{l.jwt.expired === true && <span className="chip err" style={{ padding: '0 6px' }}>expired</span>}{l.jwt.expired === false && <span className="chip ok" style={{ padding: '0 6px' }}>not expired</span>}{l.jwt.notYetValid && <span className="chip warn" style={{ padding: '0 6px' }}>not valid yet</span>}</div>
                {l.jwt.valid !== false && <pre className="code" style={{ padding: 0, fontSize: 11.5 }}>{JSON.stringify({ header: l.jwt.header, claims: l.jwt.claims }, null, 2)}</pre>}</div>}</div>}
          </div>))}
        {hits.length > room && <button type="button" className="btn sm ghost" style={{ margin: 10 }} onClick={() => setRoom(room + 300)}>Show more ({(hits.length - room).toLocaleString()})</button>}
      </div>}
    </div>
  );
}

/** The "No data" answer for a generated template: the same document without its records. */
export const emptyFromTemplate = (body) => String(body).replace(/\{\{#each records\}\}[\s\S]*?\{\{\/each\}\}/g, '').replace(/\{\{page\.(total|count|pages|number)\}\}/g, '0');
const STD_FAIL = [['Not found', 404, '{"error":"Not found"}'], ['Too many requests', 429, '{"error":"Too many requests"}'], ['Server error', 500, '{"error":"Internal server error"}'], ['Unavailable', 503, '{"error":"Service unavailable"}']];
const WHEN_OPS = [['equals', 'is'], ['not', 'is not'], ['contains', 'contains'], ['exists', 'is present'], ['missing', 'is missing']];
const WHEN_SRC = [['query', 'Query'], ['header', 'Header'], ['body', 'JSON body'], ['xml', 'XML tag'], ['param', 'Path param']];
/** One route: its own answer is the default ("Data"); extra scenarios answer failures, empty reports or specific requests. */
const SaveInd = ({ st, msg }) => <span className={'saveind ' + (st === 'offline' ? 'error' : st || 'saved')} data-testid="save-state" role="status" title={st === 'error' ? 'The server refused the last change: ' + msg : st === 'offline' ? 'Your changes are kept and sent again by themselves. ' + (msg || '') : 'Every change is saved by itself'}>{st === 'saving' ? 'Saving…' : st === 'error' ? 'Not saved' : st === 'offline' ? 'Retrying…' : 'Saved ✓'}</span>;
/** Insert placeholder: every placeholder with an example, put where the cursor is in the body. */
function InsertMenu({ onPick }) {
  const [q, setQ] = useState(''); const groups = useMemo(() => findPlaceholders(q).map((g) => ({ ...g, items: g.items.map((p) => ({ ...p, eg: phExample(p) })) })), [q]);
  const pick = (p) => { onPick(p.token); dispatchEvent(new CustomEvent('postern:open-pop', { detail: 'close' })); };
  return <div data-testid="insert-list" className="ph-menu">
    <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. date" aria-label="Search placeholders" onKeyDown={(e) => { if (e.key === 'Enter' && groups[0]) pick(groups[0].items[0]); }} />
    {groups.map((g) => <div key={g.group}><div className="ph-group">{g.group}</div>
      {g.items.map((p) => <button key={p.label} type="button" role="menuitem" className="ph-item" data-testid="insert-item" onClick={() => pick(p)}><b>{p.label}</b><span className="muted ellipsis" title={p.eg}>{p.eg}</span><code className="ellipsis" title={p.token}>{p.token.replace(/\n/g, ' ')}</code></button>)}</div>)}
    {!groups.length && <div className="muted" style={{ padding: 10 }}>No match.</div>}
  </div>;
}
const exampleOf = (p) => String(p || '/').replace(/:(\w+)/g, '1').replace('*', 'x');
/** The request that calls a route, for a new tab in Requests. */
function routeRequest(route, mock, base) {
  const soap = !!(route.soapOperation || route.soapAction); const root = String(base || '').replace(/\/$/, '');
  return { name: route.name || mock.name + ' ' + route.path, method: soap ? 'POST' : route.method === 'ANY' ? 'GET' : route.method, url: soap ? root : root + (String(route.path || '').startsWith('/') ? '' : '/') + exampleOf(route.path), headers: mock.requireKey ? [{ key: 'X-Mock-Key', value: mock.key, enabled: true }] : [] };
}
function RouteCopy({ route, mock, base, copy }) {
  const soap = !!(route.soapOperation || route.soapAction); const root = String(base || '').replace(/\/$/, '');
  const addr = soap ? root : root + (String(route.path || '').startsWith('/') ? '' : '/') + exampleOf(route.path);
  const verb = soap ? 'POST' : route.method === 'ANY' ? 'GET' : route.method;
  const curl = `curl ${verb === 'GET' ? '' : `-X ${verb} `}${mock.requireKey ? `-H 'X-Mock-Key: ${mock.key}' ` : ''}${soap ? `-H 'Content-Type: text/xml' ${route.soapAction ? `-H 'SOAPAction: ${route.soapAction}' ` : ''}-d '<Envelope><Body><${route.soapOperation || 'Operation'}/></Body></Envelope>' ` : ''}'${addr}'`;
  const mockUrl = mock.publicPath ? 'mock://' + mock.publicPath + (soap ? '' : exampleOf(route.path)) : '';
  const open = () => { setPendingReq(routeRequest(route, mock, base)); dispatchEvent(new CustomEvent('postern:goto', { detail: 'api' })); };
  return <>
    <button role="menuitem" className="mi" data-testid="copy-route-url" onClick={() => copy(addr, 'Route address copied')}><Icon n="copy" s={13} /><span className="grow"><span style={{ display: 'block' }}>Full address</span><span className="muted mono ellipsis" style={{ fontSize: 11, display: 'block', maxWidth: 300 }}>{addr}</span></span></button>
    <button role="menuitem" className="mi" data-testid="copy-route-curl" onClick={() => copy(curl, 'cURL copied')}><Icon n="copy" s={13} /><span className="grow"><span style={{ display: 'block' }}>As a cURL command</span><span className="muted" style={{ fontSize: 11 }}>for a terminal on any machine that can reach it</span></span></button>
    {mockUrl && <button role="menuitem" className="mi" data-testid="copy-route-mock" onClick={() => copy(mockUrl, 'mock:// address copied')}><Icon n="copy" s={13} /><span className="grow"><span style={{ display: 'block' }}>As a mock:// address</span><span className="muted" style={{ fontSize: 11 }}>for a Postern request: finds the right machine</span></span></button>}
    <button role="menuitem" className="mi" data-testid="open-in-requests" onClick={open}><Icon n="send" s={13} /><span className="grow"><span style={{ display: 'block' }}>Open in Requests</span><span className="muted" style={{ fontSize: 11 }}>a new request tab, ready to send</span></span></button>
  </>;
}
const places = new Map();   // where you were in each open route (scroll position, chosen example), so switching tabs does not lose it
function RouteEditor({ route, onChange, onDelete, mock, base, copy, onRebuild, clash, hides, onGo, onReplaced }) {
  const area = useRef(null);
  const scs = route.scenarios || []; const place = places.get(route.id) || {}; const [view, setView] = useState(place.view || ''); const pageRef = useRef(null);
  useLayoutEffect(() => { if (pageRef.current && place.top) pageRef.current.scrollTop = place.top; }, []); // eslint-disable-line
  useEffect(() => { places.set(route.id, { ...places.get(route.id), view }); }, [view, route.id]);
  const sc = scs.find((x) => x.id === view); const cur = sc || route;
  useEffect(() => { if (view && !scs.some((x) => x.id === view)) setView(''); }, [route.id, scs.length]); // eslint-disable-line
  const set = (p) => onChange({ ...route, ...p });
  const setCur = (p) => (sc ? set({ scenarios: scs.map((x) => (x.id === sc.id ? { ...x, ...p } : x)) }) : set(p));
  const hs = cur.headers || [];
  const active = route.activeScenario || '';
  const addSc = (name, status, body, extra = {}) => { const base = name; let n = base, i = 2; while (scs.some((x) => x.name.toLowerCase() === n.toLowerCase())) n = `${base} ${i++}`; const id = rid(); set({ scenarios: [...scs, { id, name: n, status, headers: route.headers || [], body, delay: 0, when: [], ...extra }] }); setView(id); };
  const addFailures = () => { const have = new Set(scs.map((x) => x.name.toLowerCase())); const add = STD_FAIL.filter(([n]) => !have.has(n.toLowerCase())).map(([name, status, body]) => ({ id: rid(), name, status, headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], body, delay: 0, when: [] })); if (add.length) set({ scenarios: [...scs, ...add] }); };
  const addFaults = () => { const have = new Set(scs.map((x) => x.name.toLowerCase())); const add = ['drop', 'cut', 'slow', 'hang'].map((f) => ({ id: rid(), name: faultName(f), status: 200, headers: route.headers || [], body: f === 'drop' || f === 'hang' ? '' : route.body || '', delay: 0, when: [], fault: f })).filter((x) => !have.has(x.name.toLowerCase())); if (add.length) set({ scenarios: [...scs, ...add].slice(0, 20) }); };
  const delSc = () => { set({ scenarios: scs.filter((x) => x.id !== sc.id), activeScenario: active === sc.name ? '' : active }); setView(''); };
  const emptyXml = () => { // same document, with the repeating records taken out: XML keeps its wrapper tags, JSON gets empty lists
    const src = route.body || ''; let body = src;
    try {
      if (/^\s*</.test(src)) {
        const decl = /^\s*<\?xml[^>]*\?>\s*/.exec(src)?.[0] || ''; const dom = new DOMParser().parseFromString(src, 'application/xml');
        if (!dom.querySelector('parsererror')) { let n = dom.documentElement; for (;;) { const kids = [...n.children]; if (kids.length === 1 && kids[0].children.length) n = kids[0]; else break; } while (n.firstChild) n.removeChild(n.firstChild); body = decl + new XMLSerializer().serializeToString(dom.documentElement); }
      } else if (/^\s*[{[]/.test(src)) { const v = JSON.parse(src); const walk = (o) => { if (Array.isArray(o)) return []; if (o && typeof o === 'object') { for (const k of Object.keys(o)) { if (Array.isArray(o[k])) { o[k] = []; return o; } } for (const k of Object.keys(o)) walk(o[k]); } return o; }; body = JSON.stringify(Array.isArray(v) ? [] : walk(v), null, 2); }
    } catch { /* keep the copy as is */ }
    addSc('No data', 200, body, { empty: true, headers: route.headers || [] });
  };
  // a whole body was replaced at once (not typed): offer the way back
  const replaceBody = (v, said) => { const before = route; setCur({ body: v }); onReplaced?.(before, said); };
  const insert = (token) => {
    const el = area.current; const body = cur.body || '';
    if (!el) { copy(token, 'Copied. This body is too large to insert into: choose “Edit anyway”, then paste.'); return; }
    const a = el.selectionStart ?? body.length, b = el.selectionEnd ?? a; const top = el.scrollTop; setCur({ body: body.slice(0, a) + token + body.slice(b) });
    setTimeout(() => { const t = area.current; if (!t) return; t.focus({ preventScroll: true }); t.setSelectionRange(a, a + token.length); t.scrollTop = top; }, 30);
  };
  const [rulesOpen, setRulesOpen] = useState(false); const [filtersOpen, setFiltersOpen] = useState(false);
  const dflt = useMockPrefs(); const pg = route.paging || { enabled: false, style: 'offset', total: dflt.total ?? 100, size: dflt.size ?? 100 };
  const setPg = (p) => set({ paging: { ...pg, ...p } });
  const when = sc?.when || [];
  const setWhen = (i, p) => setCur({ when: when.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  return (
    <div className="col" ref={pageRef} onScroll={(e) => places.set(route.id, { ...places.get(route.id), top: e.currentTarget.scrollTop })} style={{ gap: 10, padding: 14, overflow: 'auto', flex: 1 }}>
      <input value={route.name || ''} onChange={(e) => set({ name: e.target.value })} placeholder="Name (optional): shown in the list on the left" aria-label="Route name" data-testid="route-name" style={{ fontWeight: 600 }} />
      <div className="row route-line"><select value={route.method} onChange={(e) => set({ method: e.target.value })} className={'m-' + route.method} style={{ fontWeight: 700, width: 100 }} aria-label="Route method">{METHODS.map(m => <option key={m}>{m}</option>)}</select>
        <input className="grow mono" value={route.path} onChange={(e) => set({ path: e.target.value })} placeholder="/users/:id   or   /files/*" aria-label="Route path" />
        <label className="row" title="Status code"><span className="muted">Status</span><NumBox min={100} max={599} value={cur.status} onChange={(status) => setCur({ status })} style={{ width: 74 }} aria-label="Status" /></label>
        <label className="row" title="Delay before responding (max 10 s)"><span className="muted">Delay ms</span><NumBox min={0} max={10000} empty={0} value={cur.delay || 0} onChange={(delay) => setCur({ delay })} style={{ width: 80 }} aria-label="Delay" /></label>
        <FaultSelect value={cur.fault} onChange={(fault) => setCur({ fault })} />
        <Pop sq float name="route-copy" caret={false} icon="copy" right tour="mock-copy" title="Copy the address of this route: full address, cURL, mock:// or open it in Requests"><RouteCopy route={route} mock={mock} base={base} copy={copy} /></Pop><button className="btn sq" data-testid="route-delete" onClick={onDelete} title="Delete this route" aria-label="Delete route"><Icon n="trash" s={15} /></button></div>
      {clash && <div className="route-clash" role="alert" data-testid="route-clash"><Icon n="warn" s={15} /><span className="grow">This route never answers: {routeLabel(clash)}{clash.name ? ` (${clash.method} ${clash.path})` : ''} stands above it and takes every call to it. Change the path or method, or drag this route above it in the list.</span><button className="btn sm" onClick={() => onGo(clash.id)}>Show that route</button></div>}
      {!clash && hides && <div className="route-clash soft" role="status" data-testid="route-double"><Icon n="warn" s={15} /><span className="grow">Another route below has the same address. Only this one answers. For more than one answer, use the examples of this route.</span><button className="btn sm" onClick={() => onGo(hides.id)}>Show it</button></div>}
      {route.store?.enabled && canRemember(route) && !route.echo && <div className="route-clash soft" role="status" data-testid="memory-on"><Icon n="server" s={15} /><span className="grow"><b>Memory is on.</b> This route takes GET, POST, PUT, PATCH and DELETE for {route.path} and for one record below it.</span></div>}
      {route.echo && <div className="route-clash soft" role="status" data-testid="echo-on"><Icon n="code" s={15} /><span className="grow"><b>Echo is on.</b> Every call gets its own request back. Your response body is kept below and answers again when you turn Echo off.</span><button className="btn sm" data-testid="echo-off" onClick={() => set({ echo: false })}>Turn off</button></div>}
      <Fold id="examples" title="Example responses" hint={`${scs.length + 1} answer${scs.length ? "s" : ""} · the dot marks the one that answers calls`}>
      <div className="scn" data-tour="mock-scenarios" data-testid="scenarios">
        <div className="scn-list">
          {[{ id: '', name: 'Data', status: route.status, def: true }, ...scs].map((x) => { const isActive = x.def ? !active || !scs.some((y) => y.name === active) : x.name === active; return (
            <div key={x.id || 'default'} className={'scn-item' + (view === x.id ? ' sel' : '')} onClick={() => setView(x.id)} role="button" tabIndex={0} aria-label={'Example ' + x.name} onKeyDown={(e) => e.key === 'Enter' && setView(x.id)}>
              <input type="radio" name={'act-' + route.id} checked={isActive} onChange={() => set({ activeScenario: x.def ? '' : x.name })} onClick={(e) => e.stopPropagation()} aria-label={'Make ' + x.name + ' active'} title="Active: answers calls by default" />
              <span className="grow ellipsis">{x.name}{x.def && <span className="muted"> (default)</span>}{x.when?.length ? <span className="muted"> · when {x.when.length}</span> : ''}</span>
              <span className="muted">{answerHint(x.def ? { status: route.status, fault: route.fault } : x)}{x.empty ? ' · empty' : ''}</span></div>); })}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button data-tour="mock-add-scenario" className="btn sm" onClick={() => addSc('Example', 200, route.body || '')}><Icon n="plus" s={12} />Add example</button>
          <button data-tour="mock-add-nodata" className="btn sm" onClick={emptyXml} title="Copies the response as an empty report: the same root element, nothing inside">Add “No data”</button>
          <button data-tour="mock-add-failures" className="btn sm" onClick={addFailures} title="Adds 404, 429, 500 and 503 answers">Add common errors</button>
          <button className="btn sm" data-testid="add-faults" onClick={addFaults} title="Adds answers with a bad connection: dropped, cut off, very slow, never answering">Add faults</button>
        </div>
        {sc && <div className="col" style={{ gap: 6, borderLeft: '2px solid var(--line)', paddingLeft: 10 }}>
          <div className="row"><input className="grow" value={sc.name} onChange={(e) => setCur({ name: e.target.value })} aria-label="Example name" maxLength={60} />
            <label className="row" style={{ gap: 4 }} title="Used when paging runs past the last record"><input type="checkbox" checked={!!sc.empty} onChange={(e) => setCur({ empty: e.target.checked })} />Empty result</label>
            <button className="btn sm ghost" onClick={delSc} aria-label="Delete example"><Icon n="trash" s={12} />Delete</button></div>
          <div className="muted" style={{ fontSize: 12 }}>Use this example automatically when <b>all</b> of these are true (leave empty to use it only when chosen)</div>
          {when.map((c, i) => <div key={i} className="row" style={{ gap: 6 }}>
            <select value={c.src} onChange={(e) => setWhen(i, { src: e.target.value })} aria-label="Condition source">{WHEN_SRC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <input className="grow mono" value={c.name} onChange={(e) => setWhen(i, { name: e.target.value })} placeholder={c.src === 'xml' ? 'Worker_ID' : c.src === 'body' ? 'user.id' : 'name'} aria-label="Condition name" spellCheck={false} />
            <select value={c.op} onChange={(e) => setWhen(i, { op: e.target.value })} aria-label="Condition operator">{WHEN_OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            {c.op !== 'exists' && c.op !== 'missing' && <input className="grow mono" value={c.value} onChange={(e) => setWhen(i, { value: e.target.value })} placeholder="value" aria-label="Condition value" spellCheck={false} />}
            <button className="icon-btn" onClick={() => setCur({ when: when.filter((_, j) => j !== i) })} aria-label="Remove condition"><Icon n="x" s={12} /></button></div>)}
          <div><button className="btn sm ghost" onClick={() => setCur({ when: [...when, { src: 'query', name: '', op: 'equals', value: '' }] })}><Icon n="plus" s={12} />Add condition</button></div>
        </div>}
        <Sequence mock={mock} route={route} set={set} onAddFaults={addFaults} />
        <div className="muted" style={{ fontSize: 11.5 }}>Pick one per call: <code>?mockExample={encodeURIComponent((scs[0]?.name || 'Server error'))}</code> or header <code>X-Mock-Example</code>. Also <code>?mockStatus=503</code> and <code>?mockDelay=2000</code> for any call.</div>
      </div>
      </Fold>

      <Fold id="memory" title="Memory" hint={route.store?.enabled && canRemember(route) ? 'on: records are remembered' : 'off'} defaultOpen={false}><Memory mock={mock} route={route} set={set} /></Fold>

      <Fold id="headers" title="Response headers" hint={hs.length ? `${hs.length} set` : 'none'} defaultOpen={false}>
      <table className="kv"><tbody>
        {[...hs, { key: '', value: '' }].map((h, i) => <tr key={i}><td><input placeholder="Header" value={h.key} onChange={(e) => { const n = [...hs]; n[i] = { ...(n[i] || { enabled: true }), key: e.target.value, value: n[i]?.value || '' }; setCur({ headers: n }); }} /></td>
          <td><input placeholder="Value" value={h.value} onChange={(e) => { const n = [...hs]; n[i] = { ...(n[i] || { enabled: true, key: '' }), value: e.target.value }; setCur({ headers: n.filter(x => x.key || x.value) }); }} /></td>
          <td className="del">{h.key && <button className="icon-btn" onClick={() => setCur({ headers: hs.filter((_, j) => j !== i) })}><Icon n="x" s={12} /></button>}</td></tr>)}</tbody></table>
      </Fold>
      <Fold id="body" title="Response body" hint={sc ? 'of this example' : 'a template: placeholders fill in fresh values on every call'}>
        <div className="fold-tools" data-testid="body-tools" role="toolbar" aria-label="Body tools">
          <Pop name="insert-ph" label="Insert placeholder" icon="plus" sm float keepOpen panel title="Put a value that changes on every call where the cursor is"><InsertMenu onPick={insert} /></Pop>
          <button className="btn sm" data-testid="field-rules-btn" title="See and change what each field becomes and how often it repeats. Check a real response." onClick={() => setRulesOpen(true)}><Icon n="shield" s={13} />Field rules</button>
          <button className="btn sm" data-testid="filters-btn" title="Make the answer depend on the request: only some values, put the value in the answer, dates inside a requested range" onClick={() => setFiltersOpen(true)}><Icon n="search" s={13} />Request filters{route.filters?.length ? ` · ${route.filters.length}` : ''}</button>
          <button className={'btn sm' + (route.echo ? ' primary' : '')} data-testid="echo-body" aria-pressed={!!route.echo} title="For testing: answer with the whole request as JSON (method, path, query, headers including Authorization, body and the decoded bearer token). Your body is kept." onClick={() => set({ echo: !route.echo })}><Icon n="code" s={13} />Echo the request: {route.echo ? 'on' : 'off'}</button>
          {onRebuild && <button className="btn sm" data-testid="rebuild-sample" title="Fill this route’s body again from a sample response. The route’s name, path, status and examples stay as they are." onClick={onRebuild}><Icon n="file" s={13} />Rebuild from a sample…</button>}
        </div>
        <BigText areaRef={area} value={cur.body || ''} onChange={(v, how) => (how && (cur.body || '').trim() ? replaceBody(v, how === 'clear' ? 'Body cleared' : how === 'format' ? 'Body formatted' : 'Body replaced') : setCur({ body: v }))} label="Response body" className="grow mono" minHeight={200} />
      </Fold>

      <Fold id="advanced" title="Advanced" hint={[pg.enabled&&"paging on",(route.soapOperation||route.soapAction)&&"SOAP match"].filter(Boolean).join(" · ")||"paging, SOAP match"} defaultOpen={!!(pg.enabled || route.soapOperation || route.soapAction)} testid="advanced">
      <div className="row"><span className="muted" title="Match SOAP requests by the operation element inside Body and/or the SOAPAction header">SOAP match</span>
        <input className="grow mono" value={route.soapOperation || ''} onChange={(e) => set({ soapOperation: e.target.value })} placeholder="operation, e.g. GetUser (optional)" aria-label="SOAP operation" spellCheck={false} />
        <input className="grow mono" value={route.soapAction || ''} onChange={(e) => set({ soapAction: e.target.value })} placeholder="SOAPAction (optional)" aria-label="SOAPAction match" spellCheck={false} /></div>

      <div className="scn" data-tour="mock-paging" data-testid="paging">
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={!!pg.enabled} onChange={(e) => setPg({ enabled: e.target.checked })} /><b style={{ fontWeight: 600 }}>Paging</b><span className="muted">Repeat part of the body for each record, a page at a time</span></label>
        {pg.enabled && <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <label className="row" style={{ gap: 4 }}><span className="muted">Style</span><select value={pg.style} onChange={(e) => setPg({ style: e.target.value })} aria-label="Paging style"><option value="offset">Offset and limit</option><option value="page">Page number</option></select></label>
            <label className="row" style={{ gap: 4 }}><span className="muted">Total records</span><NumBox min={0} max={100000} value={pg.total} onChange={(total) => setPg({ total })} style={{ width: 90 }} aria-label="Total records" /></label>
            <label className="row" style={{ gap: 4 }}><span className="muted">Default page size</span><NumBox min={1} max={10000} value={pg.size} onChange={(size) => setPg({ size })} style={{ width: 80 }} aria-label="Default page size" /></label></div>
          <div className="muted" style={{ fontSize: 12 }}>Callers send <code>{pg.style === 'page' ? '?page=2&pageSize=100' : '?offset=100&limit=100'}</code>. In the body, wrap one record in <code>{'{{#each records}} … {{/each}}'}</code>; inside it <code>{'{{@n}}'}</code> is the record number. Also <code>{'{{page.total}} {{page.count}} {{page.hasMore}} {{page.number}} {{page.nextOffset}}'}</code>. Past the last record the scenario marked “Empty result” answers.</div>
          <div className="muted mono" style={{ fontSize: 12 }}>{[0, 1, 2, 3].map((i) => { const size = Math.max(1, pg.size); const off = pg.style === 'page' ? i * size : i * size; const n = Math.max(0, Math.min(size, pg.total - off)); return (pg.style === 'page' ? `?page=${i + 1}` : `?offset=${off}&limit=${size}`) + ' → ' + (n ? n + ' records' : 'empty'); }).join('   ·   ')}</div>
        </>}
      </div>
      </Fold>
      {filtersOpen && <Filters route={route} mock={mock} onChange={set} onClose={() => setFiltersOpen(false)} />}
      {rulesOpen && <FieldRules route={route} body={cur.body || ''} onBody={(b) => replaceBody(b, 'Field rule changed')} onChange={set} onClose={() => setRulesOpen(false)} />}
    </div>
  );
}

export function routesFromWsdl(ep) {
  const ct = ep.version === '1.2' ? 'application/soap+xml; charset=utf-8' : 'text/xml; charset=utf-8';
  return ep.operations.map(op => ({ id: rid(), enabled: true, method: 'POST', path: '/', name: op.name, soapOperation: op.name, soapAction: op.action, status: 200, headers: [{ key: 'Content-Type', value: ct, enabled: true }], body: op.responseEnvelope || '', delay: 0 }));
}

function FromWsdl({ onClose, onCreate }) {
  const [url, setUrl] = useState(''); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [model, setModel] = useState(null); const [ei, setEi] = useState(0); const raw = useRef('');
  const parse = async (src, base = '') => {
    setBusy(true); setErr('');
    try { const { parseWsdl } = await import('../api/wsdl.js'); const { fetchViaProxy } = await import('../api/convert.js'); const m = await parseWsdl(src, { baseUrl: base, fetchText: fetchViaProxy }); setModel(m); setEi(0); raw.current = src.length <= 2 * 1024 * 1024 && !/<(?:[\w.-]+:)?(?:import|include)\b[^>]*\b(?:schemaLocation|location)\s*=/i.test(src) ? src : ''; }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const fromUrl = async () => { setBusy(true); setErr(''); try { const { fetchViaProxy } = await import('../api/convert.js'); const t = await fetchViaProxy(url.trim()); await parse(t, url.trim()); } catch (e) { setErr('Couldn’t download that URL: ' + e.message); setBusy(false); } };
  return (
    <Modal title="Create SOAP mock from a WSDL" onClose={onClose} footer={model ? <><button className="btn" onClick={() => setModel(null)}>Back</button><button className="btn primary" onClick={() => onCreate(model, model.endpoints[ei], raw.current)}>Create mock</button></> : <button className="btn" onClick={onClose}>Cancel</button>}>
      {!model ? <>
        <p className="muted" style={{ marginTop: 0 }}>Every operation becomes a route with a sample answer.</p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (url.trim()) fromUrl(); }}><input className="grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/service?wsdl" aria-label="WSDL URL" spellCheck={false} /><button className="btn primary" disabled={!url.trim() || busy}>{busy ? <Spinner /> : 'Load'}</button></form>
        <div className="muted" style={{ margin: '10px 0 6px' }}>…or <button className="btn sm" onClick={async () => { const f = await pickFile('.wsdl,.xml'); if (f) parse(await f.text()); }}>choose a .wsdl file</button> or paste it</div>
        <BigText value={text} onChange={setText} minHeight={110} noFile label="WSDL text" placeholder="<wsdl:definitions …>" style={{ height: 110 }} />
        <button className="btn" style={{ marginTop: 8 }} disabled={!text.trim() || busy} onClick={() => parse(text)}>Parse pasted WSDL</button>
        {err && <div className="err-text" role="alert" style={{ marginTop: 8 }}>{err}</div>}</>
      : <>
        <div style={{ marginBottom: 8 }}><b>{model.title}</b> <span className="muted">— {model.endpoints.length} endpoint(s)</span></div>
        <select value={ei} onChange={(e) => setEi(+e.target.value)} style={{ width: '100%', marginBottom: 8 }} aria-label="Endpoint">{model.endpoints.map((e, i) => <option key={i} value={i}>{e.service} · {e.port} (SOAP {e.version}) — {e.operations.length} operations</option>)}</select>
        <div className="muted">{model.endpoints[ei].operations.map(o => o.name).join(', ')}</div>
        {model.warnings.length > 0 && <div className="chip warn" style={{ marginTop: 8, display: 'block', whiteSpace: 'normal' }}>{model.warnings[0]}</div>}</>}
    </Modal>
  );
}


/* Preview: generated mock next to the original sample, with search and changed-line marks */
const normLines = (t, xml) => (xml ? t.replace(/<!--[\s\S]*?-->/g, '') : t).split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
function Preview({ res, original }) {
  const toast = useToast();
  const [mode, setMode] = useState('mock'); const [q, setQ] = useState(''); const [at, setAt] = useState(0);
  const xml = res.kind === 'xml';
  const mock = useMemo(() => normLines(res.output, xml), [res]);
  const orig = useMemo(() => { let t = original; if (res.kind === 'json') { try { t = JSON.stringify(JSON.parse(original), null, 2); } catch { /* raw */ } } return normLines(t, xml); }, [original, res]);
  const aligned = mock.length === orig.length;
  const needle = q.trim().toLowerCase();
  const hits = useMemo(() => { if (!needle) return []; const h = []; [['m', mock], ['o', orig]].forEach(([side, ls]) => { if (side === 'o' && mode === 'mock') return; ls.forEach((l, i) => { if (l.toLowerCase().includes(needle)) h.push(side + i); }); }); return h; }, [needle, mock, orig, mode]);
  useEffect(() => { setAt(0); }, [needle, mode]);
  const cur = hits[at]; const box = useRef();
  useEffect(() => { if (cur) box.current?.querySelector('[data-hit="' + cur + '"]')?.scrollIntoView({ block: 'center' }); }, [cur, mode]);
  const mark = (line) => { if (!needle) return line; const out = []; let i = 0; const lo = line.toLowerCase(); for (;;) { const j = lo.indexOf(needle, i); if (j < 0) break; out.push(line.slice(i, j), <mark key={j}>{line.slice(j, j + needle.length)}</mark>); i = j + needle.length; } out.push(line.slice(i)); return out; };
  const copy = (ls, label) => copyWithToast(ls.join('\n'), toast, label + ' copied');
  const selectPane = (side) => { const el = box.current?.querySelector('.cmp-pane[data-side="' + side + '"]'); if (!el) return; const r = document.createRange(); r.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
  const pane = (side, ls, other) => <pre className="code cmp-pane" data-side={side} tabIndex={0} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectPane(side); } }} onScroll={mode === 'cmp' ? (e) => { const o = box.current?.querySelectorAll('.cmp-pane')[side === 'm' ? 1 : 0]; if (o && Math.abs(o.scrollTop - e.target.scrollTop) > 1) { o.scrollTop = e.target.scrollTop; o.scrollLeft = e.target.scrollLeft; } } : undefined}>
    {ls.map((l, i) => <div key={i} data-hit={side + i} className={'cmp-line' + (aligned && l !== other[i] ? ' chg' : '') + (cur === side + i ? ' cur' : '')}><span className="ln">{i + 1}</span><span>{mark(l) || ' '}</span></div>)}</pre>;
  return <div className="preview">
    {res.leaks.length ? <div className="chip err" style={{ display: 'block', whiteSpace: 'normal', marginBottom: 8 }}>{res.leaks.length} original value(s) still appear in the output — not safe to use: {res.leaks.slice(0, 5).map(l => l.slice(0, 20)).join(', ')}. Report this.</div>
      : <div className="chip ok" style={{ display: 'block', whiteSpace: 'normal', marginBottom: 8 }}>Leak check passed: none of the {res.stats.checked} original values appear in the output{res.stats.kept.length ? ` (kept on purpose: ${res.stats.kept.join(', ')})` : ''}.</div>}
    <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
      <div className="seg" role="tablist"><button role="tab" aria-selected={mode === 'mock'} className={mode === 'mock' ? 'on' : ''} onClick={() => setMode('mock')}>Mock</button><button role="tab" aria-selected={mode === 'cmp'} className={mode === 'cmp' ? 'on' : ''} onClick={() => setMode('cmp')}>Compare with sample</button></div>
      <div className="grow row" style={{ position: 'relative', minWidth: 160 }}><Icon n="search" s={14} /><input className="grow" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits.length) setAt((at + (e.shiftKey ? hits.length - 1 : 1)) % hits.length); }} placeholder="Search in the preview…" aria-label="Search preview" spellCheck={false} /></div>
      {needle && <><span className="muted" style={{ fontSize: 12 }}>{hits.length ? `${at + 1} / ${hits.length}` : 'no match'}</span><button className="btn sm" disabled={!hits.length} onClick={() => setAt((at + hits.length - 1) % hits.length)} aria-label="Previous match">↑</button><button className="btn sm" disabled={!hits.length} onClick={() => setAt((at + 1) % hits.length)} aria-label="Next match">↓</button></>}
    </div>
    <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>{mode === 'cmp' ? (aligned ? 'Highlighted lines differ from your sample; plain lines were kept as they are (structure, names, type/version codes).' : 'Lists were shortened, so lines are not matched one-to-one.') + ' Left: your sample (stays on this screen, never saved). Right: the mock.' : <>Field and tag <b>names</b> are kept as structure. If a name itself is confidential, rename it after creating.</>}</div>
    <div className="row" style={{ marginBottom: 6, gap: 6, flexWrap: 'wrap' }}>
      {mode === 'cmp' && <><button className="btn sm" onClick={() => copy(orig, 'Sample')}><Icon n="copy" s={13} /> Copy sample</button><button className="btn sm" onClick={() => selectPane('o')}>Select sample</button></>}
      <button className="btn sm" onClick={() => copy(mock, 'Mock')}><Icon n="copy" s={13} /> Copy mock</button><button className="btn sm" onClick={() => selectPane('m')}>Select mock</button>
      </div>
    <div ref={box} className={mode === 'cmp' ? 'cmp two' : 'cmp'}>{mode === 'cmp' && pane('o', orig, mock)}{pane('m', mock, orig)}</div>
  </div>;
}

function FromSample({ onClose, onCreate, mocks = [], preset, initial }) {
  const [text, setText] = useState(initial?.text || ''); const [gen, setGen] = useState(null); const [typed, setTyped] = useState(false); const [keep, setKeep] = useState(''); const items = 3;
  const [method, setMethod] = useState(initial?.method || 'GET'); const [path, setPath] = useState(initial?.path || '/records'); const [status, setStatus] = useState(initial?.status || 200); const [target, setTarget] = useState(preset?.target || 'new'); const [mockId, setMockId] = useState(preset?.mockId || mocks[0]?.id || ''); const [routeId, setRouteId] = useState(preset?.routeId || ''); const rebuild = target === 'rebuild' && !!routeId;
  const tm = mocks.find((m) => m.id === mockId); const done = (o) => onCreate({ ...o, target, mockId, routeId });
  const full = path.startsWith('/') ? path : '/' + path; const dup = target === 'add' ? takenBy(tm?.routes, { method, path: full }) : null; const same = dup && dup.method === method && dup.path === full;
  const warn = dup && <div className="route-clash" role="alert" data-testid="smp-dup" style={{ marginTop: 8 }}><Icon n="warn" s={15} /><span className="grow">{same ? <>“{tm.name}” already has <b className="mono">{method} {full}</b>. The new route would never answer.</> : <>{routeLabel(dup)} in “{tm.name}” already takes calls to <b className="mono">{method} {full}</b>. The new route would never answer.</>}</span>
    <button type="button" className="btn sm" data-testid="dup-free" onClick={() => setPath(freePath(tm.routes, method, full))}>Use {freePath(tm.routes, method, full)}</button>{same && !dup.soapOperation && <button type="button" className="btn sm" data-testid="dup-replace" onClick={() => { setRouteId(dup.id); setTarget('rebuild'); }}>Replace that route’s body</button>}</div>;
  const [res, setRes] = useState(null); const [err, setErr] = useState(''); const [tpl, setTpl] = useState(null); const [asIs, setAsIs] = useState(true);
  const fromTemplate = (id) => { const t = FORMATS.flatMap(g => g.items).find(x => x.id === id); if (!t) { setTpl(null); return; } setTpl(t); setAsIs(true); setText(t.body); setMethod(t.method); setPath(t.path); setStatus(t.status); setKeep(''); };
  const run = () => { setErr(''); if (!(tpl && asIs && text === tpl.body)) { setTyped(true); return; } try { setRes(anonymize(text, { keep: keep.split(/[,\s]+/), maxItems: items, verbatim: !!tpl && asIs && text === tpl.body })); } catch (e) { setRes(null); setErr(e.message); } };
  return (
    <Modal title="Create a mock from a sample" onClose={onClose} expandable wide={typed ? 'x' : !!res} footer={typed
      ? <><button className="btn" onClick={() => setTyped(false)}>Back</button><button className="btn primary" data-testid="typed-create" disabled={!gen} onClick={() => done({ method, path, status, gen })}>{rebuild ? 'Replace this route’s body' : target === 'add' ? (dup ? 'Add anyway to ' : 'Add to ') + (tm?.name || 'this mock') : 'Create mock server'}</button></>
      : res
      ? <><button className="btn" onClick={() => setRes(null)}>Back</button><button className="btn primary" disabled={res.leaks.length > 0} onClick={() => done({ method, path, status, body: res.output, kind: res.kind })}>{rebuild ? 'Replace this route’s body' : target === 'add' ? 'Add route to ' + (tm?.name || 'this mock') : 'Create mock'}</button></>
      : <button className="btn" onClick={onClose}>Cancel</button>}>
      {(typed || res) && warn}{typed ? <SampleStep text={text} onChange={setGen} /> : !res ? <>
        <p className="muted" style={{ marginTop: 0 }}>Same structure, fake values. You review every field first. The sample is not stored or sent.</p>
        <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
          <select value={tpl?.id || ''} onChange={(e) => fromTemplate(e.target.value)} aria-label="Start from a known system" style={{ maxWidth: 260 }}>
            <option value="">Start from a known system…</option>
            {FORMATS.map(g => <optgroup key={g.group} label={g.group}>{g.items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>)}
          </select><span className="muted" style={{ fontSize: 12 }}>realistic response shapes with fictional values</span></div>
        {tpl && text === tpl.body && <label className="row" style={{ marginBottom: 8, fontSize: 12.5 }}><input type="checkbox" checked={asIs} onChange={(e) => setAsIs(e.target.checked)} />Use this template’s values exactly as shown (untick to generate fresh random values)</label>}
        <div className="row" style={{ marginBottom: 8 }}><button className="btn sm" onClick={async () => { const f = await pickFile('.json,.xml,.txt'); if (f) setText(await f.text()); }}>Choose a file…</button><span className="muted">or paste below</span></div>
        <BigText value={text} onChange={setText} minHeight={150} noFile label="Sample response" placeholder='{ "employees": [ { "id": "E-1001", "name": "…" } ] }   or   <Response>…</Response>' style={{ height: 150 }} />
        {!rebuild && <><div className="row" style={{ flexWrap: 'wrap' }}><span className="muted" title="The mock answers this method + path">Route</span><select value={method} onChange={(e) => setMethod(e.target.value)} style={{ width: 96 }} aria-label="Method">{METHODS.map(m => <option key={m}>{m}</option>)}</select>
          <input className="grow mono" value={path} onChange={(e) => setPath(e.target.value)} aria-label="Route path" /><NumBox min={100} max={599} value={status} onChange={setStatus} style={{ width: 70 }} aria-label="Status" title="HTTP status the mock returns (200 = OK, 201 = created, 404 = not found, 500 = server error)" /></div>
        </>}
        {warn}
        <div className="row" style={{ marginTop: 8, flexWrap: 'wrap', gap: 14 }} data-testid="smp-target">
          {routeId && <label className="row"><input type="radio" data-testid="smp-rebuild" checked={target === 'rebuild'} onChange={() => setTarget('rebuild')} />Replace the body of this route <span className="muted">(name, path, status and examples stay)</span></label>}
          {mocks.length > 0 && <label className="row"><input type="radio" data-testid="smp-add" checked={target === 'add'} onChange={() => setTarget('add')} />Add as a route to <select value={mockId} onChange={(e) => { setMockId(e.target.value); setTarget('add'); }} aria-label="Mock to add to" style={{ maxWidth: 220 }}>{mocks.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
          <label className="row"><input type="radio" data-testid="smp-new" checked={target === 'new'} onChange={() => setTarget('new')} />New mock</label></div>
        {err && <div className="err-text" role="alert" style={{ marginTop: 8 }}>{err}</div>}
        <button className="btn primary" style={{ marginTop: 10 }} disabled={!text.trim()} onClick={run}>Review fields</button></>
      : <>
        <Preview res={res} original={text} /></>}
    </Modal>
  );
}

function FromCollection({ onClose, onCreate }) {
  const cols = useDocs('collection');
  return (
    <Modal title="Create mock from a collection" onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>Cancel</button>}>
      <p className="muted" style={{ marginTop: 0 }}>Every request becomes a route. Saved examples become its answers.</p>
      {cols.items === null ? <Spinner /> : !cols.items.length ? <div className="muted">No collections yet.</div> :
        cols.items.map(c => <div key={c.id} className="tree-item" style={{ padding: '8px 10px' }} onClick={() => onCreate(c)}><Icon n="box" s={15} c="var(--accent2)" /><b className="grow">{c.name}</b><span className="muted">Create mock</span></div>)}
    </Modal>
  );
}

/** A small drop-down: closes on outside click or Escape (and, unless keepOpen, when you choose something). A walkthrough can open it by name. */
function Pop({ sq, name, label, caret = true, icon, primary, children, tour, wide, keepOpen, right, panel, title, sm, float }) {
  const [o, setO] = useState(false); const ref = useRef(); const list = useRef();
  useLayoutEffect(() => { // float: placed on the window instead of inside the scrolling page, on the side with more room, so nothing cuts it off
    if (!o || !float) return undefined; const put = () => { const el = list.current; if (!el || !ref.current) return; const z = uiZoom(), b = ref.current.getBoundingClientRect(), W = innerWidth / z, H = innerHeight / z, top = b.top / z, bot = b.bottom / z, up = top > H - bot; el.style.position = 'fixed'; el.style.left = Math.max(8, Math.min(b.left / z, W - el.offsetWidth - 8)) + 'px'; el.style.maxHeight = Math.min(520, (up ? top : H - bot) - 14) + 'px'; el.style.top = up ? 'auto' : bot + 4 + 'px'; el.style.bottom = up ? H - top + 4 + 'px' : 'auto'; };
    put(); addEventListener('resize', put); return () => removeEventListener('resize', put);
  }, [o, float]);
  useOneMenu(o, () => setO(false), '.mpop, .coach, .modal');
  useEffect(() => { if (!name) return undefined; const h = (e) => { if (e.detail === name) setO(true); else if (e.detail === 'close') setO(false); }; addEventListener('postern:open-pop', h); return () => removeEventListener('postern:open-pop', h); }, [name]);
  return (
    <div ref={ref} className="mpop" data-tour={tour}>
      <button className={'btn' + (primary ? ' primary' : '') + (sm ? ' sm' : '') + (sq ? ' sq' : '')} aria-haspopup="menu" aria-expanded={o} aria-label={label ? undefined : title} title={title} onClick={() => setO(!o)}>{icon && <Icon n={icon} s={sq ? 15 : 13} />}{label}{caret && <Icon n="chevd" s={12} />}</button>
      {o && <div ref={list} className={'mpop-list' + (right ? ' right' : '') + (panel ? ' panel' : '')} role={panel ? 'dialog' : 'menu'} aria-label={panel ? label : undefined} style={wide ? { minWidth: 300 } : undefined} onClick={keepOpen ? undefined : () => setO(false)}>{children}</div>}
    </div>);
}

/** The state of a mock's sharing at a glance. */
function ReachPill({ mock }) {
  const { act } = useNet(); const reach = reachOf(mock); const on = !act || reachActive(reach, act.mode);
  const label = reach === 'me' ? 'Private' : reach === 'network' ? 'My network' : 'Public';
  const nKeys = (mock.keys?.length || 0) + (mock.key ? 1 : 0);
  const bits = [label, reach !== 'me' && mock.publicPath ? mock.publicPath : null, reach !== 'me' && nKeys ? `${nKeys} key${nKeys === 1 ? '' : 's'}` : null].filter(Boolean);
  return <span className={'reach-pill ' + (reach === 'me' ? 'me' : on ? 'on' : 'paused')} data-testid="reach-pill" title={reach === 'me' ? 'Private: only this computer can use this mock' : on ? 'Shared as set in Sharing' : 'Chosen, but the server does not allow it yet. Open Sharing, step 4.'}>{bits.join(' · ')}{reach !== 'me' && !on ? ' · not active' : ''}</span>;
}

/** The first screen of Mocks: every mock as a card, the four ways to create one, and the two shared sections. */
function MockHome({ mocks, toast, onOpen, onBlank, onCollection, onWsdl, onSample }) {
  const copy = async (url) => { try { await navigator.clipboard.writeText(url); toast('Address copied. Add a route path to the end to call it.'); } catch { toast('Could not copy. Select the address and copy it.'); } };
  const make = [
    { k: 'sample', t: 'From a sample response', d: 'Paste a real JSON or XML reply. You get fake data with the same shape. The quickest way.', i: 'shield', f: onSample, main: true },
    { k: 'collection', t: 'From a collection', d: 'One route for each saved request in a collection.', i: 'box', f: onCollection },
    { k: 'wsdl', t: 'From a WSDL (SOAP)', d: 'One route for each operation in the service.', i: 'code', f: onWsdl },
    { k: 'record', t: 'By recording a real API', d: 'Make your calls once. Every answer becomes a route.', i: 'rec', f: () => onOpen('__record') },
    { k: 'blank', t: 'Blank mock', d: 'Start empty and add routes yourself.', i: 'plus', f: onBlank },
  ];
  return (
    <div className="grow mock-home" data-testid="mock-landing" style={{ overflow: 'auto', padding: '22px 26px' }}>
      <div style={{ maxWidth: 980, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div><h2 style={{ margin: 0 }}>Mock servers</h2></div>
        <section aria-label="Your mocks" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <b>Your mocks</b>
          {mocks === null ? <div className="skeleton" style={{ height: 72 }} /> : mocks.length === 0 ? <div className="muted" data-testid="mock-home-empty" style={{ padding: '10px 0' }}>No mocks yet. Pick one of the ways to create it below.</div>
            : <div className="mh-grid">{mocks.map((m) => { const on = m.enabled !== false; const url = base(m.id); return (
              <div key={m.id} className="mh-card" data-testid="mock-card">
                <button className="mh-open" onClick={() => onOpen(m.id)} aria-label={'Open ' + m.name}>
                  <span className="row" style={{ gap: 8, minWidth: 0 }}><span className="dot" style={{ background: on ? 'var(--ok)' : 'var(--muted)' }} /><b className="ellipsis grow">{m.name}</b><span className="muted" style={{ fontSize: 11 }}>{on ? 'Running' : 'Off'}</span></span>
                  <span className="row" style={{ gap: 8, fontSize: 12 }}><span className="muted">{m.routes?.length || 0} route{(m.routes?.length || 0) === 1 ? '' : 's'}</span><MockNetBadge mock={m} /></span>
                </button>
                <div className="row" style={{ gap: 6 }}><code className="ellipsis grow" style={{ fontSize: 11 }} title={url}>{url}</code><button className="btn sm" data-testid="mock-card-copy" onClick={() => copy(url)}>Copy</button></div>
              </div>); })}</div>}
        </section>
        <section aria-label="Create a mock" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <b>Create a mock</b>
          <div className="mh-grid">{make.map((c) => (
            <button key={c.k} className={'mh-card mh-make' + (c.main ? ' main' : '')} data-testid={'mock-make-' + c.k} onClick={c.f}>
              <span className="row" style={{ gap: 8 }}><Icon n={c.i} s={16} c="var(--accent2)" /><b>{c.t}</b>{c.main && <span className="pill" style={{ fontSize: 10 }}>Quickest</span>}</span>
              <span className="muted" style={{ fontSize: 12, textAlign: 'left' }}>{c.d}</span>
            </button>))}</div>
        </section>
        <section aria-label="More" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <b>More</b>
          <div className="mh-grid">
            <button className="mh-card mh-make" data-testid="mock-more-samples" onClick={() => onOpen('__samples')}><span className="row" style={{ gap: 8 }}><Icon n="box" s={16} c="var(--accent2)" /><b>Sample ERP</b></span><span className="muted" style={{ fontSize: 12, textAlign: 'left' }}>Ready-made dummy data over REST and SOAP.</span></button>
            <button className="mh-card mh-make" data-testid="mock-more-network" onClick={() => onOpen('__network')}><span className="row" style={{ gap: 8 }}><Icon n="globe" s={16} c="var(--accent2)" /><b>On the network</b></span><span className="muted" style={{ fontSize: 12, textAlign: 'left' }}>Mocks shared by other machines.</span></button>
          </div>
        </section>
      </div>
    </div>);
}

const oldFold = (k) => { try { return localStorage.getItem(k) === '0' ? 'min' : ''; } catch { return ''; } };   // folded in 0.2.52 stays folded
export default function MockModule({ active }) {
  const mocks = useDocs('mock', { asks: true }); const itemsRef = useRef([]); itemsRef.current = mocks.items || []; const toast = useToast(); const dlg = useDialogs();
  const lsn = (k, d, lo, hi) => { try { const v = Number(localStorage.getItem(k)); return v >= lo && v <= hi ? v : d; } catch { return d; } };
  const logP = usePanel('mocklog', { mode: oldFold('dh.fold.log') });
  const [split, setSplit] = useState(() => lsn('mockSplit', 62, 20, 85)); const panel = useSidePanel('mock', 340, active); const rightBox = useRef();
  const dragY = (e) => { e.preventDefault(); const r = rightBox.current.getBoundingClientRect(); let v = split; const mv = (ev) => { v = Math.round(Math.min(85, Math.max(20, ((ev.clientY - r.top) / r.height) * 100))); setSplit(v); }; const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); document.body.classList.remove('resizing-y'); try { localStorage.setItem('mockSplit', String(v)); } catch { /* ignore */ } }; document.body.classList.add('resizing-y'); addEventListener('mousemove', mv); addEventListener('mouseup', up); };
  const [sel, setSel] = useState(null); const [rsel, setRsel] = useState(null); const [pick, setPick] = useState(false); const [smp, setSmp] = useState(false); const [wsdl, setWsdl] = useState(false);
  const mock = mocks.items?.find(m => m.id === sel) || null;
  // Clicking Mocks in the sidebar always lands on the overview, also when a mock was open before.
  // No mock is opened by itself: the Mocks button lands on the overview (sel null); a mock that was deleted sends you back to it.
  useEffect(() => { if (sel && sel !== '__samples' && sel !== '__network' && sel !== '__record' && mocks.items && !mocks.items.some((m) => m.id === sel)) setSel(null); }, [mocks.items, sel]);
  const wantRoute = useRef(null);
  const [tabs, setTabsRaw] = useState(loadTabs); const setTabs = (f) => setTabsRaw((p) => { const n = typeof f === 'function' ? f(p) : f; if (n !== p) saveTabs(n); return n; });
  const lastOf = useRef({}); const shownSel = useRef(undefined);   // the route each mock was last left on
  useEffect(() => {
    const has = (id) => (mock?.routes || []).some((r) => r.id === id);
    if (shownSel.current !== sel) { shownSel.current = sel; const w = wantRoute.current; wantRoute.current = null; setRsel(w || (has(lastOf.current[sel]) ? lastOf.current[sel] : mock?.routes?.[0]?.id) || null); return; }
    if (mock && rsel && has(rsel)) { lastOf.current[sel] = rsel; setTabs((p) => openTab(p, { m: sel, r: rsel })); return; }
    if (mock && rsel) { // the open route was deleted or moved away: show the tab next to it, else another route of this mock
      const gone = { m: sel, r: rsel }; const isGone = (t) => t.m === sel && t.r === rsel;
      const near = tabs.filter((t) => isGone(t) || pruneTabs([t], mocks.items).length); const next = near.some(isGone) ? closeTab(near, gone, gone).next : null;
      if (next) openRoute(next.m, next.r); else setRsel(mock.routes?.[0]?.id || null);
    }
  }, [sel, rsel, mock]); // eslint-disable-line
  useEffect(() => { if (mocks.items) setTabs((p) => pruneTabs(p, mocks.items)); }, [mocks.items]); // eslint-disable-line
  const save = (m, opt) => mocks.save(m, opt);
  const uniqueName = (base) => { const have = new Set((mocks.items || []).map((x) => (x.name || '').toLowerCase())); if (!have.has(String(base).toLowerCase())) return base; let n = 2; while (have.has((base + ' ' + n).toLowerCase())) n++; return base + ' ' + n; };
  const [smpPreset, setSmpPreset] = useState({ target: 'new' });   // what the sample dialog starts on: new mock (from + or a folder), add to a mock, or replace a route's body. The dialog always offers all of them
  const wantFolder = useRef('');   // the folder a new mock should be created in (set by a folder's menu)
  const create = async (name0, routes = [], folder = '', more = {}) => { const name = uniqueName(name0); const fo = folder ? { folder, folderIcon: (mocks.items || []).find((x) => x.folder === folder)?.folderIcon || '' } : {}; const m = { id: newId(), name, ...more, ...fo, enabled: true, cors: true, requireKey: false, key: '', fallback: { status: 404, body: '{"error":"No mock route matches {{method}} {{path}}"}' }, routes }; await mocks.save(m, { immediate: true }); setSel(m.id); return m; };
  useEffect(() => { const take = () => { const p = takePendingMock(); if (p) { setSel(null); setSmpPreset({ target: 'new' }); setSmp(p); } }; take(); addEventListener('postern:mock-from', take); return () => removeEventListener('postern:mock-from', take); }, []);
  useEffect(() => { const h = () => setSel('__record'); addEventListener('postern:open-recording', h); if (window.__posternOpenRecording) { window.__posternOpenRecording = false; h(); } return () => removeEventListener('postern:open-recording', h); }, []);
  const route = mock?.routes?.find(r => r.id === rsel);
  const setRoute = (r) => save({ ...mock, routes: mock.routes.map(x => x.id === r.id ? r : x) });
  const [ask, setAsk] = useState(null); const [hist, setHist] = useState(null); const addRoute = (m0 = mock) => setAsk(m0.id);
  const makeRoute = ({ name, method, path }) => { const m0 = itemsRef.current.find((m) => m.id === ask); setAsk(null); if (!m0) return; const r = { id: rid(), enabled: true, method, path, name, status: 200, headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], body: '{\n  "message": "hello"\n}', delay: 0 }; save({ ...m0, routes: [...(m0.routes || []), r] }); openRoute(m0.id, r.id); };
  const openMock = (id) => { wantRoute.current = null; setSel(id); };
  const ready = !!mocks.items; const showWanted = useRef(null); showWanted.current = () => { if (!ready) return; const d = takeWantedRoute(); if (d && mocks.items.some((m) => m.id === d.id)) { if (d.rid) openRoute(d.id, d.rid); else openMock(d.id); } };
  useEffect(() => { const h = () => showWanted.current(); h(); addEventListener('postern:open-route', h); return () => removeEventListener('postern:open-route', h); }, [ready]);
  const openRoute = (mid, rid) => { if (mid === sel) setRsel(rid); else { wantRoute.current = rid; setSel(mid); } };
  /* ---- undo: the item goes back into the mock as it is now, so later edits of other routes stay ---- */
  const undoToast = (msg, run) => toast(msg, 'info', { action: { label: 'Undo', run } });
  const deleteRoute = async (m, r) => {
    if (!(await dlg.confirm('Delete this route?', `${r.method} ${r.path} will stop answering.`, false))) return;
    const now = itemsRef.current.find((x) => x.id === m.id); if (!now) return; const at = now.routes.findIndex((x) => x.id === r.id); const gone = now.routes[at]; if (!gone) return;
    save({ ...now, routes: now.routes.filter((x) => x.id !== r.id) }, { immediate: true });
    undoToast(`Deleted ${routeLabel(gone)}`, () => { const cur = itemsRef.current.find((x) => x.id === m.id); if (!cur) { toast('The mock it was in no longer exists', 'error'); return; } if (cur.routes.some((x) => x.id === gone.id)) return; const rs = [...cur.routes]; rs.splice(Math.min(at, rs.length), 0, gone); save({ ...cur, routes: rs }, { immediate: true }); openRoute(m.id, gone.id); });
  };
  /** The route's body was replaced: put back everything a replacement can touch, and leave name, path and status as they are now. */
  const bodyReplaced = (mid, before, said) => undoToast(said, () => {
    const cur = itemsRef.current.find((x) => x.id === mid); const r = cur?.routes?.find((x) => x.id === before.id); if (!r) { toast('That route no longer exists', 'error'); return; }
    const back = { ...r }; for (const k of ['body', 'headers', 'schema', 'paging', 'repeatable', 'scenarios']) { if (before[k] === undefined) delete back[k]; else back[k] = before[k]; }
    save({ ...cur, routes: cur.routes.map((x) => (x.id === r.id ? back : x)) }, { immediate: true }); openRoute(mid, r.id);
  });
  const removeMock = async (m) => { const gone = itemsRef.current.find((x) => x.id === m.id) || m; await mocks.remove(m.id); if (sel === m.id) setSel(null); return gone; };
  const restoreMocks = (list) => { for (const m of list) { const { _updated, ...doc } = m; save(doc, { immediate: true }); } };   // the same id, so the same address answers again
  const deleteMock = async (m) => { if (await dlg.confirm('Delete mock server?', `“${m.name}” and its URL will stop working.`)) { const gone = await removeMock(m); undoToast(`Deleted “${m.name}”`, () => restoreMocks([gone])); } };
  const moveRoute = async (fromId, routeId, toId, beforeId) => {
    const src = mocks.items.find((m) => m.id === fromId); const dst = mocks.items.find((m) => m.id === toId); const r = src?.routes?.find((x) => x.id === routeId); if (!src || !dst || !r) return;
    const same = (dst.routes || []).find((x) => x.method === r.method && x.path === r.path && (x.soapOperation || '') === (r.soapOperation || '') && (x.soapAction || '') === (r.soapAction || ''));
    if (same) { toast(`“${dst.name}” already has ${r.method} ${r.path}`); return; }
    const to = [...(dst.routes || [])]; const at = beforeId ? to.findIndex((x) => x.id === beforeId) : -1; if (at >= 0) to.splice(at, 0, r); else to.push(r);
    try { await mocks.save({ ...dst, routes: to }, { immediate: true }); await mocks.save({ ...src, routes: src.routes.filter((x) => x.id !== routeId) }, { immediate: true }); wantRoute.current = r.id; setSel(toId); setRsel(r.id); toast(`Moved to “${dst.name}”`); } catch (e) { toast(String(e.message || e)); }
  };
  const exportMocks = (items, label) => {
    const list = (Array.isArray(items) ? items : mocks.items || []).map(({ key, keys, publicPath, shared, reach, ...m }) => m); // access keys and sharing are never exported
    if (!list.length) { toast('No mocks to export'); return; }
    download(`postern-mocks${label ? '-' + String(label).replace(/[^\w.-]+/g, '_') : ''}.json`, JSON.stringify({ postern: 'mocks', note: 'Access keys and sharing settings are not exported', mocks: list }, null, 2)); toast(`Exported ${list.length} mock${list.length === 1 ? '' : 's'}`, 'success');
  };
  const importMocks = async () => {
    const f = await pickFile('.json'); if (!f) return;
    try {
      const j = JSON.parse(await f.text()); const items = Array.isArray(j) ? j : j.mocks; if (!Array.isArray(items) || !items.length || !items.every((m) => m && Array.isArray(m.routes))) throw new Error('That file has no mock servers');
      const names = new Set((mocks.items || []).map((m) => m.name));
      for (const m0 of items) { const { key, keys, publicPath, shared, reach, ...m } = m0; let name = m.name || 'Imported mock'; if (names.has(name)) name += ' (imported)'; names.add(name); await mocks.save({ ...m, id: newId(), name, enabled: true, requireKey: false }, { immediate: true }); }
      toast(`Imported ${items.length} mock${items.length === 1 ? '' : 's'}`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  };
  const duplicateMock = async (m) => { const { _updated, key, keys, publicPath, shared, reach, ...d } = structuredClone(itemsRef.current.find((x) => x.id === m.id) || m); const n = { ...d, id: newId(), name: uniqueName(m.name + ' copy'), requireKey: false, key: '' }; await mocks.save(n, { immediate: true }); setSel(n.id); toast(`Copied as “${n.name}”. The copy has its own address and is private.`, 'success'); };
  const openInRequests = (m, r) => { const q = routeRequest(r, m, m.id === mock?.id ? shared || url : base(m.id)); setPendingReq(q); dispatchEvent(new CustomEvent('postern:goto', { detail: 'api' })); };
  const goBack = async (old, v) => { const cur = itemsRef.current.find((x) => x.id === hist); if (!cur) return; const keep = {}; for (const k of ['id', 'key', 'keys', 'publicPath', 'reach', 'shared', 'requireKey']) if (cur[k] !== undefined) keep[k] = cur[k]; await api(`/docs/mock/${cur.id}/history`, { method: 'POST' }); await mocks.save({ ...old, ...keep }, { immediate: true }); setHist(null); toast(`“${old.name}” is back as it was on ${fmtDate(v.at)}`, 'success'); };
  const actions = {
    duplicateMock, openInRequests, history: (m) => setHist(m.id),
    newMock: async (folder = '') => { const n = (await dlg.prompt(folder ? `New mock in “${folder}”` : 'New mock server', '', 'My API mock'))?.trim(); if (n) create(n, [], folder); },
    addSample: (id) => { setSmpPreset({ target: 'add', mockId: id }); setSmp(true); }, rebuildSample: (id, routeId) => { setSmpPreset({ target: 'rebuild', mockId: id, routeId }); setSmp(true); }, removeMock, restoreMocks, undoToast, deleteRoute,
    fromSample: (folder = '') => { wantFolder.current = typeof folder === 'string' ? folder : ''; setSmpPreset({ target: 'new' }); setSmp(true); }, fromCollection: () => setPick(true), fromWsdl: () => setWsdl(true), samples: () => setSel('__samples'), network: () => setSel('__network'), record: () => setSel('__record'), importMocks, exportMocks,
  };
  const [shInfo, setShInfo] = useState(null);
  useEffect(() => { if (!mock?.id || !active) return undefined; let live = true; const load = () => api('/public/info').then((i) => live && setShInfo(i)).catch(() => {}); load(); const t = setInterval(load, 4000); return () => { live = false; clearInterval(t); }; }, [mock?.id, mock?.reach, mock?.publicPath, active]); // eslint-disable-line
  const shared = mock ? sharedUrl(mock, shInfo) : '';
  const url = mock ? base(mock.id) : '';
  const copy = (t, msg = 'Copied') => copyWithToast(t, toast, msg);
  const ordered = useMemo(() => mock?.routes || [], [mock]); const clash = useMemo(() => clashes(ordered), [ordered]);

  return (
    <>
      {ask && mocks.items?.some((m) => m.id === ask) && <AddRoute mock={mocks.items.find((m) => m.id === ask)} onAdd={makeRoute} onClose={() => setAsk(null)} />}
      {hist && mocks.items?.some((m) => m.id === hist) && <History mock={mocks.items.find((m) => m.id === hist)} onBack={goBack} onClose={() => setHist(null)} />}
      <div className="row grow" style={{ minWidth: 0, minHeight: 0, alignItems: 'stretch', gap: 0 }}>
      {panel.collapsed ? <SideRestore p={panel} /> : <>
        <aside className="side" aria-label="Mocks" data-tour="mock-picker" style={{ width: panel.w }}>
          <MockTree mocks={mocks.items} sel={sel} rsel={rsel} onHome={() => openMock(null)} onOpenMock={openMock} onOpenRoute={openRoute} saveMock={save} deleteMock={deleteMock} moveRoute={moveRoute} addRoute={addRoute} dlg={dlg} toast={toast} panel={panel} actions={actions} active={active} />
        </aside>
        <SideResizer p={panel} />
      </>}
      <div className="col grow" style={{ minWidth: 0 }}>
      <MockTabs tabs={tabs} setTabs={setTabs} mocks={mocks.items || []} sel={sel} rsel={rsel} saveState={mocks.saveState} onOpen={openRoute} onNone={() => openMock(null)} />
      {sel === '__samples' ? <Samples onClose={() => openMock(null)} /> : sel === '__network' ? <OnNetwork toast={toast} onClose={() => openMock(null)} /> : sel === '__record' ? <Record mocks={mocks.items || []} create={create} saveMock={mocks.save} toast={toast} dlg={dlg} active={active} onClose={() => openMock(null)} onSaved={openRoute} /> : !mock ? <MockHome mocks={mocks.items} toast={toast} onOpen={setSel} onBlank={async () => { const n = await dlg.prompt('New mock server', '', 'My API mock'); if (n) create(n); }} onCollection={() => setPick(true)} onWsdl={() => setWsdl(true)} onSample={() => setSmp(true)} /> : (
        <div className="col grow mock-page" style={{ minWidth: 0 }}>
          <div className="row mock-head" data-testid="mock-head" style={{ padding: '8px 14px', borderBottom: '1px solid var(--line)', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn sm ghost" data-testid="page-close" onClick={() => openMock(null)} title="Back to the overview of all mock servers" aria-label="Back to overview"><Icon n="chevl" s={13} />Overview</button>
            <input value={mock.name} onChange={(e) => save({ ...mock, name: e.target.value })} style={{ fontWeight: 650, fontSize: 14, flex: '0 1 190px', minWidth: 110 }} aria-label="Mock name" />
            <SaveInd st={mocks.saveState} msg={mocks.saveMsg} />
            <span className={'reach-pill ' + (mock.enabled !== false ? 'on' : 'paused')} data-testid="run-pill" title={mock.enabled !== false ? 'Answering calls' : 'Paused: untick Enabled in Settings to resume'}>{mock.enabled !== false ? 'Running' : 'Paused'}</span>
            <ReachPill mock={mock} />
            <span className="muted url-label" style={{ fontSize: 12 }} title="The address a client calls">Mock URL</span>
            <code className="mono grow ellipsis" data-testid="mock-url" role="button" tabIndex={0} onClick={() => copy(shared || url, 'Mock URL copied')} onKeyDown={(e) => { if (e.key === 'Enter') copy(shared || url, 'Mock URL copied'); }} style={{ fontSize: 12.5, flex: '1 1 120px', minWidth: 120, cursor: 'copy' }} title="Click to copy the base address. A client adds a route path to the end: use Copy on a route for the full address, a cURL command or the mock:// address.">{shared || url}</code>
            {ordered.some(r => r.soapOperation || r.soapAction) && <span className="chip" style={{ background: 'rgba(167,139,250,.16)', color: '#a78bfa' }} title="POST SOAP requests to the Mock URL itself">SOAP endpoint</span>}
            {shared && <button className="btn sm ghost" data-testid="copy-local" onClick={() => copy(url, 'Local address copied')} title={'Only works on this computer: ' + url}>Local</button>}
            <Pop sq caret={false} title="Share" name="mock-sharing" icon="globe" tour="mock-sharing" keepOpen right panel><Sharing mock={mock} mocks={mocks} toast={toast} dlg={dlg} /></Pop>
            <Pop sq caret={false} name="mock-settings" icon="gear" tour="mock-settings" keepOpen right title="Mock settings">
              <label className="mi" style={{ cursor: 'pointer' }}><input type="checkbox" checked={mock.enabled !== false} onChange={(e) => save({ ...mock, enabled: e.target.checked })} /><span className="grow"><span style={{ display: 'block' }}>Enabled</span><span className="muted" style={{ fontSize: 11 }}>Untick to pause this mock everywhere</span></span></label>
              <label className="mi" style={{ cursor: 'pointer' }}><input type="checkbox" checked={mock.cors !== false} onChange={(e) => save({ ...mock, cors: e.target.checked })} /><span className="grow"><span style={{ display: 'block' }}>CORS</span><span className="muted" style={{ fontSize: 11 }}>Lets web pages on other addresses call it</span></span></label>
              <div className="mpop-sep" />
              <button role="menuitem" className="mi" style={{ color: 'var(--err)' }} onClick={() => deleteMock(mock)}><Icon n="trash" s={13} />Delete this mock</button>
            </Pop>
            <button className="btn sq" aria-label="Request log" data-testid="logs-btn" onClick={() => logP.change({ mode: logP.isMin ? '' : 'min' })} aria-pressed={!logP.isMin} title={logP.isMin ? 'Show the request log' : 'Minimize the request log'}><Icon n="lines" s={15} /></button>
          </div>
          <div className="row" style={{ flex: 1, minHeight: 0, alignItems: 'stretch' }}>
            <div className="col grow" style={{ minWidth: 0 }} ref={rightBox}>
              <div className="col" style={logP.isMax ? { display: 'none' } : { flex: logP.isMin ? '1 1 0' : `${split} 1 0`, minHeight: 0 }}>{route ? <RouteEditor key={route.id} route={route} onChange={setRoute} onDelete={() => deleteRoute(mock, route)} clash={clash[route.id]} hides={ordered.find((r) => clash[r.id]?.id === route.id && r.method === route.method && r.path === route.path && (r.soapOperation || '') === (route.soapOperation || ''))} onGo={setRsel} onReplaced={(before, said) => bodyReplaced(mock.id, before, said)} mock={mock} base={shared || url} copy={copy} onRebuild={() => actions.rebuildSample(mock.id, route.id)} /> : <div className="empty">Select a route to edit its response</div>}</div>
              {!logP.mode && <div className="resizer" onMouseDown={dragY} onDoubleClick={() => { setSplit(62); try { localStorage.removeItem('mockSplit'); } catch { /* ignore */ } }} role="separator" aria-orientation="horizontal" aria-label="Resize request log" title="Drag to resize, double-click to reset" />}
              <div style={logP.isMin ? { flex: 'none' } : { flex: logP.isMax ? '1 1 0' : `${100 - split} 1 0`, minHeight: 0 }} className="col"><Logs mock={mock} active={active} p={logP} /></div>
            </div>
          </div>
        </div>)}
      </div>
      </div>
      {wsdl && <FromWsdl onClose={() => setWsdl(false)} onCreate={async (m, ep, text) => { setWsdl(false); const x = await create(`${m.title} (SOAP mock)`, routesFromWsdl(ep), '', text ? { wsdl: text } : {}); toast(`Created ${x.routes.length} SOAP routes. POST to the mock URL.${text ? ' Its WSDL is at the same address with ?wsdl.' : ''}`, 'success', { ms: 6000 }); }} />}
      {smp && <FromSample initial={smp === true ? null : smp} mocks={mocks.items || []} preset={smpPreset} onClose={() => setSmp(false)} onCreate={async (o) => {
        setSmp(false);
        const g = o.gen; const xml = g.kind === 'xml'; const ct = [{ key: 'Content-Type', value: xml ? 'text/xml; charset=utf-8' : 'application/json', enabled: true }];
        const r = { id: rid(), enabled: true, method: o.method, path: o.path.startsWith('/') ? o.path : '/' + o.path, name: 'From sample', status: o.status || 200, headers: ct, body: g.body, delay: 0 };
        if (g.schema) r.schema = g.schema;
        if (g.hasList) { r.paging = { enabled: true, style: 'offset', total: Math.max(1, g.total || 1), size: Math.max(1, g.size || 1) }; if (g.same) r.repeatable = true; }
        const scs = [];
        if (g.nodata && g.hasList) scs.push({ id: rid(), name: 'No data', status: 200, headers: ct, body: emptyFromTemplate(g.body), delay: 0, when: [], empty: true });
        if (g.errors) STD_FAIL.forEach(([name, status, body]) => scs.push({ id: rid(), name, status, headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], body, delay: 0, when: [] }));
        if (scs.length) r.scenarios = scs;
        const tgt = (mocks.items || []).find((x) => x.id === o.mockId);
        if (o.target === 'rebuild' && tgt) {
          const old = (tgt.routes || []).find((x) => x.id === o.routeId);
          if (old) {
            const nr = { ...old, echo: false, body: r.body, headers: (old.headers || []).some((h) => /^content-type$/i.test(h.key)) ? old.headers : ct };
            if (r.schema) nr.schema = r.schema; else delete nr.schema;
            if (r.paging) { nr.paging = r.paging; if (r.repeatable) nr.repeatable = true; } else { delete nr.paging; delete nr.repeatable; }
            nr.scenarios = (old.scenarios || []).map((sc) => (sc.empty ? { ...sc, body: emptyFromTemplate(g.body) } : sc));
            await mocks.save({ ...tgt, routes: tgt.routes.map((x) => (x.id === old.id ? nr : x)) }, { immediate: true }); setSel(tgt.id); setRsel(old.id); bodyReplaced(tgt.id, old, 'Body rebuilt from the sample. Name, path, status and examples are unchanged');
          }
        }
        else if (o.target === 'add' && tgt) { await mocks.save({ ...tgt, routes: [...(tgt.routes || []), r] }, { immediate: true }); setSel(tgt.id); setRsel(r.id); toast('Route added with fake data', 'success'); }
        else { await create('Mock from sample', [r], wantFolder.current); wantFolder.current = ''; toast('Mock server created with fake data', 'success'); }
      }} />}
      {pick && <FromCollection onClose={() => setPick(false)} onCreate={async (c) => { setPick(false); const m = await create(c.name + ' (mock)', routesFromCollection(c)); const k = Object.keys(clashes(m.routes)).length; toast(`Created ${m.routes.length} routes from “${c.name}”${k ? `. ${k} of them share an address with another and will not answer: look for the warning sign in the list` : ''}`, k ? 'warn' : 'success', k ? { ms: 9000 } : {}); }} />}
      <DocNotices docs={mocks} what="mock" />
      {dlg.el}
    </>
  );
}
