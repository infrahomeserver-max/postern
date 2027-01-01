// Project files of SOAP test tools (XML): reading one gives a collection, writing one makes the requests of a collection available there.
import { uid, newRequest, newSoapRequest, resolve } from '../../../../server/shared/reqcore.js';
import { readXml, kids, kid, textOf, esc } from '../../xmlread.js';

const NS = 'http://eviware.com/soapui/config';   // the namespace those files must have; without it the tool refuses them
export const isSoapProject = (t) => /<(?:[\w.-]+:)?soapui-project[\s>]/.test(t.slice(0, 4000));
const vars = (s) => String(s ?? '').replace(/\$\{(?:#\w+#)?([\w.-]+)\}/g, '{{$1}}');   // ${#Project#host} → {{host}}
const back = (s) => String(s ?? '').replace(/\{\{([\w.-]+)\}\}/g, '${#Project#$1}');
const clean = (s) => s.replace(/\r\n?/g, '\n').replace(/\\r\\n?|\\n/g, '\n');
function headersOf(call) {
  const set = kids(kid(call, 'settings'), 'setting').find((s) => /request-headers$/.test(s.attrs.id || '')); if (!set?.text.trim()) return [];
  try { const x = readXml(set.text.trim().startsWith('<xml-fragment') ? set.text.trim() : `<x>${set.text.trim()}</x>`); const all = []; const walk = (n) => { if (n.name === 'entry' && n.attrs.key) all.push({ key: n.attrs.key, value: vars(n.attrs.value), enabled: true }); n.kids.forEach(walk); }; walk(x); return all; } catch { return []; }
}
const signIn = (r, call) => { const c = kid(call, 'credentials'); const u = textOf(c, 'username'), p = textOf(c, 'password'); if (u) { r.auth.type = 'basic'; r.auth.basic = { username: vars(u), password: vars(p) }; } return r; };
const folder = (name, items) => ({ id: uid(), type: 'folder', name, items });

/** → { collection, variables, notes }. Requests come along; test cases, scripts and load tests do not. */
export function fromSoapProject(text) {
  const root = readXml(text); if (root.name !== 'soapui-project') throw new Error('This is not a project file'); const items = []; const notes = []; let n = 0;
  for (const i of kids(root, 'interface')) {
    const type = i.attrs.type || ''; const ends = kids(kid(i, 'endpoints'), 'endpoint').map((e) => e.text.trim()).filter(Boolean);
    if (kids(i, 'operation').length || /Wsdl/i.test(type)) {
      const version = i.attrs.soapVersion === '1_2' ? '1.2' : '1.1'; const wsdl = /^https?:/i.test(i.attrs.definition || '') ? i.attrs.definition : ''; const ops = kids(i, 'operation').map((o) => o.attrs.name || '');
      items.push(folder(i.attrs.name || 'SOAP', kids(i, 'operation').flatMap((o) => { const calls = kids(o, 'call'); return (calls.length ? calls : [null]).map((c) => { n++; const r = newSoapRequest({ name: (o.attrs.name || 'Operation') + (calls.length > 1 ? ` · ${c.attrs.name || ''}` : ''), url: vars(textOf(c, 'endpoint') || ends[0] || ''), headers: headersOf(c), soap: { version, action: o.attrs.action || '', operation: o.attrs.name || '', wsdl, service: '', port: '', ops: ops.length <= 60 ? ops : [] }, ...(c && textOf(c, 'request') ? { body: { raw: vars(clean(textOf(c, 'request'))) } } : {}) }); return signIn(r, c); }); })));
    } else {
      const base = vars(i.attrs.basePath).replace(/\/$/, ''); const list = [];
      const params = (x) => kids(kid(x, 'parameters'), 'parameter').map((p) => ({ name: textOf(p, 'name'), value: vars(textOf(p, 'value') || textOf(p, 'default')), style: textOf(p, 'style') || 'QUERY' }));
      const walk = (res, path, above) => {
        const full = path + (res.attrs.path ? '/' + vars(res.attrs.path).replace(/^\/+/, '') : ''); const own = [...above, ...params(res)];
        for (const me of kids(res, 'method')) for (const q of kids(me, 'request').length ? kids(me, 'request') : [null]) {
          n++; const mine = Object.fromEntries(kids(kid(q, 'parameters'), 'entry').map((e) => [e.attrs.key, vars(e.attrs.value)])); const ps = [...own, ...params(me)].map((p) => ({ ...p, value: mine[p.name] ?? p.value })); const qs = ps.filter((p) => p.style === 'QUERY').map((p) => ({ key: p.name, value: p.value, enabled: p.value !== '' })); const hs = ps.filter((p) => p.style === 'HEADER').map((p) => ({ key: p.name, value: p.value, enabled: true }));
          let url = vars(textOf(q, 'endpoint') || ends[0] || '').replace(/\/$/, '') + base + full; for (const p of ps.filter((x) => x.style === 'TEMPLATE')) url = url.replace(new RegExp(`\\{${p.name.replace(/[^\w.-]/g, '.')}\\}`, 'g'), () => p.value || `{{${p.name}}}`);
          const on = qs.filter((p) => p.enabled); const r = newRequest({ name: `${res.attrs.name || full || '/'}${q && kids(me, 'request').length > 1 ? ` · ${q.attrs.name}` : ''}`, method: (me.attrs.method || 'GET').toUpperCase(), url: url + (on.length ? '?' + on.map((p) => `${p.key}=${p.value}`).join('&') : ''), params: qs, headers: [...hs, ...headersOf(q)] });
          const body = textOf(q, 'request'); if (body) { r.body.mode = 'raw'; r.body.raw = vars(clean(body)); const mt = q.attrs.mediaType || ''; r.body.rawType = /xml/.test(mt) ? 'xml' : /json/.test(mt) || /^[[{]/.test(body) ? 'json' : 'text'; } list.push(signIn(r, q));
        }
        kids(res, 'resource').forEach((c) => walk(c, full, own));
      };
      kids(i, 'resource').forEach((r) => walk(r, '', [])); if (list.length) items.push(folder(i.attrs.name || 'REST', list));
    }
  }
  if (!n) throw new Error('This project has no requests'); const suites = kids(root, 'testSuite').length; if (suites) notes.push(`${suites} test suite${suites === 1 ? '' : 's'} left out: only requests are read`);
  return { collection: { id: uid(), name: root.attrs.name || 'Imported project', items, description: '' }, variables: kids(kid(root, 'properties'), 'property').map((p) => ({ key: textOf(p, 'name'), value: textOf(p, 'value') })).filter((v) => v.key), notes };
}

const cdata = (s) => `<![CDATA[${String(s ?? '').replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>`;
const settings = (headers) => { const h = (headers || []).filter((x) => x.enabled !== false && x.key); return h.length ? `<con:settings><con:setting id="com.eviware.soapui.impl.wsdl.WsdlRequest@request-headers">${esc(`<xml-fragment>${h.map((x) => `<con:entry key="${esc(x.key)}" value="${esc(back(x.value))}" xmlns:con="${NS}"/>`).join('')}</xml-fragment>`)}</con:setting></con:settings>` : '<con:settings/>'; };
// A password goes into the file only as a variable, the same rule as in the other exports.
const login = (a) => (a?.type === 'basic' ? `<con:credentials><con:username>${esc(back(a.basic.username))}</con:username><con:password>${/^\s*\{\{[^{}]+\}\}\s*$/.test(a.basic.password || '') ? esc(back(a.basic.password)) : ''}</con:password><con:authType>Preemptive</con:authType></con:credentials>` : '<con:credentials/>');
/** The requests of a collection as a project file, or '' when it holds none that fit. `values` fills the project properties; secrets are left empty. */
export function toSoapProject(c, values = {}, secret = () => false) {
  const soap = [], rest = []; const walk = (l) => l.forEach((x) => (x.type === 'folder' ? walk(x.items) : x.ws ? null : (x.soap ? soap : rest).push(x))); walk(c.items); if (!soap.length && !rest.length) return '';
  const used = new Set(); const see = (o) => { for (const m of JSON.stringify(o).matchAll(/\{\{([\w.-]+)\}\}/g)) used.add(m[1]); }; [...soap, ...rest].forEach((r) => see([r.url, r.headers, r.body.raw, r.auth?.basic]));
  const groups = new Map(); for (const r of soap) { const k = [r.soap.service || 'Service', r.soap.version, r.soap.wsdl].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const wsdl = [...groups.values()].map((l) => { const s = l[0].soap, name = s.port || s.service || c.name; const ops = new Map(); l.forEach((r) => { const k = r.soap.operation || r.name; if (!ops.has(k)) ops.set(k, []); ops.get(k).push(r); });
    return `<con:interface xsi:type="con:WsdlInterface" wsaVersion="NONE" name="${esc(name)}" type="wsdl" bindingName="{}${esc(name)}" soapVersion="${s.version === '1.2' ? '1_2' : '1_1'}" anonymous="optional" definition="${esc(s.wsdl)}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><con:settings/><con:definitionCache/><con:endpoints>${[...new Set(l.map((r) => r.url))].map((u) => `<con:endpoint>${esc(back(u))}</con:endpoint>`).join('')}</con:endpoints>${[...ops].map(([op, rs]) => `<con:operation isOneWay="false" action="${esc(rs[0].soap.action)}" name="${esc(op)}" bindingOperationName="${esc(op)}" type="Request-Response" inputName="" receivesAttachments="false" sendsAttachments="false" anonymous="optional"><con:settings/>${rs.map((r) => `<con:call name="${esc(r.name)}">${settings(r.headers)}<con:encoding>UTF-8</con:encoding><con:endpoint>${esc(back(r.url))}</con:endpoint><con:request>${cdata(back(r.body.raw))}</con:request>${login(r.auth)}</con:call>`).join('')}</con:operation>`).join('')}</con:interface>`; });
  const hosts = new Map(); for (const r of rest) { const m = /^((?:https?:\/\/)?[^/?#]+)([^?#]*)/i.exec(r.url || '') || ['', '', '']; if (!hosts.has(m[1])) hosts.set(m[1], []); hosts.get(m[1]).push([r, m[2] || '/']); }
  const restX = [...hosts].map(([host, l]) => `<con:interface xsi:type="con:RestService" wadlVersion="http://wadl.dev.java.net/2009/02" name="${esc(back(host) || c.name)}" type="rest" basePath="" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><con:settings/><con:definitionCache/><con:endpoints><con:endpoint>${esc(back(host))}</con:endpoint></con:endpoints>${l.map(([r, path]) => { const qs = (r.params || []).filter((p) => p.key && p.enabled !== false); const body = r.body.mode === 'raw' ? r.body.raw : r.body.mode === 'urlencoded' ? (r.body.urlencoded || []).filter((x) => x.enabled !== false && x.key).map((x) => `${x.key}=${x.value}`).join('&') : ''; const mt = r.body.mode === 'urlencoded' ? 'application/x-www-form-urlencoded' : r.body.rawType === 'xml' ? 'application/xml' : 'application/json';
    return `<con:resource name="${esc(r.name)}" path="${esc(back(path))}"><con:settings/><con:parameters/><con:method name="${esc(r.name)}" method="${esc(r.method)}"><con:settings/><con:parameters>${qs.map((p) => `<con:parameter><con:name>${esc(p.key)}</con:name><con:value>${esc(back(p.value))}</con:value><con:style>QUERY</con:style><con:default>${esc(back(p.value))}</con:default></con:parameter>`).join('')}</con:parameters><con:request name="Request 1" mediaType="${mt}" postQueryString="false">${settings(r.headers)}<con:endpoint>${esc(back(host))}</con:endpoint><con:request>${body ? cdata(back(body)) : ''}</con:request>${login(r.auth)}<con:parameters>${qs.map((p) => `<con:entry key="${esc(p.key)}" value="${esc(back(p.value))}"/>`).join('')}</con:parameters></con:request></con:method></con:resource>`; }).join('')}</con:interface>`);
  const props = [...used].map((k) => `<con:property><con:name>${esc(k)}</con:name><con:value>${esc(secret(k) ? '' : resolve(String(values[k] ?? ''), values))}</con:value></con:property>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<con:soapui-project name="${esc(c.name)}" resourceRoot="" xmlns:con="${NS}"><con:settings/>${wsdl.join('')}${restX.join('')}<con:properties>${props}</con:properties><con:wssContainer/></con:soapui-project>\n`;
}
