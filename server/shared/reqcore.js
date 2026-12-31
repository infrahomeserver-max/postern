// What a request is and how it is carried out. Used by the app (web/src/modules/api/engine.js) and by the terminal runner (server/cli), so both do the same.
export const uid = () => crypto.randomUUID().slice(0, 12);

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export const newRequest = (over = {}) => ({
  id: uid(), type: 'request', name: 'New Request', method: 'GET', url: '',
  params: [], headers: [],
  auth: { type: 'none', basic: { username: '', password: '' }, bearer: { token: '' }, apikey: { key: '', value: '', in: 'header' }, oauth2: { tokenUrl: '', clientId: '', clientSecret: '', scope: '', accessToken: '' },
    oauth1: { consumerKey: '', consumerSecret: '', token: '', tokenSecret: '', signatureMethod: 'HMAC-SHA1', addTo: 'header', realm: '', callback: '', verifier: '', timestamp: '', nonce: '', version: '1.0' } },
  body: { mode: 'none', rawType: 'json', raw: '', urlencoded: [], formdata: [], graphql: { query: '', variables: '' }, binary: null },
  soap: null, preScript: '', tests: '', settings: {}, // empty = use the defaults from Settings → Network
  ...over,
});

/** A WebSocket: the address, headers and sign-in of a normal request, plus the messages to send. */
export const newWsRequest = (over = {}) => newRequest({ name: 'New WebSocket', method: 'WS', url: '', ws: { message: '', protocols: '' }, ...over });

export const SOAP_NS = { '1.1': 'http://schemas.xmlsoap.org/soap/envelope/', '1.2': 'http://www.w3.org/2003/05/soap-envelope' };
export const soapTemplate = (v = '1.1') => `<soapenv:Envelope xmlns:soapenv="${SOAP_NS[v]}">\n   <soapenv:Header/>\n   <soapenv:Body>\n      \n   </soapenv:Body>\n</soapenv:Envelope>`;
export const newSoapRequest = (over = {}) => {
  const { soap, body, ...rest } = over; const r = newRequest({ name: 'New SOAP request', method: 'POST', ...rest });
  r.soap = { version: '1.1', action: '', operation: '', wsdl: '', service: '', port: '', ops: [], assertions: [{ id: uid(), type: 'nofault', enabled: true }], ...soap };
  r.body = { ...r.body, mode: 'raw', rawType: 'xml', raw: body?.raw ?? soapTemplate(r.soap.version) };
  return r;
};
export const isSoap = (r) => !!r?.soap;

const dyn = (k) => {
  switch (k) {
    case '$timestamp': return String(Math.floor(Date.now() / 1000));
    case '$isoTimestamp': return new Date().toISOString();
    case '$guid': case '$randomUUID': return crypto.randomUUID ? crypto.randomUUID() : uid();
    case '$randomInt': return String(Math.floor(Math.random() * 1000));
    default: return null;
  }
};
export function resolve(str, vars) {
  if (typeof str !== 'string' || !str.includes('{{')) return str;
  return str.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, k) => k.startsWith('$') ? (dyn(k) ?? m) : k in vars ? String(vars[k]) : m);
}
export const envToVars = (env) => Object.fromEntries((env?.values || []).filter(v => v.enabled !== false && v.key).map(v => [v.key, v.value]));

/* URL <-> params sync (enabled params live in the URL, disabled ones stay in the table) */
export function urlFromParams(url, params) {
  const base = url.split('?')[0].split('#')[0];
  const q = params.filter(p => p.enabled !== false && (p.key || p.value)).map(p => `${p.key}${p.value !== '' || p.key === '' ? '=' + p.value : ''}`).join('&');
  return q ? `${base}?${q}` : base;
}
export function paramsFromUrl(url, prev) {
  const i = url.indexOf('?');
  const q = i < 0 ? '' : url.slice(i + 1).split('#')[0];
  const enabled = q ? q.split('&').filter(Boolean).map(s => { const j = s.indexOf('='); return { key: j < 0 ? s : s.slice(0, j), value: j < 0 ? '' : s.slice(j + 1), enabled: true }; }) : [];
  return [...enabled, ...prev.filter(p => p.enabled === false)];
}

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/* Turn a saved request + variables into the exact wire request */
export function prepare(req, vars, extraHeaders = []) {
  const R = (s) => resolve(s, vars);
  const base = R(req.url.split('?')[0]);
  const qs = req.params.filter(p => p.enabled !== false && p.key).map(p => [R(p.key), R(p.value)]);
  const headers = req.headers.filter(h => h.enabled !== false && h.key).map(h => [R(h.key), R(h.value)]);
  for (const h of extraHeaders) if (h?.key) headers.push([R(h.key), R(h.value)]);
  const has = (n) => headers.some(([k]) => k.toLowerCase() === n.toLowerCase());
  if (req.soap) { // SOAP over HTTP is always POST; Content-Type and SOAPAction follow the SOAP version
    const act = R(req.soap.action || '');
    if (req.soap.version === '1.2') { if (!has('content-type')) headers.push(['Content-Type', `application/soap+xml; charset=utf-8${act ? `; action="${act}"` : ''}`]); }
    else { if (!has('content-type')) headers.push(['Content-Type', 'text/xml; charset=utf-8']); if (!has('soapaction')) headers.push(['SOAPAction', `"${act}"`]); }
    if (!has('accept')) headers.push(['Accept', 'text/xml, application/soap+xml, */*']);
  }
  const a = req.auth || { type: 'none' };
  if (a.type === 'basic') headers.push(['Authorization', 'Basic ' + btoa(unescape(encodeURIComponent(`${R(a.basic.username)}:${R(a.basic.password)}`)))]);
  else if (a.type === 'bearer' && a.bearer.token) headers.push(['Authorization', 'Bearer ' + R(a.bearer.token)]);
  else if (a.type === 'oauth2' && a.oauth2.accessToken) headers.push(['Authorization', 'Bearer ' + R(a.oauth2.accessToken)]);
  else if (a.type === 'apikey' && a.apikey.key) { if (a.apikey.in === 'query') qs.push([R(a.apikey.key), R(a.apikey.value)]); else headers.push([R(a.apikey.key), R(a.apikey.value)]); }

  let oauth1;
  if (a.type === 'oauth1' && a.oauth1) { // signed server-side at send time (timestamp/nonce are fresh on every call)
    const o = a.oauth1; oauth1 = { signatureMethod: o.signatureMethod, addTo: o.addTo, version: o.version || '1.0' };
    for (const k of ['consumerKey', 'consumerSecret', 'token', 'tokenSecret', 'realm', 'callback', 'verifier', 'timestamp', 'nonce']) if (o[k]) oauth1[k] = R(o[k]);
  }
  const b = req.body || { mode: 'none' };
  let body = { mode: 'none' };
  if (b.mode === 'raw') {
    body = { mode: 'raw', raw: R(b.raw) };
    if (!has('content-type')) headers.push(['Content-Type', { json: 'application/json', text: 'text/plain', xml: 'application/xml', html: 'text/html', js: 'application/javascript' }[b.rawType] || 'text/plain']);
  } else if (b.mode === 'graphql') {
    let variables; try { variables = b.graphql.variables?.trim() ? JSON.parse(R(b.graphql.variables)) : undefined; } catch { variables = undefined; }
    body = { mode: 'raw', raw: JSON.stringify({ query: R(b.graphql.query), variables }) };
    if (!has('content-type')) headers.push(['Content-Type', 'application/json']);
  } else if (b.mode === 'urlencoded') body = { mode: 'urlencoded', pairs: b.urlencoded.filter(p => p.enabled !== false && p.key).map(p => [R(p.key), R(p.value)]) };
  else if (b.mode === 'formdata') body = { mode: 'formdata', parts: b.formdata.filter(p => p.enabled !== false && p.key).map(p => p.type === 'file' ? { type: 'file', key: R(p.key), fileName: p.fileName, base64: p.base64 } : { type: 'text', key: R(p.key), value: R(p.value) }) };
  else if (b.mode === 'binary' && b.binary) body = { mode: 'binary', base64: b.binary.base64 };

  const qstr = qs.map(([k, v]) => `${encodeURIComponent(safeDecode(k))}=${encodeURIComponent(safeDecode(v))}`).join('&');
  let url = base.trim();
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  if (qstr) url += (url.includes('?') ? '&' : '?') + qstr;
  let sig;
  if (a.type === 'digest' && a.digest) sig = { type: 'digest', username: R(a.digest.username), password: R(a.digest.password) };
  else if (a.type === 'aws' && a.aws) sig = { type: 'aws', accessKey: R(a.aws.accessKey), secretKey: R(a.aws.secretKey), sessionToken: R(a.aws.sessionToken || ''), region: R(a.aws.region || 'us-east-1'), service: R(a.aws.service || 'execute-api') };
  else if (a.type === 'jwt' && a.jwt) { const j = a.jwt; sig = { type: 'jwt', alg: j.alg || 'HS256', secret: R(j.secret), secretIsBase64: !!j.secretIsBase64, payload: R(j.payload || '{}'), autoIat: j.autoIat !== false, expSeconds: Number(j.expSeconds) || 0, addTo: j.addTo || 'header', headerName: R(j.headerName || 'Authorization'), prefix: j.prefix ?? 'Bearer', queryName: R(j.queryName || 'token') }; }
  return { method: req.soap ? 'POST' : req.method, url, headers, body, oauth1, sig };
}

/* Full pipeline: pre-request script → resolve → send → tests. `scope` holds env + globals and is mutated by scripts. */
/** send(wire): one call through the server; runScript(script, ctx): the sandbox; loadXml(): the SOAP checks, only when a request needs them. */
export const makeExecute = ({ send, runScript, loadXml }) => async function execute(req, scope, { signal } = {}) {
  if (req.ws) throw new Error('This is a WebSocket. Open it in Requests and press Connect');
  const apply = (r) => {
    for (const [k, v] of Object.entries(r.env)) { if (v === null) delete scope.env[k]; else scope.env[k] = v; }
    for (const [k, v] of Object.entries(r.globals)) { if (v === null) delete scope.globals[k]; else scope.globals[k] = v; }
    Object.assign(scope.vars, Object.fromEntries(Object.entries(r.vars).filter(([, v]) => v !== null)));
  };
  const logs = [];
  const pre = await runScript(req.preScript, { env: scope.env, globals: scope.globals, vars: scope.vars, request: { name: req.name, url: req.url, method: req.method, headers: req.headers.map(h => [h.key, h.value]) } });
  apply(pre); logs.push(...pre.logs.map(l => ({ ...l, src: 'pre-request' })));
  if (pre.error) logs.push({ level: 'error', text: 'Pre-request script: ' + pre.error });
  const vars = { ...scope.globals, ...scope.env, ...scope.vars };
  const prepared = prepare(req, vars, pre.headers);
  const s = req.settings || {};
  const resp = await send({ ...prepared, timeoutMs: s.timeoutMs, followRedirects: s.followRedirects, verifySsl: s.verifySsl, cookies: s.cookies }, { signal });
  let tests = [];
  if (req.soap) {
    const { runSoapAssertions, parseFault, looksXml } = await loadXml();
    try { resp.fault = looksXml(resp) ? parseFault(resp.bodyText) : null; } catch { resp.fault = null; }
    tests.push(...runSoapAssertions(req.soap.assertions, resp, (x) => resolve(x, { ...scope.globals, ...scope.env, ...scope.vars }), (k, v) => { scope.env[k] = v; }));
  }
  if (req.tests?.trim()) {
    const r = await runScript(req.tests, { env: scope.env, globals: scope.globals, vars: scope.vars, response: resp, request: { name: req.name, url: prepared.url, method: prepared.method, headers: prepared.headers } });
    apply(r); tests = [...tests, ...r.tests]; logs.push(...r.logs.map(l => ({ ...l, src: 'tests' })));
    if (r.error) { tests.push({ name: 'Script error', pass: false, error: r.error }); }
  }
  return { resp, tests, logs, prepared };
};

/* Collection tree helpers */
export const walk = (items, fn, trail = []) => items.forEach(it => { fn(it, trail); if (it.type === 'folder') walk(it.items, fn, [...trail, it]); });
export const mapTree = (items, fn) => items.map(it => { const n = fn(it); return n.type === 'folder' ? { ...n, items: mapTree(n.items, fn) } : n; });
export const filterTree = (items, pred) => items.filter(it => pred(it)).map(it => it.type === 'folder' ? { ...it, items: filterTree(it.items, pred) } : it);
export const countRequests = (items) => items.reduce((n, it) => n + (it.type === 'folder' ? countRequests(it.items) : 1), 0);
export const flatRequests = (items) => { const out = []; walk(items, (it, t) => it.type === 'request' && !it.ws && out.push({ req: it, path: t.map(x => x.name).join(' / ') })); return out; };
