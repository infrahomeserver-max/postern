/* Who can reach this computer's mocks right now: polled once, shared by the status bar, the rail, the mock list and the window title. */
import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { api } from './api.js';
import { useToast } from './ui.jsx';

const NetCtx = createContext(null);
export const useNet = () => useContext(NetCtx) || { act: null, mode: 'local', refresh: () => {} };
const BASE_TITLE = 'Postern — API, SOAP & SFTP workspace';
export const MODE_LABEL = { off: 'Nobody', local: 'This computer only', lan: 'My network', internet: 'Internet' };

/** One line for the status bar. */
export function chipText(a) {
  if (!a) return '';
  if (a.mode === 'off') return 'Mock server: off';
  if (!a.listening) return 'Mock port not running';
  if (a.mode === 'internet') return `INTERNET · ${a.exposed} exposed`;
  if (a.mode === 'lan') return `LAN · ${a.exposed} shared`;
  return 'Mocks: this computer only';
}
export const chipTone = (a) => (!a ? 'off' : a.mode === 'off' ? 'off' : !a.listening ? 'bad' : a.mode === 'internet' ? 'internet' : a.mode === 'lan' ? 'lan' : 'off');

const alertsOn = () => { try { return localStorage.getItem('dh.notify') !== '0'; } catch { return true; } };   // on unless switched off in Settings
const notify = (title, body) => { if (!alertsOn()) return; try { if (window.posternShell?.notify) window.posternShell.notify(title, body); else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body }); } catch { /* not allowed here */ } };
const wantsNewCallerAlerts = () => { try { return localStorage.getItem('dh.notifyNew') === '1'; } catch { return false; } };

export function NetProvider({ children }) {
  const toast = useToast(); const [act, setAct] = useState(null); const prev = useRef(null); const seen = useRef(null);
  const refresh = useCallback(() => api('/public/activity').then(setAct).catch(() => {}), []);
  useEffect(() => { refresh(); const iv = setInterval(refresh, 10_000); window.addEventListener('postern-public', refresh); return () => { clearInterval(iv); window.removeEventListener('postern-public', refresh); }; }, [refresh]);
  useEffect(() => {
    if (!act) return;
    document.title = act.mode === 'internet' ? `${BASE_TITLE} · INTERNET` : act.mode === 'lan' ? `${BASE_TITLE} · LAN` : BASE_TITLE;
    const p = prev.current; prev.current = act.mode;
    if (p && p !== 'internet' && act.mode === 'internet') { toast('Your mocks can now be reached from the internet', 'warn'); notify('Postern: internet access is on', 'Mocks that require a key can be reached from public addresses.'); }
    if (p === 'internet' && act.mode !== 'internet') { const expired = act.expiredAt && Date.now() - act.expiredAt < 30_000; toast(expired ? 'Internet access ended (time limit reached)' : 'Internet access is off', 'success'); if (expired) notify('Postern: internet access ended', 'The time limit you chose has passed. Mocks are back to the local network only.'); }
    // optional: tell me when a caller I have not seen before shows up
    if (seen.current === null) seen.current = new Set(act.callers || []);
    else if (wantsNewCallerAlerts()) { for (const c of act.callers || []) if (!seen.current.has(c)) { seen.current.add(c); toast(`New caller on your mocks: ${c}`, 'info'); notify('Postern: new caller', c); } }
    else for (const c of act.callers || []) seen.current.add(c);
  }, [act, toast]);
  useEffect(() => () => { document.title = BASE_TITLE; }, []);
  return <NetCtx.Provider value={{ act, mode: act?.mode || 'local', refresh }}>{children}</NetCtx.Provider>;
}

const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`; };
export function tipText(a) {
  if (!a) return '';
  const netMode = a.mode === 'lan' || a.mode === 'internet';
  const lines = [a.mode === 'off' ? 'The mock server is switched off. Mocks still work on this computer at their app address' : a.mode === 'internet' ? 'Reachable from the internet (mocks that require a key)' : a.mode === 'lan' ? 'Reachable from computers on your local network' : 'Only this computer can reach your mocks'];
  if (a.mode !== 'off') lines.push(a.listening ? `Mock port ${a.port}` : `Not running: ${a.error || 'unknown error'}`);
  if (netMode) lines.push(`${a.shared} shared mock${a.shared === 1 ? '' : 's'}${a.unkeyed ? `, ${a.unkeyed} without a key (not reachable from the internet)` : ''}`);
  if (a.internetUntil) lines.push(`Internet access ends ${new Date(a.internetUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  else if (a.mode === 'internet') lines.push('Internet access stays on until you switch it off');
  const r = a.recent; if (netMode) lines.push(r.calls ? `${r.calls} call${r.calls === 1 ? '' : 's'} from ${r.callers} caller${r.callers === 1 ? '' : 's'} in the last 5 minutes; last ${ago(r.last.t)} from ${r.last.caller || r.last.ip}` : 'No calls from other computers in the last 5 minutes');
  if (r.blocked) lines.push(`${r.blocked} refused in the last 5 minutes`);
  return lines.join('\n');
}

/** The chip in the status bar. Click to open the settings page. */
export function NetChip({ onOpen }) {
  const { act } = useNet(); if (!act) return null; const tone = chipTone(act);
  return <button type="button" className={'netchip ' + tone} onClick={onOpen} title={tipText(act)} aria-label={'Mock sharing: ' + chipText(act)}><span className="ndot" />{chipText(act)}{(act.mode === 'lan' || act.mode === 'internet') && act.recent.calls > 0 ? ` · ${act.recent.calls} call${act.recent.calls === 1 ? '' : 's'}` : ''}</button>;
}

/** Shown on every screen while a real API is being recorded, so it is never forgotten. */
export function RecordChip({ onOpen }) {
  const { act } = useNet(); const r = act?.recording; if (!r?.on) return null;
  return <button type="button" className="netchip rec" data-testid="rec-chip" onClick={onOpen} title={`Calls to ${r.host} are being recorded. Click to look or stop.`}><span className="ndot" />Recording {r.host}{r.calls ? ` · ${r.calls} call${r.calls === 1 ? '' : 's'}` : ''}</button>;
}

/** A thin red bar across the window while the internet can reach the mocks. */
export function NetBanner({ onOpen }) {
  const { act } = useNet(); if (!act || act.mode !== 'internet') return null;
  const until = act.internetUntil ? `until ${new Date(act.internetUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'until you switch it off';
  return <div className="netbanner" role="alert"><b>Internet access is on</b><span>Mocks that require a key can be reached from public addresses, {until}.</span><button className="btn sm" onClick={onOpen}>Manage</button></div>;
}

/** Per-mock marker in the mock list. */
export function MockNetBadge({ mock }) {
  const { mode, act } = useNet(); if (!act) return null;
  const hasKey = ((mock.keys?.length || 0) + (mock.key ? 1 : 0)) > 0 && mock.requireKey === true;
  if (mock.enabled === false) return null;
  if (!mock.shared) return <span className="mbadge" title="Only this computer can call this mock">private</span>;
  if (!mock.publicPath) return <span className="mbadge warn" title="Shared, but it has no public path, so others cannot find it">no path</span>;
  if (mode === 'off') return <span className="mbadge" title="Marked as shared, but the mock server is switched off">shared · off</span>;
  if (mode === 'local') return <span className="mbadge" title="Marked as shared, but the network mode is This computer only">shared · off</span>;
  if (mode === 'internet') return hasKey ? <span className="mbadge internet" title="Reachable from the internet with a key">internet</span> : <span className="mbadge lan" title="Reachable on the local network. Not reachable from the internet because it does not require a key">LAN · no key</span>;
  return <span className="mbadge lan" title="Reachable on the local network">LAN</span>;
}
