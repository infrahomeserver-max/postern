// Routes are tried from top to bottom and the first match answers. A route whose every call is already taken by one above it never answers.
const segs = (p) => String(p || '/').split('?')[0].split('/').filter(Boolean);
/** Does pattern `a` match every address that pattern `b` matches? */
export function coversPath(a, b) {
  const x = segs(a), y = segs(b);
  for (let i = 0; i < x.length; i++) {
    if (x[i] === '*') return true;
    if (y[i] === undefined || y[i] === '*') return false;
    if (!x[i].startsWith(':') && x[i] !== y[i]) return false;
  }
  return x.length === y.length;
}
/** A route that remembers records takes every method, for its own address and for one record below it. */
const remembers = (r) => r.store?.enabled === true && !/^\s*</.test(r.body || '') && !r.soapOperation && !r.soapAction;
const covers = (a, b) => {
  if (remembers(a) && !b.soapOperation && !b.soapAction) { const y = segs(b.path); return coversPath(a.path, b.path) || (y.length > 0 && !(!/[:*]/.test(b.path || '') && !remembers(b)) && coversPath(a.path, y.slice(0, -1).join('/'))); }
  if (a.method && a.method !== 'ANY' && a.method !== b.method) return false;
  if (a.soapOperation && a.soapOperation !== b.soapOperation) return false;
  if (a.soapAction && a.soapAction !== b.soapAction) return false;
  return coversPath(a.path, b.path);
};
/** The switched-on route that would answer instead when a new one is added at the end, or null. */
export const takenBy = (routes = [], fresh) => routes.find((r) => r && r.enabled !== false && covers(r, fresh)) || null;
/** The same path with a number, the first one that is free: /orders → /orders-2, /orders/:id → /orders-2/:id */
export function freePath(routes, method, path) {
  const s = String(path || '/').split('/'); let at = s.length - 1; while (at > 0 && (!s[at] || s[at] === '*' || s[at].startsWith(':'))) at--;
  const word = at > 0 ? s[at].replace(/-\d+$/, '') : 'new'; for (let n = 1; n < 1000; n++) { const p = at > 0 ? [...s.slice(0, at), n === 1 ? s[at] : `${word}-${n}`, ...s.slice(at + 1)].join('/') : `/${word}${n === 1 ? '' : '-' + n}`; if (!takenBy(routes, { method, path: p })) return p; }
  return path;
}
/** { route id: the route above it that answers instead }. Switched-off routes do not count. */
export function clashes(routes = []) {
  const out = {}; const on = routes.filter((r) => r && r.enabled !== false);
  on.forEach((r, i) => { const above = on.slice(0, i).find((a) => covers(a, r)) || (remembers(r) ? null : on.slice(i + 1).find((a) => remembers(a) && covers(a, r))); if (above) out[r.id] = above; });
  return out;
}
export const routeLabel = (r) => (r.name ? `“${r.name}”` : r.soapOperation ? `SOAP ${r.soapOperation}` : `${r.method} ${r.path}`);
