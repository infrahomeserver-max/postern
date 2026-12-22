import { useState, useEffect } from 'react';

// What the desktop shell says the update is doing (it sends text only). Nothing outside the desktop app.
export const UPDATE_TEXT = {
  downloading: (s) => `Downloading Postern ${s.version}… ${s.pct}%` + (s.totalMb ? ` (${s.mb} of ${s.totalMb} MB${s.mbps ? ' · ' + s.mbps + ' MB/s' : ''})` : ''),
  verifying: (s) => `Checking the download (SHA-256)…`,
  available: (s) => `Postern ${s.version} is available.`,
  uptodate: (s) => `You are on the latest version${s.version ? ' (' + s.version + ')' : ''}.`,
  checkfailed: (s) => `Could not check for updates${s.message ? ': ' + s.message : '.'}`,
  authorizing: (s) => `Postern ${s.version} is downloaded and checked. Your system now asks for your administrator password in a window called "Authentication Required". That window is from your system, not from Postern, and Postern never sees the password. (If it does not appear, look for a terminal window.)`,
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
  const active = ['downloading', 'verifying', 'authorizing'].includes(st.phase);
  // `busy` = something is happening that the status bar should mention; a found update or a plain answer is not.
  const busy = !['idle', 'available', 'uptodate', 'checkfailed'].includes(st.phase);
  return { ...st, active, busy, text: UPDATE_TEXT[st.phase]?.(st) || '' };
}
// Progress bar + words, used in Settings → About and in the status bar.
export function UpdateProgress({ st, compact }) {
  if (!st.text) return null;
  const pct = st.phase === 'downloading' ? st.pct : st.phase === 'verifying' ? 100 : null;
  const bad = st.phase === 'failed';
  return (<span className="row" style={{ gap: 8, alignItems: 'center', minWidth: 0, flexWrap: compact ? undefined : 'wrap' }} role="status" aria-live="polite" data-testid="update-progress">
    {st.active && <span className={'sbar' + (pct === null ? ' ind' : '')} style={compact ? undefined : { width: 220 }}><div style={pct === null ? undefined : { width: pct + '%' }} /></span>}
    <span className={compact ? 'ellipsis' : ''} style={{ color: bad ? 'var(--err)' : undefined }}>{st.text}</span>
    {st.phase === 'failed' && st.command && !compact && <><code className="mono" data-testid="update-command">{st.command}</code><button className="btn sm" data-testid="update-copy" onClick={() => { try { navigator.clipboard.writeText(st.command); } catch { /* not allowed */ } }}>Copy</button></>}
    {st.phase === 'installed' && st.restartIn > 0 && window.posternShell?.restartNow && <button className="btn sm primary" data-testid="update-restart" onClick={() => window.posternShell.restartNow()}>Restart now</button>}
    {(st.phase === 'downloading' || st.phase === 'verifying') && window.posternShell?.cancelUpdate && <button className="btn sm" data-testid="update-cancel" onClick={() => window.posternShell.cancelUpdate()}>Cancel</button>}
  </span>);
}

// A soft two-note tone (made in the browser, no sound file), played once when a new version is found. Switch it off in Settings > About.
export const toneOn = () => { try { return localStorage.getItem('dh.updTone') !== '0'; } catch { return true; } };
export function chime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = new AC(); const t = c.currentTime;
    [[784, 0], [1175, 0.17]].forEach(([f, d]) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.1, t + d + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.6); o.connect(g); g.connect(c.destination); o.start(t + d); o.stop(t + d + 0.65); });
    setTimeout(() => { try { c.close(); } catch { /* ignore */ } }, 1500);
  } catch { /* no sound here */ }
}
let toned = '';
export function useUpdateTone(st) {
  useEffect(() => { if (st.phase === 'available' && st.fresh && toned !== st.version) { toned = st.version; if (toneOn()) chime(); } }, [st.phase, st.fresh, st.version]);
}

// The "new version" card in Settings > About: what is new, and the three things you can do. Nothing opens outside the app.
export function UpdateCard({ st, current }) {
  const sh = window.posternShell; const [busy, setBusy] = useState(false);
  const act = async (k) => { setBusy(true); try { await sh.updateAction(k); } finally { setBusy(false); } };
  const lines = String(st.notes || '').split('\n').map((l) => l.replace(/^•\s*/, '')).filter(Boolean);
  return (<div className="upd-card" data-testid="update-card" role="group" aria-label={`Postern ${st.version} is available`}>
    <div className="row" style={{ gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}><span className="upd-dot" aria-hidden="true" /><b>Postern {st.version} is available</b>{current && <span className="muted">You have {current}.</span>}</div>
    {lines.length > 0 && <ul className="upd-notes" data-testid="update-notes">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <button className="btn primary" data-testid="update-install" disabled={busy} onClick={() => act('install')}>{st.canSelf ? 'Install update' : 'Open download page'}</button>
      <button className="btn" data-testid="update-notes-btn" disabled={busy} onClick={() => act('notes')}>Release notes</button>
      <button className="btn ghost" data-testid="update-skip" disabled={busy} onClick={() => act('skip')}>Skip this version</button>
    </div>
  </div>);
}
