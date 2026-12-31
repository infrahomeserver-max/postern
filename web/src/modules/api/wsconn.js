// The WebSocket connections of the open request tabs. They live outside the screen, so another tab or another section does not end them.
import { useSyncExternalStore } from 'react';
import { api } from '../../api.js';

const NONE = { state: 'closed', events: [], error: '' }; const conns = new Map(), subs = new Set(); const KEEP = 1000;
const put = (tid, p) => { conns.set(tid, { ...(conns.get(tid) || NONE), ...p }); for (const f of subs) f(); };
export const connOf = (tid) => conns.get(tid) || NONE;
export const useConn = (tid) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => connOf(tid));

export async function connect(tid, spec) {
  if (connOf(tid).state !== 'closed') return; const ctrl = new AbortController(); put(tid, { state: 'connecting', error: '', ctrl, id: null });
  let id; try { ({ id } = await api('/ws', { method: 'POST', body: spec, signal: ctrl.signal })); } catch (e) { put(tid, { state: 'closed', error: e.name === 'AbortError' ? '' : e.message }); return; }
  if (!conns.has(tid)) { api('/ws/' + id, { method: 'DELETE' }).catch(() => {}); return; } put(tid, { state: 'open', id });
  let after = 0, misses = 0; while (connOf(tid).id === id) {
    try { const r = await api(`/ws/${id}?after=${after}`); misses = 0; if (connOf(tid).id !== id) return; if (r.events.length) { after = r.events.at(-1).n; put(tid, { events: [...connOf(tid).events, ...r.events.map((e) => ({ ...e, k: id + e.n }))].slice(-KEEP) }); } if (r.state === 'closed') { put(tid, { state: 'closed', id: null }); return; } }
    catch (e) { if (e.status || ++misses > 5) { if (connOf(tid).id === id) put(tid, { state: 'closed', id: null, error: e.status === 404 ? 'The connection was closed' : e.message }); return; } await new Promise((r) => setTimeout(r, 700)); }
  }
}
export function disconnect(tid) { const c = connOf(tid); if (c.state === 'connecting') c.ctrl?.abort(); else if (c.id) api('/ws/' + c.id, { method: 'DELETE' }).catch(() => {}); }
export const sendMessage = (tid, text) => api(`/ws/${connOf(tid).id}/send`, { method: 'POST', body: { text } });
export const clearLog = (tid) => put(tid, { events: [], error: '' });
/** The tab was closed. */
export function drop(tid) { if (!conns.has(tid)) return; disconnect(tid); conns.delete(tid); for (const f of subs) f(); }
