// Collection and environment files: read and written by the app and by the terminal runner.
import { uid, newRequest, newSoapRequest } from './reqcore.js';

const kv = (arr = []) => arr.map(x => ({ key: x.key ?? '', value: x.value ?? '', enabled: !x.disabled }));
const execToStr = (e) => Array.isArray(e?.exec) ? e.exec.join('\n') : (e?.exec || '');

/* ---------------- Collection JSON v2.x ---------------- */
function pmAuth(a) {
  const out = newRequest().auth;
  if (!a) return out;
  const get = (arr, k) => String((Array.isArray(arr) ? arr.find(x => x?.key === k)?.value : arr?.[k]) ?? '');   // a list of pairs, or an object in older files
  if (a.type === 'bearer') { out.type = 'bearer'; out.bearer.token = get(a.bearer, 'token'); }
  else if (a.type === 'basic') { out.type = 'basic'; out.basic = { username: get(a.basic, 'username'), password: get(a.basic, 'password') }; }
  else if (a.type === 'apikey') { out.type = 'apikey'; out.apikey = { key: get(a.apikey, 'key'), value: get(a.apikey, 'value'), in: get(a.apikey, 'in') === 'query' ? 'query' : 'header' }; }
  else if (a.type === 'digest') { out.type = 'digest'; out.digest = { username: get(a.digest, 'username'), password: get(a.digest, 'password') }; }
  else if (a.type === 'awsv4') { out.type = 'aws'; const g = (k) => get(a.awsv4, k); out.aws = { accessKey: g('accessKey'), secretKey: g('secretKey'), region: g('region') || 'us-east-1', service: g('service') || 'execute-api', sessionToken: g('sessionToken') }; }
  else if (a.type === 'oauth1') { out.type = 'oauth1'; const g = (k) => get(a.oauth1, k); out.oauth1 = { ...out.oauth1, consumerKey: g('consumerKey'), consumerSecret: g('consumerSecret'), token: g('token'), tokenSecret: g('tokenSecret'), signatureMethod: g('signatureMethod') || 'HMAC-SHA1', realm: g('realm'), timestamp: g('timestamp'), nonce: g('nonce'), version: g('version') || '1.0', addTo: String(g('addParamsToHeader')) === 'false' ? 'query' : 'header' }; }
  else if (a.type === 'oauth2') { out.type = 'oauth2'; out.oauth2.accessToken = get(a.oauth2, 'accessToken'); out.oauth2.tokenUrl = get(a.oauth2, 'accessTokenUrl'); out.oauth2.clientId = get(a.oauth2, 'clientId'); out.oauth2.clientSecret = get(a.oauth2, 'clientSecret'); out.oauth2.scope = get(a.oauth2, 'scope'); }
  return out;
}
/* What the common file format has no place for (SOAP details and checks, sign-in kinds, request settings, WebSocket) travels in "_postern". */
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const plainOf = (o, d = 0) => (Array.isArray(o) ? o.slice(0, 500).map((v) => plainOf(v, d + 1)) : isObj(o) ? (d > 6 ? {} : Object.fromEntries(Object.entries(o).filter(([k]) => k !== '__proto__').map(([k, v]) => [k, plainOf(v, d + 1)]))) : o);
function ownPart(p) {
  if (!isObj(p)) return {}; const out = {}; const x = plainOf(p);
  if (isObj(x.soap)) out.soap = { ...newSoapRequest().soap, ...x.soap, assertions: Array.isArray(x.soap.assertions) ? x.soap.assertions.filter(isObj) : [], ops: Array.isArray(x.soap.ops) ? x.soap.ops.filter((o) => typeof o === 'string') : [] };
  if (isObj(x.ws)) out.ws = { message: String(x.ws.message ?? ''), protocols: String(x.ws.protocols ?? '') };
  if (isObj(x.auth) && typeof x.auth.type === 'string') { const d = newRequest().auth; out.auth = { ...d }; for (const [k, v] of Object.entries(x.auth)) if (k === 'type' || isObj(v)) out.auth[k] = k === 'type' ? v : { ...d[k], ...v }; }
  if (isObj(x.settings)) { out.settings = {}; for (const k of ['followRedirects', 'verifySsl', 'cookies']) if (typeof x.settings[k] === 'boolean') out.settings[k] = x.settings[k]; if (Number.isFinite(x.settings.timeoutMs)) out.settings.timeoutMs = x.settings.timeoutMs; }
  return out;
}
// Secrets are left out of the file unless they are a {{variable}}: the value then stays in the environment.
const SECRETS = ['password', 'secret', 'secretKey', 'sessionToken', 'clientSecret', 'accessToken', 'refreshToken'];
const noSecrets = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, SECRETS.includes(k) && typeof v === 'string' && !/^\s*\{\{[^{}]+\}\}\s*$/.test(v) ? '' : v]));
const COMMON_AUTH = ['none', 'basic', 'bearer', 'apikey', 'oauth1'];
function ownOf(it) {
  const o = {}; if (it.soap) { const { wsdlKey: _k, ...soap } = it.soap; o.soap = soap; } if (it.ws) o.ws = it.ws; if (!COMMON_AUTH.includes(it.auth.type)) o.auth = { type: it.auth.type, [it.auth.type]: noSecrets(it.auth[it.auth.type]) };
  const st = Object.fromEntries(Object.entries(it.settings || {}).filter(([, v]) => v !== undefined)); if (Object.keys(st).length) o.settings = st; return Object.keys(o).length ? o : undefined;
}
/* A collection and its folders can hold sign-in and scripts for everything inside. Postern keeps those on each request, so they are put there: the nearest sign-in counts, scripts run from the outside in. */
const scriptOf = (x, n) => (x.event || []).filter((e) => e?.listen === n).map((e) => execToStr(e.script)).filter((t) => t.trim()).join('\n');
const inside = (up, x, what) => ({ auth: x.auth ? x.auth : up.auth, pre: [...up.pre, ...(scriptOf(x, 'prerequest') ? [[what, scriptOf(x, 'prerequest')]] : [])], test: [...up.test, ...(scriptOf(x, 'test') ? [[what, scriptOf(x, 'test')]] : [])] });
const stack = (outer, own) => [...outer.map(([from, t]) => `// from ${from.replace(/\s+/g, ' ')}\n{\n${t}\n}`), own].filter((t) => t.trim()).join('\n\n');
const textIn = (d) => (typeof d === 'string' ? d : d?.content || '');
const rawOf = (u) => { if (typeof u === 'string') return u; if (!u) return ''; if (u.raw) return u.raw; const host = Array.isArray(u.host) ? u.host.join('.') : u.host || ''; const path = Array.isArray(u.path) ? u.path.map((x) => (typeof x === 'string' ? x : x?.value || '')).join('/') : u.path || ''; return (u.protocol ? u.protocol + '://' : '') + host + (u.port ? ':' + u.port : '') + (path ? '/' + String(path).replace(/^\//, '') : ''); };
const exampleIn = (e) => ({ name: e.name || String(e.code || 200), status: Number(e.code) || 200, headers: (Array.isArray(e.header) ? kv(e.header) : []).filter((h) => h.key && !/^(content-length|content-encoding|transfer-encoding|connection|date)$/i.test(h.key)), body: String(e.body ?? '').slice(0, 200000) });
function pmItem(it, up = { auth: null, pre: [], test: [] }) {
  if (it.item) { const mine = inside(up, it, `folder ${it.name || ''}`); return { id: uid(), type: 'folder', name: it.name || 'Folder', items: it.item.map((x) => pmItem(x, mine)) }; }
  const r = typeof it.request === 'string' ? { url: it.request } : it.request || {};
  let url = rawOf(r.url); for (const v of (typeof r.url === 'object' && r.url?.variable) || []) if (v?.key && v.value) url = url.replace(new RegExp(`/:${String(v.key).replace(/[^\w.-]/g, '.')}(?=[/?#]|$)`), () => '/' + v.value);   // /orders/:id with a value → /orders/7
  const q = typeof r.url === 'object' ? kv(r.url.query) : [];
  const b = r.body || {};
  const body = newRequest().body;
  if (b.mode === 'raw') { body.mode = 'raw'; body.raw = b.raw || ''; const l = b.options?.raw?.language; body.rawType = ['json', 'xml', 'html', 'javascript', 'text'].includes(l) ? (l === 'javascript' ? 'js' : l) : 'text'; }
  else if (b.mode === 'urlencoded') { body.mode = 'urlencoded'; body.urlencoded = kv(b.urlencoded); }
  else if (b.mode === 'formdata') { body.mode = 'formdata'; body.formdata = (b.formdata || []).map(x => ({ key: x.key, value: x.value ?? '', type: x.type === 'file' ? 'text' : 'text', enabled: !x.disabled })); }
  else if (b.mode === 'graphql') { body.mode = 'graphql'; body.graphql = { query: b.graphql?.query || '', variables: b.graphql?.variables || '' }; }
  const ev = (n) => execToStr((it.event || []).find(e => e.listen === n)?.script);
  const headers = Array.isArray(r.header) ? kv(r.header) : [];
  const own = ownPart(it._postern);
  return newRequest({ name: it.name || 'Request', method: (r.method || 'GET').toUpperCase(), url: url.split('?')[0] + (q.length ? '?' + q.filter(p => p.enabled).map(p => `${p.key}=${p.value}`).join('&') : (url.includes('?') ? '?' + url.split('?')[1] : '')), params: q.length ? q : paramsOf(url), headers, auth: pmAuth(r.auth || up.auth), body, preScript: stack(up.pre, ev('prerequest')), tests: stack(up.test, ev('test')), ...(textIn(r.description) ? { description: textIn(r.description) } : {}), ...((it.response || []).length ? { examples: it.response.filter((e) => e && typeof e === 'object').slice(0, 50).map(exampleIn) } : {}), ...own });
}
export const paramsOf = (url) => { const i = url.indexOf('?'); return i < 0 ? [] : url.slice(i + 1).split('&').filter(Boolean).map(s => { const j = s.indexOf('='); return { key: j < 0 ? s : s.slice(0, j), value: j < 0 ? '' : s.slice(j + 1), enabled: true }; }); };

export function fromCollectionJson(json) {
  const top = inside({ auth: null, pre: [], test: [] }, json, 'the collection');
  return { id: uid(), name: json.info?.name || 'Imported collection', items: (json.item || []).map((x) => pmItem(x, top)), description: textIn(json.info?.description) };
}
/** Variables that live in the collection file itself: the app makes an environment of them, the terminal runner uses them as defaults. */
export const collectionVars = (json) => (json?.variable || []).filter((v) => v?.key && !v.disabled).map((v) => ({ key: String(v.key), value: String(v.value ?? ''), enabled: true, ...(v.type === 'secret' ? { secret: true } : {}) }));
/** What a collection file holds that cannot come along, in words for the person. */
export function leftOut(json) {
  let files = 0; const kinds = new Set(); const walk = (x, up) => { const a = x.auth || x.request?.auth || up; if (x.item) return x.item.forEach((y) => walk(y, a)); const r = x.request || {}; if (r.body?.mode === 'file' || (r.body?.formdata || []).some((f) => f?.type === 'file')) files++; if (a && !['noauth', 'bearer', 'basic', 'apikey', 'oauth1', 'oauth2', 'digest', 'awsv4'].includes(a.type)) kinds.add(a.type); }; walk(json, null);
  return [...(files ? [`${files} request${files === 1 ? ' sends' : 's send'} a file: choose it again`] : []), ...(kinds.size ? [`sign-in not taken over: ${[...kinds].join(', ')}`] : [])];
}
export function envFromJson(json) {
  return { id: uid(), name: json.name || 'Imported environment', values: (json.values || []).map(v => ({ key: v.key, value: v.value ?? '', enabled: v.enabled !== false, secret: v.type === 'secret' })) };
}

/* ---------------- Exporters ---------------- */
// Other tools build the address from its parts and ignore `raw`, so the parts have to be there.
const urlParts = (url) => { const m = /^(?:([a-z][\w+.-]*):\/\/)?([^/?#]*)([^?#]*)/i.exec(String(url || '').trim()) || []; if (!m[2] && !m[3]) return {}; const p = /^(.*):(\d+)$/.exec(m[2] || ''); return { ...(m[1] ? { protocol: m[1] } : {}), host: [p ? p[1] : m[2]], ...(p ? { port: p[2] } : {}), ...(m[3] ? { path: m[3].replace(/^\//, '').split('/') } : {}) }; };
function toPmItem(it) {
  if (it.type === 'folder') return { name: it.name, item: it.items.map(toPmItem) };
  const b = it.body, a = it.auth;
  const body = b.mode === 'raw' ? { mode: 'raw', raw: b.raw, options: { raw: { language: b.rawType === 'js' ? 'javascript' : b.rawType } } }
    : b.mode === 'urlencoded' ? { mode: 'urlencoded', urlencoded: b.urlencoded.map(x => ({ key: x.key, value: x.value, disabled: x.enabled === false })) }
    : b.mode === 'formdata' ? { mode: 'formdata', formdata: b.formdata.map(x => ({ key: x.key, value: x.value, type: 'text', disabled: x.enabled === false })) }
    : b.mode === 'graphql' ? { mode: 'graphql', graphql: b.graphql } : undefined;
  const auth = a.type === 'bearer' ? { type: 'bearer', bearer: [{ key: 'token', value: a.bearer.token, type: 'string' }] }
    : a.type === 'basic' ? { type: 'basic', basic: [{ key: 'username', value: a.basic.username }, { key: 'password', value: a.basic.password }] }
    : a.type === 'oauth1' ? { type: 'oauth1', oauth1: [['consumerKey', a.oauth1.consumerKey], ['consumerSecret', a.oauth1.consumerSecret], ['token', a.oauth1.token], ['tokenSecret', a.oauth1.tokenSecret], ['signatureMethod', a.oauth1.signatureMethod], ['realm', a.oauth1.realm], ['addParamsToHeader', a.oauth1.addTo !== 'query'], ['version', a.oauth1.version]].map(([key, value]) => ({ key, value })) }
    : a.type === 'digest' ? { type: 'digest', digest: [{ key: 'username', value: a.digest?.username || '' }, { key: 'password', value: noSecrets(a.digest).password || '' }] }
    : a.type === 'apikey' ? { type: 'apikey', apikey: [{ key: 'key', value: a.apikey.key }, { key: 'value', value: a.apikey.value }, { key: 'in', value: a.apikey.in }] } : undefined;
  const event = [];
  if (it.preScript) event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: it.preScript.split('\n') } });
  if (it.tests) event.push({ listen: 'test', script: { type: 'text/javascript', exec: it.tests.split('\n') } });
  return {
    name: it.name, ...(it.examples?.length ? { response: it.examples.map((e) => ({ name: e.name, code: e.status, status: '', header: (e.headers || []).map((h) => ({ key: h.key, value: h.value })), body: e.body || '' })) } : {}), _postern: ownOf(it), event: event.length ? event : undefined,
    request: { method: it.method, description: it.description || undefined, header: it.headers.map(h => ({ key: h.key, value: h.value, disabled: h.enabled === false })), body, auth, url: { raw: it.url, ...urlParts(it.url), query: it.params.map(p => ({ key: p.key, value: p.value, disabled: p.enabled === false })) } },
  };
}
export const toCollectionJson = (c) => ({ info: { name: c.name }, item: c.items.map(toPmItem) });
export const envToJson = (e) => ({ name: e.name, values: e.values.map(v => ({ key: v.key, value: v.value, enabled: v.enabled !== false, type: v.secret ? 'secret' : 'default' })) });
