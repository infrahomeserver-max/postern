import { api, uid } from '../../api.js';
import { makeExecute, resolve } from '../../../../server/shared/reqcore.js';
export * from '../../../../server/shared/reqcore.js';

/* ---- sandbox (opaque-origin iframe; CSP forbids all network access) ---- */
let frame, ready, pendingRuns = new Map();
function ensureSandbox() {
  if (ready) return ready;
  ready = new Promise((resolveReady) => {
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.display = 'none'; frame.src = '/sandbox/runner.html';
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.ready) return resolveReady();
      const p = pendingRuns.get(e.data?.id); if (p) { pendingRuns.delete(e.data.id); clearTimeout(p.t); p.resolve(e.data); }
    };
    addEventListener('message', onMsg);
    document.body.appendChild(frame);
  });
  return ready;
}
function resetSandbox() { frame?.remove(); frame = null; ready = null; for (const p of pendingRuns.values()) p.resolve({ tests: [], logs: [], error: 'Script timed out (5s)', env: {}, globals: {}, vars: {}, headers: [] }); pendingRuns.clear(); }

export async function runScript(script, ctx) {
  if (!script?.trim()) return { tests: [], logs: [], error: '', env: {}, globals: {}, vars: {}, headers: [] };
  await ensureSandbox();
  return new Promise((resolveRun) => {
    const id = uid();
    const t = setTimeout(() => { resetSandbox(); }, 5000);
    pendingRuns.set(id, { resolve: resolveRun, t });
    frame.contentWindow.postMessage({ id, script, ctx }, '*');
  });
}

export const execute = makeExecute({ send: (body, { signal } = {}) => api('/http/send', { method: 'POST', signal, body }), runScript, loadXml: () => import('./xml.js') });

export async function fetchOAuthToken(o, vars) {
  const R = (s) => resolve(s, vars);
  const grant = o.grant || 'client_credentials';
  const pairs = [['grant_type', grant]];
  if (grant === 'password') pairs.push(['username', R(o.username || '')], ['password', R(o.password || '')]);
  if (grant === 'refresh_token') pairs.push(['refresh_token', R(o.refreshToken || '')]);
  const headers = [['Accept', 'application/json']];
  if (o.clientAuth === 'basic') headers.push(['Authorization', 'Basic ' + btoa(unescape(encodeURIComponent(`${R(o.clientId)}:${R(o.clientSecret)}`)))]);
  else { if (o.clientId) pairs.push(['client_id', R(o.clientId)]); if (o.clientSecret) pairs.push(['client_secret', R(o.clientSecret)]); }
  if (o.scope) pairs.push(['scope', R(o.scope)]);
  if (o.audience) pairs.push(['audience', R(o.audience)]);
  const r = await api('/http/send', { method: 'POST', body: { method: 'POST', url: R(o.tokenUrl), headers, body: { mode: 'urlencoded', pairs } } });
  let j = {}; try { j = JSON.parse(r.bodyText || '{}'); } catch { /* not JSON */ }
  if (r.status >= 400) throw new Error(`Token endpoint returned ${r.status}${j.error_description || j.error ? ': ' + (j.error_description || j.error) : ''}`);
  if (!j.access_token) throw new Error('No access_token in response');
  return { accessToken: j.access_token, refreshToken: j.refresh_token || '' };
}
