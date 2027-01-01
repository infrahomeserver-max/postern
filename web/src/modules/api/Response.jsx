import { useState, useMemo, useRef } from 'react';
import { Icon, Tabs, Spinner, useToast } from '../../ui.jsx';
import { SectionBar } from '../../panels.jsx';
import { useUi } from '../../prefs.js';
import { fmtBytes, download } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { prettyXml } from './xml.js';
import { CookieBar } from './Cookies.jsx';
import CodeView from './CodeView.jsx';
import { jsonPath, xmlPath, tableOf, countRecords } from './filterlib.js';


const cellText = (v) => (v === null ? 'null' : typeof v === 'object' ? JSON.stringify(v) : String(v));
function TableView({ rows, all, onAll }) {
  const cols = useMemo(() => { const c = []; for (const r of rows.slice(0, 200)) for (const k of Object.keys(r)) if (!c.includes(k)) c.push(k); return c.slice(0, 40); }, [rows]);
  const shownRows = all ? rows : rows.slice(0, 500);
  return (
    <div style={{ overflow: 'auto', flex: 1, minHeight: 0 }} data-testid="table-view">
      <table className="kv rt"><thead><tr><th>#</th>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{shownRows.map((r, i) => <tr key={i}><td className="muted">{i + 1}</td>{cols.map((c) => { const t = cellText(r[c] ?? ''); return <td key={c} className="mono" title={t.length > 80 ? t : undefined}>{t.length > 80 ? t.slice(0, 80) + '…' : t}</td>; })}</tr>)}</tbody></table>
      <div className="row" style={{ padding: 8, gap: 8 }}><span className="muted">{rows.length} row{rows.length === 1 ? '' : 's'}{cols.length >= 40 ? ' · first 40 columns' : ''}</span>{!all && rows.length > 500 && <button className="btn sm" onClick={onAll}>Show all rows</button>}</div>
    </div>);
}

function BodyView({ resp, view, setView }) {
  // how the body is shown belongs to the request tab: it is still there after another tab or a new send
  const { mode = 'pretty', wrap = true, flt = '', fltOpen = false } = view; const setMode = (m) => setView({ mode: m }); const setFlt = (x) => setView({ flt: x }); const clicked = useRef(false);
  const [full, setFull] = useState(false); const [forcePretty, setForce] = useState(false);
  const toast = useToast(); const [allRows, setAllRows] = useState(false);
  const [ui] = useUi(); const SHOW_LIMIT = ui.viewerKB > 0 ? ui.viewerKB * 1024 : Infinity; const PRETTY_LIMIT = ui.viewerKB > 0 ? Math.max(512, ui.viewerKB) * 1024 : 5e6;
  const ct = resp.contentType || '';
  const isJson = /json/i.test(ct) || (resp.isText && /^\s*[{[]/.test(resp.bodyText || ''));
  const isXml = !isJson && resp.isText && (/xml/i.test(ct) || /^\s*<\?xml|^\s*<[\w:-]+[\s>]/.test(resp.bodyText || '')) && !/html/i.test(ct);
  const isHtml = /html/i.test(ct); const isImg = /^image\//i.test(ct);
  const parsed = useMemo(() => { if (!isJson || (resp.bodyText || '').length > 5e6) return undefined; try { return JSON.parse(resp.bodyText); } catch { return undefined; } }, [resp, isJson]);
  const filtered = useMemo(() => {
    const e = flt.trim(); if (!e) return null;
    try {
      if (isJson && parsed !== undefined) { const m = jsonPath(parsed, e); return { value: m.length === 1 ? m[0] : m, n: m.length }; }
      if (isXml) { const m = xmlPath(resp.bodyText || '', e); return { text: m.join('\n'), n: m.length }; }
      return { error: 'Filters work on JSON and XML responses' };
    } catch (x) { return { error: String(x.message || x) }; }
  }, [flt, parsed, isJson, isXml, resp]);
  const tableRows = useMemo(() => tableOf(filtered && !filtered.error && 'value' in filtered ? filtered.value : parsed), [filtered, parsed]);
  const shown = useMemo(() => {
    if (filtered && !filtered.error) { try { return filtered.text !== undefined ? (filtered.n ? prettyXml(filtered.text.includes('<') ? '<r>' + filtered.text + '</r>' : filtered.text).replace(/^<r>\n?|\n?<\/r>$/g, '') : '(no match)') : JSON.stringify(filtered.value, null, 2) ?? '(no match)'; } catch { return filtered.text ?? JSON.stringify(filtered.value, null, 2); } }
    let t = resp.bodyText || '';
    if (mode === 'pretty' && isJson && t.length < 5e6 && (t.length < PRETTY_LIMIT || forcePretty)) { try { t = JSON.stringify(JSON.parse(t), null, 2); } catch { /* keep raw */ } }
    if (mode === 'pretty' && isXml && t.length < PRETTY_LIMIT) { try { t = prettyXml(t); } catch { /* keep raw */ } }
    return t;
  }, [resp, mode, isJson, isXml, forcePretty, filtered]);
  const bigRaw = mode === 'pretty' && isJson && (resp.bodyText || '').length >= PRETTY_LIMIT && !forcePretty;
  const cut = !full && shown.length > SHOW_LIMIT;
  const text = cut ? shown.slice(0, SHOW_LIMIT) : shown;
  const recs = useMemo(() => (cut ? countRecords(shown, SHOW_LIMIT, isXml ? 'xml' : isJson ? 'json' : '') : null), [cut, shown, SHOW_LIMIT, isXml, isJson]);
  const [cmd, setCmd] = useState({ n: 0, type: '' }); const send = (type) => setCmd((c) => ({ n: c.n + 1, type }));
  const foldable = mode === 'pretty' && (isJson || isXml) && text.length < PRETTY_LIMIT;
  const copy = () => copyWithToast(resp.bodyText || '', toast);
  const save = () => {
    const ext = isJson ? 'json' : isHtml ? 'html' : isXml || /xml/.test(ct) ? 'xml' : 'txt';
    if (resp.isText) download('response.' + ext, resp.bodyText, ct || 'text/plain');
    else if (resp.bodyBase64 !== undefined) download(fileNameOf(resp), bytesOf(resp.bodyBase64), ct || 'application/octet-stream');
  };
  return (
    <div className="col" style={{ flex: 1, minHeight: 0 }}>
      <div className="row" style={{ padding: '5px 10px', borderBottom: '1px solid var(--line)' }}>
        {resp.isText && ['pretty', 'raw', ...(tableRows ? ['table'] : []), ...(isHtml ? ['preview'] : [])].map(m => <button key={m} className={'btn sm ' + (mode === m ? '' : 'ghost')} onClick={() => setMode(m)} style={mode === m ? { background: 'var(--sel)' } : {}}>{m[0].toUpperCase() + m.slice(1)}</button>)}
        <span className="grow" />
        {resp.isText && mode !== 'preview' && <>
          {foldable && <><button className="btn sm ghost" data-testid="collapse-all" onClick={() => send('collapse')} title="Fold every block except the outer one">Collapse all</button><button className="btn sm ghost" data-testid="expand-all" onClick={() => send('expand')}>Expand all</button></>}
          {(isJson || isXml) && <button className={'icon-btn' + (fltOpen || flt ? ' on' : '')} data-testid="filter-open" onClick={() => { clicked.current = true; setView({ fltOpen: !fltOpen }); }} title={isXml ? 'Filter with XPath' : 'Filter with a JSON path'} aria-label="Filter response" aria-pressed={fltOpen}><Icon n="filter" s={15} /></button>}
          {mode !== 'table' && <button className={'icon-btn' + (wrap ? ' on' : '')} data-testid="wrap-toggle" onClick={() => setView({ wrap: !wrap })} title={wrap ? 'Long lines wrap (click to scroll sideways)' : 'Long lines scroll sideways (click to wrap)'} aria-label="Wrap lines" aria-pressed={wrap}><Icon n="wrap" s={15} /></button>}
          <button className="icon-btn" data-testid="find-open" onClick={() => send('find')} title="Find in response (Ctrl+F)" aria-label="Find in response"><Icon n="search" s={15} /></button></>}
        <button className="icon-btn" onClick={copy} title="Copy body" aria-label="Copy body"><Icon n="copy" s={15} /></button>
        <button className="icon-btn" onClick={save} title="Save response to file" aria-label="Save response"><Icon n="download" s={15} /></button>
      </div>
      {fltOpen && (isJson || isXml) && <div className="row" style={{ padding: '5px 10px', gap: 8, borderBottom: '1px solid var(--line)' }} data-testid="filter-bar">
        <Icon n="filter" s={13} c="var(--muted)" /><input autoFocus={clicked.current} className="grow mono" style={{ fontSize: 12.5 }} value={flt} onChange={(e) => setFlt(e.target.value)} placeholder={isXml ? 'XPath, e.g. //item/name' : 'JSON path, e.g. $.data[*].id  or  data[0].name'} aria-label="Filter expression" spellCheck={false} />
        {flt && <span className={filtered?.error ? 'chip err' : 'muted'} data-testid="filter-status" style={{ fontSize: 12 }}>{filtered?.error ? filtered.error : `${filtered?.n ?? 0} match${filtered?.n === 1 ? '' : 'es'}`}</span>}
        {flt && <button className="btn sm ghost" onClick={() => setFlt('')}>Clear</button>}</div>}
      {bigRaw && <div className="row" style={{ padding: '6px 12px', background: 'var(--panel2)' }}><span className="muted">Large response ({fmtBytes(resp.size)}) — shown as-is to keep the app fast.</span><button className="btn sm" onClick={() => setForce(true)}>Pretty-print anyway</button></div>}
      {resp.truncated && <div className="chip warn" style={{ margin: 8, alignSelf: 'flex-start' }}>Response was larger than the download limit (Settings → Network) and was cut off</div>}
      {!resp.isText && isImg && resp.bodyBase64 ? <div style={{ padding: 16, overflow: 'auto' }}><img src={`data:${ct};base64,${resp.bodyBase64}`} alt="response" style={{ maxWidth: '100%' }} /></div>
        : !resp.isText ? <div className="empty">Binary response ({fmtBytes(resp.size)}) — use the download button to save it.</div>
        : mode === 'table' && tableRows ? <TableView rows={tableRows} all={allRows} onAll={() => setAllRows(true)} />
        : mode === 'preview' ? <iframe title="preview" sandbox="" srcDoc={resp.bodyText} style={{ flex: 1, border: 0, background: '#fff' }} />
        : <><CodeView text={text} kind={isJson ? 'json' : isXml ? 'xml' : 'text'} fold={foldable} cmd={cmd} wrap={wrap} />
          {cut && <div className="row" style={{ padding: 8, borderTop: '1px solid var(--line)' }}><span className="muted">{recs ? <b data-testid="rec-count">{recs.shown.toLocaleString('en-US')} of {recs.total.toLocaleString('en-US')} records shown</b> : 'Only part is shown'} ({fmtBytes(SHOW_LIMIT)} of {fmtBytes(shown.length)}). Find covers only this part. The limit is in Settings → Requests &amp; history.</span><button className="btn sm" onClick={() => setFull(true)}>Show all</button></div>}</>}
    </div>
  );
}

const bytesOf = (b64) => { const t = atob(b64); const out = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i); return out; };
/** The name the server gives the file, else the last part of the address. */
export function fileNameOf(resp) {
  const cd = (resp.headers || []).find(([k]) => /^content-disposition$/i.test(k))?.[1] || ''; let n = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd)?.[1]; try { if (n) n = decodeURIComponent(n); } catch { n = ''; }
  n ||= /filename\s*=\s*"?([^";]+)"?/i.exec(cd)?.[1]; if (!n) { try { n = decodeURIComponent(new URL(resp.url).pathname.split('/').pop()); } catch { /* none */ } }
  n = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(-120).replace(/^\.+/, ''); return /\.\w{1,8}$/.test(n) ? n : 'response.bin';
}
export default function Response({ p, tab, setView, onExample, onClear, onMock }) {
  const view = tab.view || {}; const sub = view.res || 'body'; const setSub = (res) => setView({ res });
  const back = view.back && view.back.of === tab.resp ? view.back.n : 0; const setBack = (n) => setView({ back: n ? { n, of: tab.resp } : null });   // a new response shows itself
  // the last few responses of this request tab are kept in memory (not saved anywhere) so two sends can be compared
  const mem = useRef({ last: {}, past: {} });
  if (tab.resp && mem.current.last[tab.tid] !== tab.resp) { const prev = mem.current.last[tab.tid]; if (prev) mem.current.past[tab.tid] = [prev, ...(mem.current.past[tab.tid] || [])].slice(0, 5); mem.current.last[tab.tid] = tab.resp; }
  const past = mem.current.past[tab.tid] || [];
  const r = back ? past[back - 1] || tab.resp : tab.resp;
  const bare = (info, body) => <div className="col" style={{ flex: 1, minHeight: 0 }}><SectionBar title="Response" p={p} testid="resp-bar" info={info} />{!p.isMin && body}</div>;
  if (tab.running) return bare(<span className="muted">Sending…</span>, <div className="empty"><div className="col" style={{ alignItems: 'center', gap: 10 }}><Spinner />Sending request…</div></div>);
  if (tab.error) return bare(<span className="chip err">Failed</span>, <div className="empty"><div><div className="chip err" style={{ marginBottom: 10 }}>Request failed</div><div style={{ maxWidth: 480 }}>{tab.error}</div></div></div>);
  if (!r) return bare(null, <div className="empty"><div><Icon n="send" s={30} c="var(--muted)" /><div style={{ marginTop: 10 }}>Press <b>Send</b> (Ctrl+Enter) to get a response</div></div></div>);
  const cls = 's' + Math.min(5, Math.max(2, Math.floor(r.status / 100)));
  const passed = tab.tests.filter(t => t.pass).length;
  const cookies = r.headers.filter(([k]) => k === 'set-cookie').map(([, v]) => { const [nv, ...attrs] = v.split(';'); const i = nv.indexOf('='); return { name: nv.slice(0, i), value: nv.slice(i + 1), attrs: attrs.join(';').trim() }; });
  return (
    <div className="col" style={{ flex: 1, minHeight: 0 }}>
      <SectionBar title="Response" p={p} testid="resp-bar" info={<>
        <span className={'chip ' + cls} title="HTTP status">{r.status} {r.statusText}</span>
        <span className="muted" title={`Time to first byte: ${r.ttfbMs} ms`}>{r.timeMs} ms</span>
        <span className="muted">{fmtBytes(r.size)}</span>
        {r.redirected && <span className="chip info" title={r.url}>redirected</span>}
        {r.notForwarded && <span className="chip warn" data-testid="not-forwarded" title={`The redirect went to another site (${r.url}). These headers hold secrets, so they were not sent there: ${r.notForwarded.join(', ')}. To call that site with them, use its address directly.`}>{r.notForwarded.length === 1 ? r.notForwarded[0] : `${r.notForwarded.length} secret headers`} not sent on</span>}
        {past.length > 0 && <select className="sm" data-testid="past-responses" value={back} onChange={(e) => setBack(Number(e.target.value))} aria-label="Earlier responses" title="Responses you got earlier from this request (kept only while the app is open)">
          <option value={0}>Latest response</option>{past.map((p, i) => <option key={i} value={i + 1}>{`${i + 1} send${i ? 's' : ''} ago · ${p.status} · ${p.timeMs} ms · ${fmtBytes(p.size)}`}</option>)}</select>}
      </>}>
        {onMock && r.isText !== false && r.status > 0 && <button data-tour="mock-this" data-testid="mock-this" className="btn sm" title="Create a mock server that answers like this, with fake data" onClick={() => onMock(r)}><Icon n="server" s={12} />Mock this response</button>}
        {onExample && r.isText !== false && <button className="btn sm" title="Keep this response as a named example (used by Mock servers)" onClick={() => onExample(r)}><Icon n="save" s={12} />Save as example</button>}
        {onClear && <button className="btn sm" title="Clear this response" onClick={onClear}>Clear</button>}
      </SectionBar>
      {!p.isMin && <>
      {back > 0 && <div className="row" role="status" style={{ padding: '4px 12px', background: 'var(--panel2)', gap: 8 }}><span className="muted">Showing an earlier response.</span><button className="btn sm" onClick={() => setBack(0)}>Back to the latest</button></div>}
      {r.url && <div className="row" style={{ padding: '7px 12px 3px', gap: 6 }}><span className="muted" style={{ fontSize: 12 }}>Sent to</span><span className="muted ellipsis mono grow" style={{ fontSize: 12 }} title={r.url}>{r.url}</span></div>}
      {r.fault && <div className="row" role="alert" style={{ padding: '6px 12px', background: 'rgba(248,113,113,.12)', borderBottom: '1px solid var(--line)', gap: 8, alignItems: 'baseline' }}>
        <span className="chip err">SOAP Fault</span><b>{r.fault.code}</b><span className="grow">{r.fault.message}</span>{r.fault.detail && <span className="muted ellipsis" style={{ maxWidth: 260 }} title={r.fault.detail}>{r.fault.detail}</span>}</div>}
      <Tabs value={sub} onChange={setSub} tabs={[
        { id: 'body', label: 'Body' }, { id: 'headers', label: 'Headers', badge: r.headers.length },
        { id: 'cookies', label: 'Cookies', badge: cookies.length || null },
        { id: 'tests', label: tab.tests.length ? `Tests (${passed}/${tab.tests.length})` : 'Tests' }, { id: 'console', label: 'Console', badge: tab.logs.length || null }]} />
      {sub === 'body' && <BodyView key={tab.tid + ':' + back} resp={r} view={view} setView={setView} />}
      {sub === 'headers' && <div style={{ overflow: 'auto' }}><table className="kv"><tbody>{r.headers.map(([k, v], i) => <tr key={i}><td style={{ padding: '5px 10px', width: 220, fontWeight: 600 }}>{k}</td><td className="mono" style={{ padding: '5px 10px', wordBreak: 'break-all' }}>{v}</td></tr>)}</tbody></table></div>}
      {sub === 'cookies' && <CookieBar sent={r.cookiesSent} />}
      {sub === 'cookies' && (cookies.length ? <div style={{ overflow: 'auto' }}><table className="kv"><thead><tr><th>Name</th><th>Value</th><th>Attributes</th></tr></thead><tbody>{cookies.map((c, i) => <tr key={i}><td style={{ padding: '5px 10px' }}>{c.name}</td><td className="mono" style={{ padding: '5px 10px' }}>{c.value}</td><td className="muted" style={{ padding: '5px 10px' }}>{c.attrs}</td></tr>)}</tbody></table></div> : <div className="empty">No cookies were set</div>)}
      {sub === 'tests' && (tab.tests.length ? <div style={{ overflow: 'auto', padding: 10 }}>{tab.tests.map((t, i) => <div key={i} className="row" style={{ padding: '5px 4px', alignItems: 'flex-start' }}><span className={'chip ' + (t.pass ? 'ok' : 'err')}>{t.pass ? 'PASS' : 'FAIL'}</span><div><div>{t.name}</div>{t.error && <div className="muted mono" style={{ fontSize: 12 }}>{t.error}</div>}</div></div>)}</div> : <div className="empty"><div>{(tab.req.tests || '').trim() ? 'No tests ran for this response.' : 'This request has no tests yet.'}<div style={{ marginTop: 10 }}><button type="button" className="btn sm" data-testid="open-tests" onClick={() => setView({ req: 'tests' })}>{(tab.req.tests || '').trim() ? 'Show the tests' : 'Write a test'}</button></div></div></div>)}
      {sub === 'console' && (tab.logs.length ? <pre className="code">{tab.logs.map(l => `[${l.src || 'script'}] ${l.level}: ${l.text}`).join('\n')}</pre> : <div className="empty">Nothing logged</div>)}
      </>}
    </div>
  );
}
