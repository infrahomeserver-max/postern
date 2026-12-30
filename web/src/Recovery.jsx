import { useEffect, useState } from 'react';
import { api, download } from './api.js';
import { NAME } from './brand.js';
import { copyText } from './clip.js';
import { Icon, Modal, PasswordInput, Spinner, useToast } from './ui.jsx';

/** A code to write down, with Copy and Save as a file. */
export function CodeBox({ code, user, file }) {
  const [said, setSaid] = useState('');
  return <div className="code-box"><code data-testid="the-code">{code}</code>
    <button type="button" className="btn sm" onClick={async () => setSaid(await copyText(code) ? 'Copied' : 'Select it and press Ctrl+C')}><Icon n="copy" s={13} />{said || 'Copy'}</button>
    {file && <button type="button" className="btn sm" onClick={() => download(`postern-recovery-code-${user}.txt`, `${NAME} recovery code for “${user}”\n\n${code}\n\nUse it on the sign-in page under “Forgot password?”. It works once; you then get a new one.\nKeep this file somewhere other than this computer.\n`, 'text/plain')}><Icon n="download" s={13} />Save</button>}</div>;
}
/** Shown once after an account is made or a password was reset, before Postern opens. */
export function KeepCode({ code, user, reset, onDone }) {
  const [ok, setOk] = useState(false);
  return <form className="auth-card" data-testid="keep-code" onSubmit={(e) => { e.preventDefault(); onDone(); }}>
    <h1 style={{ marginTop: 0 }}>{reset ? 'Password changed' : 'Keep this code'}</h1>
    <p className="muted" style={{ marginTop: 0 }}>{reset ? 'Here is your new recovery code. The old one no longer works.' : 'If you forget your password, this code lets you choose a new one.'} It is shown only now.</p>
    <CodeBox code={code} user={user} file />
    <label className="row" style={{ gap: 8, margin: '4px 0 14px' }}><input type="checkbox" style={{ width: 'auto', margin: 0 }} checked={ok} onChange={(e) => setOk(e.target.checked)} data-testid="code-kept" />I have saved the code</label>
    <button className="btn primary" disabled={!ok}>Open {NAME}</button>
    <p style={{ textAlign: 'center', margin: '10px 0 0', fontSize: 12 }}><a href="#" style={{ color: 'var(--accent2)' }} onClick={(e) => { e.preventDefault(); onDone(); }}>Skip. I can make one later in Settings</a></p>
  </form>;
}
/** Forgot password on the sign-in page: a code and a new password. */
export function Forgot({ name, onBack, onDone }) {
  const [f, setF] = useState({ username: name || '', code: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => { e.preventDefault(); setErr(''); setBusy(true); try { onDone(await api('/auth/recover', { method: 'POST', body: f })); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  return <form className="auth-card" onSubmit={submit} data-testid="forgot">
    <h1 style={{ marginTop: 0 }}>Forgot password</h1>
    <p className="muted" style={{ margin: '0 0 8px' }}>Choose a new password with a code. Nothing you saved is lost. The code can be:</p>
    <ul className="muted auth-help">
      <li>your <b>recovery code</b>, shown when you made the account</li>
      <li>a <b>one-time code</b> from the person who made the first account here: Settings → Account &amp; security</li>
      <li>a one-time code you make on this computer, in a terminal: <code>postern --reset-password {f.username || 'username'}</code></li>
    </ul>
    <input autoFocus={!name} placeholder="Username" aria-label="Username" autoComplete="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
    <input autoFocus={!!name} className="mono" placeholder="Code, e.g. 7KQ2-M9XD-…" aria-label="Code" autoComplete="one-time-code" spellCheck={false} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
    <PasswordInput placeholder="New password (min 8 characters)" aria-label="New password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
    {err && <div className="err-text" role="alert">{err}</div>}
    <button className="btn primary" disabled={busy || !f.username || !f.code.trim() || f.password.length < 8}>{busy ? <Spinner /> : 'Change password and sign in'}</button>
    <p style={{ textAlign: 'center', marginBottom: 0 }}><a href="#" style={{ color: 'var(--accent2)' }} onClick={(e) => { e.preventDefault(); onBack(); }}>Back to sign in</a></p>
  </form>;
}
/** Settings → Account & security: your own recovery code, and for the first account a one-time code for someone else. */
export function RecoverySettings({ user }) {
  const [d, setD] = useState(null); const [ask, setAsk] = useState(null); const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [got, setGot] = useState(null); const toast = useToast();
  const load = () => api('/auth/recovery').then(setD).catch(() => {}); useEffect(() => { load(); }, []);
  const close = () => { setAsk(null); setPw(''); setErr(''); };
  const go = async (e) => {
    e?.preventDefault(); setBusy(true); setErr('');
    try { const r = ask.who ? await api('/auth/reset-code', { method: 'POST', body: { username: ask.who, password: pw } }) : await api('/auth/recovery', { method: 'POST', body: { password: pw } }); setGot(ask.who ? { ...r, who: ask.who } : { code: r.recovery }); close(); load(); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  if (!d) return <div className="skeleton" style={{ height: 50 }} />;
  return <div data-testid="recovery-settings">
    <p className="muted" style={{ marginTop: 0 }}>A recovery code lets you choose a new password on the sign-in page if you forget yours. It works once, and it does not need e-mail.</p>
    <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}><span className={'chip ' + (d.created ? 'ok' : 'warn')} data-testid="recovery-state">{d.created ? 'Made on ' + new Date(d.created).toLocaleDateString() : 'You have no recovery code yet'}</span>
      <button className="btn" data-testid="recovery-new" onClick={() => setAsk({})}>{d.created ? 'Make a new code' : 'Make a recovery code'}</button></div>
    {d.isAdmin && d.accounts.length > 0 && <div style={{ marginTop: 16 }}><b>Other people on this server</b>
      <p className="muted" style={{ margin: '4px 0 8px' }}>Make a one-time code for someone who forgot the password. It works for 15 minutes. Whoever has the code can sign in as that person, so give it only to them.</p>
      {d.accounts.map((a) => <div key={a} className="row" style={{ gap: 10, padding: '4px 0' }}><span className="ellipsis" style={{ width: 180 }}>{a}</span><button className="btn sm" data-testid="reset-code" onClick={() => setAsk({ who: a })}>One-time code…</button></div>)}</div>}
    {ask && <Modal title={ask.who ? `One-time code for ${ask.who}` : 'New recovery code'} onClose={close} footer={<><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy || !pw} onClick={go}>Make the code</button></>}>
      <form onSubmit={go}><p style={{ marginTop: 0 }}>Type your own password to go on.{!ask.who && d.created ? ' The old code stops working.' : ''}</p><PasswordInput autoFocus autoComplete="current-password" aria-label="Your password" value={pw} onChange={(e) => setPw(e.target.value)} />{err && <div className="err-text" role="alert" style={{ marginTop: 8 }}>{err}</div>}</form></Modal>}
    {got && <Modal title={got.who ? `One-time code for ${got.who}` : 'Your recovery code'} onClose={() => setGot(null)} footer={<button className="btn primary" onClick={() => { setGot(null); if (!got.who) toast('Recovery code saved. The old one no longer works.', 'success'); }}>Done</button>}>
      <p style={{ marginTop: 0 }}>{got.who ? `${got.who} chooses “Forgot password?” on the sign-in page and types this code. It works once, for ${got.minutes} minutes.` : 'Write it down or save it somewhere other than this computer. It is shown only now.'}</p><CodeBox code={got.code} user={got.who || user.username} file={!got.who} /></Modal>}
  </div>;
}
