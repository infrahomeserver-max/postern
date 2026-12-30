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
const covers = (a, b) => {
  if (a.method && a.method !== 'ANY' && a.method !== b.method) return false;
  if (a.soapOperation && a.soapOperation !== b.soapOperation) return false;
  if (a.soapAction && a.soapAction !== b.soapAction) return false;
  return coversPath(a.path, b.path);
};
/** { route id: the route above it that answers instead }. Switched-off routes do not count. */
export function clashes(routes = []) {
  const out = {}; const on = routes.filter((r) => r && r.enabled !== false);
  on.forEach((r, i) => { const above = on.slice(0, i).find((a) => covers(a, r)); if (above) out[r.id] = above; });
  return out;
}
export const routeLabel = (r) => (r.name ? `“${r.name}”` : r.soapOperation ? `SOAP ${r.soapOperation}` : `${r.method} ${r.path}`);
