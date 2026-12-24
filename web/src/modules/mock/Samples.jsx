import { useState } from 'react';
import { useDocs, docsChanged } from '../../api.js';
import { copyWithToast } from '../../clip.js';
import { Icon, useToast, Spinner } from '../../ui.jsx';

const ROOT = `${location.origin}/sample/workday`;
const ENDPOINTS = [
  ['Periods', 'periods', 'Fiscal calendar, status Open/Closed'],
  ['Transactions', 'journals · transactions', 'Journals with lines, or flat transaction lines'],
  ['Balances', 'balances', 'Trial balance by company, account and period'],
  ['FX', 'fx-rates', 'Spot (daily), Average and Closing (monthly)'],
  ['Fixed assets', 'assets · asset-depreciation', 'Register with NBV, and monthly depreciation'],
];

const REST_NAME = 'Sample ERP (REST + reports)', SOAP_NAME = 'Sample ERP (SOAP)', ENV_NAME = 'Sample ERP';
let lastDone = null; // kept at module level: the list of what was added survives this view being rebuilt
export default function Samples({ onClose }) {
  const toast = useToast(); const cols = useDocs('collection'); const envs = useDocs('environment');
  const [busy, setBusy] = useState(false); const [done, setDoneState] = useState(lastDone); const setDone = (v) => { lastDone = v; setDoneState(v); };
  const copy = (t) => copyWithToast(t, toast);
  const present = !!(cols.items || []).some((c) => c.name === REST_NAME || c.name === 'Workday-Mock ERP (REST + reports)');
  const goRequests = () => dispatchEvent(new CustomEvent('postern:goto', { detail: 'api' }));
  const setup = async () => {
    setBusy(true);
    try {
      const { fromCollectionJson, envFromJson, importText } = await import('../api/convert.js');
      const get = async (u, text) => { const r = await fetch(u); if (!r.ok) throw new Error('Could not load ' + u); return text ? r.text() : r.json(); };
      const rest = fromCollectionJson(await get(`${ROOT}/export/collection.json?soap=0`));
      rest.name = REST_NAME; const old = (cols.items || []).find((c) => c.name === REST_NAME || c.name === 'Workday-Mock ERP (REST + reports)'); if (old) rest.id = old.id; // adding again refreshes your copy instead of duplicating it
      const wsdlUrl = `${ROOT}/ccx/service/dummy/Financial_Management/v1`;
      const soap = (await importText(await get(wsdlUrl, true), { baseUrl: wsdlUrl })).data;
      soap.name = SOAP_NAME; const oldS = (cols.items || []).find((c) => c.name === SOAP_NAME || c.name === 'Workday-Mock ERP (SOAP)'); if (oldS) soap.id = oldS.id;
      const withAuth = (items) => items.forEach(it => { if (it.type === 'folder') withAuth(it.items); else it.auth = { ...(it.auth || {}), type: 'basic', basic: { username: '{{clientId}}', password: '{{clientSecret}}' } }; });
      withAuth(soap.items);
      const env = envFromJson(await get(`${ROOT}/export/environment.json`)); env.name = ENV_NAME; const oldE = (envs.items || []).find((e) => e.name === ENV_NAME || e.name === 'Workday-Mock ERP'); if (oldE) env.id = oldE.id;
      await cols.save(rest, { immediate: true }); await cols.save(soap, { immediate: true }); await envs.save(env, { immediate: true }); docsChanged('collection'); docsChanged('environment');
      try { localStorage.setItem('dh.env', env.id); const m = JSON.parse(localStorage.getItem('dh.envByColl') || '{}'); m[rest.id] = env.id; m[soap.id] = env.id; localStorage.setItem('dh.envByColl', JSON.stringify(m)); } catch { /* private mode */ } dispatchEvent(new CustomEvent('postern:env-chosen', { detail: env.id })); // pick it so {{baseUrl}} etc. resolve straight away
      setDone({ cols: [rest.name, soap.name], env: env.name });
      toast('Added to your workspace', 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="grow" style={{ overflow: 'auto', padding: 24 }}>
      {onClose && <div style={{ maxWidth: 760, margin: '-8px auto 8px' }}><button className="btn sm ghost" data-testid="page-close" onClick={onClose}><Icon n="chevl" s={13} />Overview</button></div>}
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <h2 style={{ margin: '0 0 4px' }}>Sample ERP</h2>
        <p className="muted" style={{ marginTop: 0 }}>A ready-made test server with <b>generated dummy data</b> (no real data) for building and testing extractors: REST, report (RaaS-style) and SOAP, each with optional pagination.</p>
        <div className="row" style={{ gap: 8, margin: '12px 0', flexWrap: 'wrap' }}>
          {present
            ? <><button data-tour="sample-add" className="btn primary" onClick={goRequests}><Icon n="check" s={13} /> In your workspace · Open Requests</button>
              <button className="btn" onClick={setup} disabled={busy} title="Replaces your copy of the sample collections with a fresh one. Your own requests are not touched.">{busy ? <><Spinner /> Resetting…</> : 'Reset my copy'}</button></>
            : <button data-tour="sample-add" className="btn primary" onClick={setup} disabled={busy}>{busy ? <><Spinner /> Adding…</> : done ? <><Icon n="check" s={13} /> Added</> : <><Icon n="plus" s={13} /> Add to my workspace</>}</button>}
        </div>
        {done && <section data-testid="sample-added" style={{ border: '1px solid var(--ok)', borderRadius: 12, padding: 14, marginBottom: 14 }}>
          <b>Added to your workspace</b>
          <ul style={{ margin: '8px 0', paddingLeft: 18 }}>{done.cols.map((n) => <li key={n}>Collection: <b>{n}</b></li>)}<li>Environment: <b>{done.env}</b> (already selected)</li></ul>
          <div className="muted" style={{ marginBottom: 8 }}>Next: open Requests, run “Get token”, then any extractor.</div>
          <button className="btn primary" onClick={goRequests}>Open Requests</button>
        </section>}
        <details style={{ marginBottom: 14 }}><summary className="muted" style={{ cursor: 'pointer' }}>Use outside Postern</summary>
          <div className="row" style={{ gap: 8, margin: '8px 0', flexWrap: 'wrap' }}>
            <a className="btn" style={{ textDecoration: 'none', color: 'inherit' }} href={`${ROOT}/export/collection.json`} download="sample-erp.collection.json"><Icon n="download" s={13} />Collection file</a>
            <a className="btn" style={{ textDecoration: 'none', color: 'inherit' }} href={`${ROOT}/ccx/service/dummy/Financial_Management/v1`} target="_blank" rel="noreferrer"><Icon n="code" s={13} />WSDL (SOAP)</a>
          </div><span className="muted" style={{ fontSize: 12 }}>Import the collection file or the WSDL into any other API tool.</span></details>
        <div className="row" style={{ gap: 8, marginBottom: 14 }}><span className="muted">Base URL</span><code className="mono chip">{ROOT}</code><button className="btn sm ghost" onClick={() => copy(ROOT)}>Copy</button></div>
        <section style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, padding: 16, marginBottom: 14 }}>
          <b>Extractors</b>
          <table style={{ width: '100%', marginTop: 8, borderCollapse: 'collapse' }}><tbody>{ENDPOINTS.map(([a, b, c]) => <tr key={a}><td style={{ padding: '4px 0', width: 110 }}><b>{a}</b></td><td className="mono muted" style={{ width: 230 }}>{b}</td><td>{c}</td></tr>)}</tbody></table>
        </section>
        <section style={{ background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 12, padding: 16, marginBottom: 14, lineHeight: 1.7 }}>
          <b>How to call it</b>
          <div className="muted">Sign-in: <code>POST /ccx/oauth2/&lt;tenant&gt;/token</code> with <code>grant_type=client_credentials</code> and any client id/secret returns a Bearer token. Basic auth with any credentials also works; SOAP also accepts a WS-Security UsernameToken.</div>
          <div className="muted">REST: <code>/ccx/api/v1/&lt;tenant&gt;/periods | journals | transactions | balances | fx-rates | assets | asset-depreciation</code>, returns <code>{'{ total, data }'}</code>.</div>
          <div className="muted">Reports: <code>/ccx/service/customreport2/&lt;tenant&gt;/&lt;owner&gt;/&lt;Report&gt;?format=json|csv|simplexml</code>.</div>
          <div className="muted">SOAP: <code>/ccx/service/&lt;tenant&gt;/Financial_Management/v1</code> (GET for the WSDL). Operations: Get_Periods, Get_Journals, Get_Journal_Lines, Get_Trial_Balance, Get_Currency_Rates, Get_Assets, Get_Asset_Depreciation.</div>
          <div className="muted"><b>Pagination is optional.</b> REST/reports: <code>limit</code> + <code>offset</code> (or <code>page</code>). SOAP: <code>Response_Filter</code> with <code>Page</code>/<code>Count</code>, results report Total_Results and Total_Pages. Leave them off to get everything.</div>
          <div className="muted">Filters: <code>period</code> (2026-03 or FY2026-P03), <code>company</code> (US01, UK01, DE01, IN01), <code>status</code>, <code>from</code>/<code>to</code>, <code>account</code>, <code>rateType</code>, <code>quote</code>, <code>asOf</code>, <code>assetClass</code>.</div>
          <div className="muted">Test helpers: <code>rows=N</code> sets the data volume (10–20000 journals), <code>simulate=429|500|503|401|timeout</code> and <code>latency=ms</code> exercise retry and timeout handling. Data is deterministic, so repeated runs give the same results.</div>
        </section>
        <p className="muted">The shapes follow Workday's public conventions but are not guaranteed to match your tenant; compare with your real WSDL and reports before relying on field names.</p>
      </div>
    </div>
  );
}
