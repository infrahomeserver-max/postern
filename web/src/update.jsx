import { useState, useEffect } from 'react';

// What the desktop shell says the update is doing (it sends text only). Nothing outside the desktop app.
export const UPDATE_TEXT = {
  downloading: (s) => `Downloading Postern ${s.version}… ${s.pct}%` + (s.totalMb ? ` (${s.mb} of ${s.totalMb} MB${s.mbps ? ' · ' + s.mbps + ' MB/s' : ''})` : ''),
  verifying: (s) => `Checking the download (SHA-256)…`,
  authorizing: () => 'Waiting for your administrator password… (in the system window, or in a terminal window if the system one is blocked)',
  installed: (s) => `Postern ${s.version} is installed.` + (s.restartIn > 0 ? ` Restarting in ${s.restartIn} s…` : ' Restarting…'),
  cancelled: () => 'Update cancelled. Nothing was installed.',
  failed: (s) => `The update was not installed${s.message ? ': ' + s.message : '.'}`,
};
export function useUpdateState() {
  const [st, setSt] = useState({ phase: 'idle' });
  useEffect(() => {
    const sh = window.posternShell; if (!sh?.onUpdateState) return undefined;
    let live = true; sh.getUpdateState?.().then((s) => { if (live && s?.phase) setSt(s); }).catch(() => {});
    const off = sh.onUpdateState((s) => setSt(s));
    return () => { live = false; off?.(); };
  }, []);
  useEffect(() => { if (st.phase !== 'failed' && st.phase !== 'cancelled') return undefined; const t = setTimeout(() => setSt({ phase: 'idle' }), 20000); return () => clearTimeout(t); }, [st]);
  const active = ['downloading', 'verifying', 'authorizing'].includes(st.phase);
  return { ...st, active, text: UPDATE_TEXT[st.phase]?.(st) || '' };
}
// Progress bar + words, used in Settings → About and in the status bar.
export function UpdateProgress({ st, compact }) {
  if (!st.text) return null;
  const pct = st.phase === 'downloading' ? st.pct : st.phase === 'verifying' ? 100 : null;
  const bad = st.phase === 'failed';
  return (<span className="row" style={{ gap: 8, alignItems: 'center', minWidth: 0 }} role="status" aria-live="polite" data-testid="update-progress">
    {st.active && <span className={'sbar' + (pct === null ? ' ind' : '')} style={compact ? undefined : { width: 220 }}><div style={pct === null ? undefined : { width: pct + '%' }} /></span>}
    <span className={compact ? 'ellipsis' : ''} style={{ color: bad ? 'var(--err)' : undefined }}>{st.text}</span>
    {st.phase === 'installed' && st.restartIn > 0 && window.posternShell?.restartNow && <button className="btn sm primary" data-testid="update-restart" onClick={() => window.posternShell.restartNow()}>Restart now</button>}
    {(st.phase === 'downloading' || st.phase === 'verifying') && window.posternShell?.cancelUpdate && <button className="btn sm" data-testid="update-cancel" onClick={() => window.posternShell.cancelUpdate()}>Cancel</button>}
  </span>);
}
