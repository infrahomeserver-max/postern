// Finds and removes secrets in saved items, for backups that are not locked with a password. Pure functions, no I/O.
// A removed value is replaced by MARK, so restoring the file later can keep the value that is still saved on this computer.
export const MARK = '__secret_removed__';

const NAME = /(pass(word|wd|phrase)?$|^pwd$|secret|token$|api[-_ ]?key|^key$|access[-_ ]?key|private[-_ ]?key|^authorization$|^proxy-authorization$|^cookie$|^set-cookie$|^x-.*(key|token|auth|secret)$|credential|^sig(nature)?$|^jwt$|^bearer$)/i;
const NOT = /(tokenurl|token_url|publickey|public[-_ ]key)$/i;
export const secretName = (k) => NAME.test(String(k || '').trim()) && !NOT.test(String(k || '').trim());
const onlyVars = (v) => /^\s*((bearer|basic)\s+)?(\{\{[^{}]+\}\}\s*)+$/i.test(v);        // "{{token}}" is a reference, not the secret itself
const AUTH_FIELDS = new Set(['password', 'token', 'secret', 'clientSecret', 'accessToken', 'consumerSecret', 'tokenSecret', 'secretKey', 'sessionToken', 'accessKey', 'consumerKey', 'refreshToken']);
const hide = (v) => (typeof v === 'string' && v !== '' && !onlyVars(v) ? MARK : v);
/** user:password@host and ?api_key=... inside a URL */
export const cleanUrl = (u) => String(u)
  .replace(/^([a-z][\w+.-]*:\/\/)([^/?#@\s:]*):([^/?#@\s]*)@/i, (m, p, user, pw) => (onlyVars(pw) ? m : `${p}${user}:${MARK}@`))
  .replace(/([?&])([^=&#]+)=([^&#]*)/g, (m, s, k, v) => { let name = k; try { name = decodeURIComponent(k); } catch { /* keep */ } return secretName(name) && v && !onlyVars(v) ? `${s}${k}=${MARK}` : m; });

function walk(v, inAuth) {
  if (Array.isArray(v)) return v.map((x) => walk(x, inAuth));
  if (!v || typeof v !== 'object') return v;
  const out = {};
  const pair = typeof v.key === 'string' && 'value' in v;                                  // a {key, value} row: header, query, variable
  for (const [k, x] of Object.entries(v)) {
    if (k === '__proto__') continue;
    if (pair && k === 'value') out[k] = v.secret === true || v.type === 'secret' || inAuth || secretName(v.key) ? hide(x) : x;
    else if (inAuth && AUTH_FIELDS.has(k) && typeof x === 'string') out[k] = hide(x);
    else if (typeof x === 'string' && k === 'url') out[k] = cleanUrl(x);
    else out[k] = walk(x, inAuth || k === 'auth');
  }
  return out;
}
export const stripSecrets = (doc) => walk(doc, false);
/** Plain name -> value maps (global variables). */
export const stripMap = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, secretName(k) ? hide(typeof v === 'string' ? v : String(v ?? '')) : v]));

const same = (list, x, i) => {
  if (!Array.isArray(list)) return undefined;
  if (x && typeof x === 'object') { if (x.id !== undefined) return list.find((y) => y?.id === x.id); if (x.key !== undefined) return list.find((y) => y?.key === x.key); }
  return list[i];
};
/** Puts back what MARK stands for from the item that is saved now; what is not known any more becomes empty. */
export function fillSecrets(doc, now) {
  if (typeof doc === 'string') {
    if (!doc.includes(MARK)) return doc;
    if (doc === MARK) return typeof now === 'string' ? now : '';
    return typeof now === 'string' && cleanUrl(now) === doc ? now : doc.replaceAll(MARK, '');
  }
  if (Array.isArray(doc)) return doc.map((x, i) => fillSecrets(x, same(now, x, i)));
  if (doc && typeof doc === 'object') return Object.fromEntries(Object.entries(doc).filter(([k]) => k !== '__proto__').map(([k, x]) => [k, fillSecrets(x, now && typeof now === 'object' ? now[k] : undefined)]));
  return doc;
}
