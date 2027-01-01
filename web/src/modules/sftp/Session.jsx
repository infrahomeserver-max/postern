import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from 'react';
import { setJob } from '../../status.js';
import { api, uid, fmtBytes } from '../../api.js';
import { Icon, Modal, useToast, Spinner } from '../../ui.jsx';
import { usePanel, SectionBar, FindBox, useStep } from '../../panels.jsx';
import { copyWithToast } from '../../clip.js';
import { useDialogs } from '../../dialogs.jsx';
import Pane, { join } from './Pane.jsx';
import { Editor, Preview } from './Viewer.jsx';
import { usePrefs, ACTIONS, extOf } from './prefs.js';
import { useColumns } from './columns.js';
import { isFtp } from './SiteDialog.jsx';
import Compare from './Compare.jsx';
import { useTxOptions, SpeedLimit, FilterButton } from './TxOptions.jsx';
import { nameFilter } from '../../../../server/namefilter.js';

const ACTIVE = ['queued', 'running', 'waiting', 'paused'], ENDED = ['done', 'error', 'cancelled'];

const dirCache = new Map(); // `${key}:${path}` → items; shown instantly while the fresh listing loads (stale-while-revalidate)
function useDir(fetcher, initial, key) {
  const [s, setS] = useState({ path: initial, items: null, loading: true, error: '' });
  const seq = useRef(0);
  const go = useCallback(async (path) => {
    const n = ++seq.current; const hit = dirCache.get(key + ':' + path);
    setS(p => ({ path: hit ? path : p.path, items: hit || p.items, loading: true, error: '' }));
    try {
      const r = await fetcher(path);
      if (dirCache.size > 200) dirCache.delete(dirCache.keys().next().value);
      dirCache.set(key + ':' + r.path, r.items);
      if (n === seq.current) setS({ path: r.path, items: r.items, loading: false, error: '' });
    } catch (e) { if (n === seq.current) { dirCache.delete(key + ':' + path); setS(p => ({ ...p, loading: false, error: e.message })); } }
  }, [fetcher, key]);
  return [s, go];
}


function PickApp({ ctx, onClose, onPick }) {
  const [q, setQ] = useState(''); const list = ctx.all.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Modal title={`Open ${ctx.it.name} with`} onClose={onClose} footer={<><button type="button" className="btn" onClick={() => onPick('choose')}>Browse…</button><span className="grow" /><button type="button" className="btn" onClick={onClose}>Cancel</button></>}>
      <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an app" aria-label="Find an app" style={{ width: '100%', marginBottom: 8 }} onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) onPick(list[0].id); }} />
      <div className="app-list" role="listbox" aria-label="Apps">{list.map((a) => <button key={a.id} type="button" role="option" aria-selected="false" className="mi" onClick={() => onPick(a.id)}><Icon n="panel" s={13} />{a.name}</button>)}{!list.length && <div className="muted" style={{ padding: 10 }}>No app with that name.</div>}</div>
    </Modal>);
}
function ChooseAction({ ctx, label, onClose, onPick }) {
  const acts = [['transfer', label], ['edit', ACTIONS.edit], ['preview', 'Preview']];
  return (
    <Modal title={`Open ${ctx.it.name} with…`} onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>Cancel</button>}>
      <div className="col" style={{ gap: 6 }}>{acts.map(([a, l]) => <button key={a} className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => onPick(a)}>{l}</button>)}</div>
      <p className="muted" style={{ marginTop: 10 }}>Set a default per file type in Settings → File transfer.</p>
    </Modal>);
}

const oldLog = (() => { try { return localStorage.getItem('dh.txLog') === '0' ? 'min' : ''; } catch { return ''; } })();   // folded in 0.2.52 stays folded
const has = (text, words) => { const t = text.toLowerCase(); return words.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w)); };
const loadView = () => { try { return JSON.parse(localStorage.getItem('dh.txView') || '{}'); } catch { return {}; } };

export default function Session({ sess, localEnabled, active, onClose }) {
  const { sid } = sess;
  const toast = useToast(); const dlg = useDialogs();
  const [log, setLog] = useState(() => [{ t: Date.now(), text: `Connected to ${sess.name}`, kind: 'ok' }]);
  const addLog = useCallback((text, kind = '') => setLog(l => [...l.slice(-299), { t: Date.now(), text, kind }]), []);
  const cols = useColumns(); const wantChanged = useRef(false); wantChanged.current = cols.on.includes('ctime') && !isFtp(sess.protocol); const told = useRef(false);
  const rawRemote = useCallback((p) => api(`/sftp/${sid}/list?path=${encodeURIComponent(p)}${wantChanged.current ? '&changed=1' : ''}`).then((r) => { if (r.changed === false && !told.current) { told.current = true; toast('This server does not report when files were changed: it allows file transfer only, no commands.', 'info', { ms: 7000 }); } return r; }), [sid]); // eslint-disable-line
  const [zone, setZone] = useState(null); const askZone = useCallback(async () => { try { const { zone: z } = await api(`/sftp/${sid}/zone`); setZone(z); if (!z) toast('This server does not say its time zone: it allows file transfer only, no commands.', 'info', { ms: 7000 }); return z; } catch (e) { toast(e.message, 'error'); return null; } }, [sid]); // eslint-disable-line
  useEffect(() => { if (cols.zone === 'server' && !zone && !isFtp(sess.protocol)) api(`/sftp/${sid}/zone`).then((r) => setZone(r.zone)).catch(() => {}); }, [cols.zone]); // eslint-disable-line
  const rawLocal = useCallback((p) => api(`/local/list?path=${encodeURIComponent(p)}`), []);
  const logged = useCallback((fn, who) => async (p) => {
    addLog(`${who}Listing directory ${p}`);
    try { const r = await fn(p); addLog(`${who}Directory listing successful (${r.items.length} item${r.items.length === 1 ? '' : 's'})`, 'ok'); return r; }
    catch (e) { addLog(`${who}Error: ${e.message}`, 'err'); throw e; }
  }, [addLog]);
  const remoteFetch = useMemo(() => logged(rawRemote, ''), [logged, rawRemote]);
  const localFetch = useMemo(() => logged(rawLocal, 'Local: '), [logged, rawLocal]);
  const logP = usePanel('txlog', { size: 92, min: 40, max: 700, mode: oldLog }), queueP = usePanel('txqueue', { size: 150, min: 50, max: 700 });
  const [logFind, setLogFind] = useState(''); const [qFind, setQFind] = useState('');
  const logBox = useRef(null); useEffect(() => { const el = logBox.current; if (el) el.scrollTop = el.scrollHeight; }, [log, logP.mode, logP.size]); // eslint-disable-line
  const [remote, goRemote] = useDir(remoteFetch, sess.cwd, sid);
  const [remote2, goRemote2] = useDir(remoteFetch, sess.cwd, sid);
  const [local, goLocal] = useDir(localFetch, '/', 'local');
  const [sel, setSelAll] = useState({ local: new Set(), remote: new Set(), remote2: new Set() });
  const setSel = (id) => (v) => setSelAll(s => ({ ...s, [id]: typeof v === 'function' ? v(s[id]) : v }));
  const [statusR, setStatusR] = useState({}); const [queue, setQueue] = useState([]); const [viewer, setViewer] = useState(null);
  const { actionFor } = usePrefs(); const [verify, setVerify] = useState(false); const [choose, setChoose] = useState(null);
  const [vw, setVw] = useState(() => loadView());
  const setView = (p) => setVw(v => { const n = { ...v, ...p }; try { localStorage.setItem('dh.txView', JSON.stringify(n)); } catch { /* */ } return n; });
  const dirV = vw.dir === 'v' ? 'v' : 'h'; const ratio = Math.min(0.8, Math.max(0.2, Number(vw.ratio) || 0.5)); const splitRef = useRef(null);
  const startSplit = (e) => { e.preventDefault(); const r = splitRef.current.getBoundingClientRect(); const move = (ev) => setView({ ratio: dirV === 'h' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height }); const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); };
  const mode = vw.mode === 'rr' ? 'rr' : vw.mode === 'r' ? 'r' : vw.mode === 'lr' && localEnabled ? 'lr' : localEnabled ? 'lr' : 'r';
  const order = mode === 'lr' ? ['local', 'remote'] : mode === 'rr' ? ['remote', 'remote2'] : ['remote'];
  if (vw.flip && order.length > 1) order.reverse();
  const st = { local, remote, remote2 }; const refs = useRef({}); refs.current = { local, remote, remote2 };
  const goFn = { local: goLocal, remote: goRemote, remote2: goRemote2 };
  const dirOf = (id) => refs.current[id].path;
  const refreshPane = (id) => goFn[id](refs.current[id].path);

  useEffect(() => { goRemote(sess.cwd); }, []); // eslint-disable-line
  useEffect(() => { if (localEnabled) goLocal('/'); }, [localEnabled]); // eslint-disable-line
  useEffect(() => { if (mode === 'rr') goRemote2(refs.current.remote.path || sess.cwd); }, [mode]); // eslint-disable-line

  /* ---- transfer queue ---- */
  const [opt, saveOpt] = useTxOptions(); const [paused, setPausedS] = useState(false); const pausedRef = useRef(false); const again = useRef({}); const [openRow, setOpenRow] = useState(null); const [cmp, setCmp] = useState(false); const [, beat] = useState(0);
  const setPaused = async (v) => { try { await api(`/sftp/${sid}/pause`, { method: 'POST', body: { paused: v } }); pausedRef.current = v; setPausedS(v); addLog(v ? 'Queue paused' : 'Queue goes on'); if (!v) { const p = pool.current; while (p.running < 2 && p.wait.length) p.wait.shift()(); } } catch (e) { toast(e.message, 'error'); } };
  const upd = (id, patch) => setQueue(q => q.map(x => x.id === id ? { ...x, ...patch } : x));
  const pool = useRef({ running: 0, wait: [] }); const aborts = useRef({});
  const runLimited = (fn) => new Promise((res) => {
    const p = pool.current; const go = () => { p.running++; fn().finally(() => { p.running--; if (!pausedRef.current) p.wait.shift()?.(); res(); }); };
    p.running < 2 && !pausedRef.current ? go() : p.wait.push(go);
  });
  const uploadBrowser = (file, dir, dst = 'remote') => {
    const id = uid(); const target = join(dir, file.name);
    addLog(`Sending ${file.name}`);
    setQueue(q => [...q, { id, name: file.name, dir: 'up', via: 'browser', done: 0, total: file.size, state: 'queued', t: Date.now() }]);
    again.current[id] = () => uploadBrowser(file, dir, dst); let stop = false; aborts.current[id] = () => { stop = true; upd(id, { state: 'cancelled' }); };
    return runLimited(() => new Promise((resolve) => {
      if (stop) return resolve(); const x = new XMLHttpRequest(); const t0 = Date.now(); aborts.current[id] = () => x.abort();
      x.open('PUT', `/api/sftp/${sid}/upload?path=${encodeURIComponent(target)}`);
      x.setRequestHeader('X-Requested-With', 'devhub'); x.setRequestHeader('Content-Type', 'application/octet-stream');
      upd(id, { state: 'running' });
      x.upload.onprogress = (e) => upd(id, { done: e.loaded, total: e.total, speed: e.loaded / Math.max(0.2, (Date.now() - t0) / 1000) });
      x.onload = () => { const ok = x.status < 300; let msg = ''; try { msg = JSON.parse(x.responseText).error; } catch { /* */ } addLog(ok ? `File transfer successful: ${file.name} (${fmtBytes(file.size)})` : `Transfer failed: ${file.name}${msg ? ' (' + msg + ')' : ''}`, ok ? 'ok' : 'err'); upd(id, { state: ok ? 'done' : 'error', error: msg || '', done: ok ? file.size : 0 }); resolve(); };
      x.onerror = () => { upd(id, { state: 'error', error: 'Network error' }); resolve(); };
      x.onabort = () => { upd(id, { state: 'cancelled' }); resolve(); };
      x.send(file);
    })).then(() => { if (refs.current[dst].path === dir) goFn[dst](dir); });
  };
  /* browser download with live progress (the browser's own download bar only appears at the very end) */
  const downloadBrowser = (path, size, name) => {
    const id = uid(); const ac = new AbortController(); aborts.current[id] = () => ac.abort();
    addLog(`Retrieving ${name}`); again.current[id] = () => downloadBrowser(path, size, name);
    setQueue(q => [...q, { id, name, dir: 'down', via: 'browser', done: 0, total: size || 0, state: 'running', t: Date.now() }]);
    if (size > 400 * 1024 * 1024) { // too big to hold in memory: hand it to the browser
      const a = document.createElement('a'); a.href = `/api/sftp/${sid}/download?path=${encodeURIComponent(path)}`; a.click(); upd(id, { state: 'done', done: size }); toast('Large file: the browser is saving it, watch its download bar', 'info'); return;
    }
    (async () => {
      const t0 = Date.now();
      try {
        const r = await fetch(`/api/sftp/${sid}/download?path=${encodeURIComponent(path)}`, { headers: { 'X-Requested-With': 'devhub' }, signal: ac.signal });
        if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch { /* */ } throw new Error(m || `Download failed (${r.status})`); }
        const total = Number(r.headers.get('content-length') || size || 0); const rd = r.body.getReader(); const parts = []; let done = 0;
        for (;;) { const { value, done: fin } = await rd.read(); if (fin) break; parts.push(value); done += value.length; upd(id, { done, total, speed: done / Math.max(0.2, (Date.now() - t0) / 1000) }); }
        const url = URL.createObjectURL(new Blob(parts)); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
        addLog(`File transfer successful: ${name} (${fmtBytes(done)})`, 'ok'); upd(id, { state: 'done', done, total: done });
      } catch (e) { addLog(e.name === 'AbortError' ? `Transfer cancelled: ${name}` : `Transfer failed: ${name} (${e.message})`, 'err'); upd(id, e.name === 'AbortError' ? { state: 'cancelled' } : { state: 'error', error: e.message }); }
    })();
  };
  const uploadMany = async (files, dir, dst) => { const ok = new Set(await guardOverwrite(dst, files.map(f => f.name))); files.filter(f => ok.has(f.name)).forEach(f => uploadBrowser(f, dir, dst)); };
  const serverJob = async (dir, local, remotePath, name, dst, files) => {
    try { const { id } = await api(`/sftp/${sid}/transfer`, { method: 'POST', body: { dir, local, remote: remotePath, verify, files } }); setQueue(q => [...q, { id, name, dir, via: 'server', dst, done: 0, total: 0, state: 'queued', t: Date.now() }]); }
    catch (e) { toast(e.message, 'error'); }
  };
  const copyJob = async (from, to, name, dst, files) => {
    try { const { id } = await api(`/sftp/${sid}/transfer`, { method: 'POST', body: { dir: 'copy', remote: from, to, files } }); setQueue(q => [...q, { id, name, dir: 'copy', via: 'server', dst, done: 0, total: 0, state: 'queued', t: Date.now() }]); }
    catch (e) { toast(e.message, 'error'); }
  };

  // poll server-side jobs only while any is active
  const copyPicked = (dir, rels) => { const [from, to] = dir === 'ab' ? order : [order[1], order[0]]; const n = `${rels.length} file${rels.length === 1 ? '' : 's'}`; if (from === 'local') serverJob('up', dirOf(from), dirOf(to), n, to, rels); else if (to === 'local') serverJob('down', dirOf(to), dirOf(from), n, to, rels); else copyJob(dirOf(from), dirOf(to), n, to, rels); };
  const activeJobs = queue.some(q => q.via === 'server' && ACTIVE.includes(q.state));
  useEffect(() => {
    if (!activeJobs) return;
    const iv = setInterval(async () => {
      try {
        const list = await api('/sftp/jobs'); const m = new Map(list.map(j => [j.id, j]));
        setQueue(q => q.map(x => { const j = m.get(x.id); if (!j || x.via !== 'server') return x; const speed = (j.done - x.done) / 0.6; return { ...x, done: j.done, total: j.total, state: j.state, error: j.error, note: j.note, failed: j.failed, failedCount: j.failedCount, files: j.files, count: j.count, current: j.current, attempt: j.attempt, attempts: j.attempts, nextTry: j.nextTry, resumed: j.resumed, speed: j.state === 'running' ? Math.max(0, speed) : 0 }; }));
        list.forEach(j => {
          const prev = queue.find(x => x.id === j.id); if (!prev) return;
          if (prev.state === 'queued' && j.state === 'running') addLog(`${j.dir === 'up' ? 'Sending' : j.dir === 'copy' ? 'Copying' : 'Retrieving'} ${prev.name}`);
          if (prev.state !== 'waiting' && j.state === 'waiting') addLog(`Connection lost while transferring ${prev.name}. Connecting again…`, 'err');
          if (prev.state === 'waiting' && ['running', 'done'].includes(j.state)) addLog(`Connected again: ${prev.name} goes on${j.resumed ? ' where it stopped' : ''}`, 'ok');
          if (ACTIVE.includes(prev.state) && ENDED.includes(j.state)) {
            addLog(j.state === 'done' ? `File transfer successful: ${prev.name} (${fmtBytes(j.total || j.done)})` : j.state === 'cancelled' ? `Transfer cancelled: ${prev.name}` : `Transfer failed: ${prev.name}${j.error ? ' (' + j.error + ')' : ''}`, j.state === 'done' ? 'ok' : 'err');
            if (j.note) addLog(`${prev.name}: ${j.note}`); if (j.count > 1) for (const f of j.failed || []) addLog(`   ${f.name}: ${f.error}`, 'err');
            refreshPane(prev.dst || (j.dir === 'up' ? 'remote' : 'local'));
          }
        });
      } catch { /* ignore */ }
    }, 600);
    return () => clearInterval(iv);
  }, [activeJobs, queue]); // eslint-disable-line

  useEffect(() => { // publish running transfers to the global status bar
    const act = queue.filter(q => ACTIVE.includes(q.state));
    setJob('sftp:' + sid, act.length ? { label: act.length === 1 ? `${act[0].dir === 'up' ? 'Uploading' : act[0].dir === 'copy' ? 'Copying' : 'Downloading'} ${act[0].name}` : `${act.length} transfers running`, done: act.reduce((a, x) => a + (x.done || 0), 0), total: act.reduce((a, x) => a + (x.total || 0), 0) } : null);
  }, [queue, sid]);
  useEffect(() => () => setJob('sftp:' + sid, null), [sid]);

  /* ---- moving things between panes ---- */
  const kindOf = (id) => id === 'local' ? 'local' : 'remote';
  // same-name files at the destination: ask before replacing them
  const guardOverwrite = async (dst, names, dstPath) => {
    let items = refs.current[dst].items || [];
    if (dstPath && dstPath !== refs.current[dst].path) { try { items = (await (dst === 'local' ? rawLocal : rawRemote)(dstPath)).items; } catch { items = []; } }
    const have = new Set(items.map(i => i.name)); const dup = names.filter(n => have.has(n));
    if (!dup.length) return names;
    const list = dup.slice(0, 4).map(n => `“${n}”`).join(', ') + (dup.length > 4 ? ` and ${dup.length - 4} more` : '');
    const a = await dlg.choose('Replace existing files?', `${dup.length === 1 ? list + ' already exists' : list + ' already exist'} in the destination folder.`,
      [{ id: 'replace', label: dup.length === 1 ? 'Replace' : 'Replace all', kind: 'danger' }, ...(dup.length < names.length || dup.length > 1 ? [{ id: 'skip', label: 'Skip existing' }] : []), { id: 'cancel', label: 'Cancel' }]);
    if (a === 'replace') return names; if (a === 'skip') return names.filter(n => !have.has(n)); return [];
  };
  const transfer = async (src, dst, names0, srcPath = dirOf(src), dstPath) => {
    const out = names0.length > 1 ? nameFilter(opt) : null; const types = new Map((refs.current[src].items || []).map((i) => [i.name, i.type === 'dir'])); const kept = out ? names0.filter((n) => !out(n, types.get(n))) : names0;
    if (kept.length < names0.length) toast(`${names0.length - kept.length} left out by the name filter`, 'info');
    const names = await guardOverwrite(dst, kept, dstPath); const dd = dstPath || dirOf(dst);
    for (const n of names) {
      if (src === 'local' && dst !== 'local') serverJob('up', join(srcPath, n), join(dd, n), n, dst);
      else if (src !== 'local' && dst === 'local') serverJob('down', join(dd, n), join(srcPath, n), n, dst);
      else if (src !== 'local' && dst !== 'local') copyJob(join(srcPath, n), join(dd, n), n, dst);
    }
  };
  const otherOf = (id) => order.length > 1 ? order.find(x => x !== id) : null;
  const titleOf = (id) => id === 'local' ? 'Local' : mode === 'rr' ? `${sess.name} · ${id === 'remote' ? 1 : 2}` : sess.name;
  const copyLabel = (id) => { const o = otherOf(id); if (!o) return null; return o === 'local' ? 'Copy to Local' : mode === 'rr' ? `Copy to pane ${o === 'remote' ? 1 : 2}` : 'Copy to Server'; };

  /* ---- actions ---- */
  const api_ = (id) => kindOf(id) === 'local' ? { b: '/local', body: (p) => ({ path: p }) } : { b: `/sftp/${sid}`, body: (p) => ({ path: p }) };
  const act = (id) => async (name, items) => {
    const dir = dirOf(id); const kind = kindOf(id); const { b } = api_(id); const go = () => goFn[id](dir);
    const err = (e) => { addLog(`Error: ${e.message}`, 'err'); toast(e.message, 'error'); };
    switch (name) {
      case 'refresh': return go();
      case 'mkdir': { const n = await dlg.prompt(kind === 'local' ? 'New local folder' : 'New remote folder', ''); if (n) api(`${b}/mkdir`, { method: 'POST', body: { path: join(dir, n) } }).then(() => { addLog(`Created folder ${join(dir, n)}`, 'ok'); go(); }).catch(err); return; }
      case 'newfile': { const n = await dlg.prompt('New empty file', '', 'e.g. notes.txt'); if (n) api(`${b}/text?path=${encodeURIComponent(join(dir, n))}`, { method: 'PUT', body: { text: '' } }).then(go).catch(err); return; }
      case 'rename': { const n = await dlg.prompt('Rename', items[0].name); if (n && n !== items[0].name) api(`${b}/rename`, { method: 'POST', body: { from: join(dir, items[0].name), to: join(dir, n) } }).then(() => { addLog(`Renamed ${items[0].name} to ${n}`, 'ok'); go(); }).catch(err); return; }
      case 'delete': {
        if (kind === 'local') { if (await dlg.confirm('Delete local items?', `${items.length} item(s) will be permanently deleted.`, true)) api('/local/delete', { method: 'POST', body: { paths: items.map(i => join(dir, i.name)) } }).then(() => { setSel(id)(new Set()); go(); }).catch(err); return; }
        if (await dlg.confirm('Delete from server?', items.length === 1 ? `“${items[0].name}” will be permanently deleted${items[0].type === 'dir' ? ' with everything inside it' : ''}.` : `${items.length} items will be permanently deleted.`, true)) {
          try { await api(`/sftp/${sid}/delete`, { method: 'POST', body: { paths: items.map(i => join(dir, i.name)) } }); } catch (e) { err(e); }
          setSel(id)(new Set()); go();
        } return;
      }
      case 'chmod': { const m = await dlg.prompt('Permissions (octal)', '644', 'e.g. 644 or 755'); if (m) api(`/sftp/${sid}/chmod`, { method: 'POST', body: { path: join(dir, items[0].name), mode: m } }).then(go).catch(err); return; }
      case 'edit': return setViewer({ type: 'edit', kind, path: join(dir, items[0].name) });
      case 'preview': return setViewer({ type: 'preview', kind, path: join(dir, items[0].name) });
      case 'dblclick': return runFile(id, items[0], actionFor(items[0].name));
      case 'copyPath': return copyWithToast(join(dir, items[0].name), toast, 'Path copied');
      case 'copyDir': return copyWithToast(dir, toast, 'Folder path copied');
      case 'uploadPick': { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => uploadMany([...i.files], dir, id); i.click(); return; }
      case 'copyOver': { const o = otherOf(id); if (o) transfer(id, o, items.map(i => i.name)); return; }
      case 'download': // no second pane showing: browser download for files; folders go to the Local pane's folder when available
        for (const it of items) {
          if (it.type === 'file') downloadBrowser(join(dir, it.name), it.size, it.name);
          else if (localEnabled) serverJob('down', join(refs.current.local.path, it.name), join(dir, it.name), it.name, 'local');
          else toast('Folder download needs the Local pane (desktop app, or DEVHUB_LOCAL_ROOT on the server)', 'error');
        }
    }
  };
  /* double-click / Open with: per-file-type action from Settings → Interface → File transfer */
  const runFile = (id, it, a) => {
    if (a === 'ask') return setChoose({ id, it });
    const o = otherOf(id), kind = kindOf(id), p = join(dirOf(id), it.name);
    if (a === 'edit') return setViewer({ type: 'edit', kind, path: p });
    if (a === 'app') { if (shellApi) return openApp(id, it, 'default'); return setChoose({ id, it }); }
    if (a === 'preview') return setViewer({ type: 'preview', kind, path: p });
    if (o) return transfer(id, o, [it.name]);
    if (kind === 'remote') return downloadBrowser(p, it.size, it.name);
    toast('Open the server pane next to Local to copy files', 'info');
  };
  const transferLabel = (id) => { const o = otherOf(id); return o ? (copyLabel(id)) : kindOf(id) === 'remote' ? 'Download' : 'Upload'; };
  /* apps on this computer: only in the desktop app. A server file is opened as a private copy and goes back after a question. */
  const shellApi = window.posternShell?.openLocal ? window.posternShell : null; const copies = useRef(new Map()); const [pickApp, setPickApp] = useState(null); const asking = useRef(new Set());
  const openApp = async (id, it, how) => {
    const kind = kindOf(id), p = join(dirOf(id), it.name);
    try {
      if (kind === 'local') { const r = await shellApi.openLocal(p, how); if (r?.error) toast(r.error, 'error'); return; }
      if (it.size > 200 * 1024 * 1024) return toast('Files over 200 MB are not opened this way. Download it instead.', 'error');
      const res = await fetch(`/api/sftp/${sid}/download?path=${encodeURIComponent(p)}`, { headers: { 'X-Requested-With': 'devhub' } }); if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not read the file');
      const r = await shellApi.openCopy(it.name, await res.arrayBuffer(), how); if (r?.error) return toast(r.error, 'error'); if (!r?.id) return;
      copies.current.set(r.id, { path: p, name: it.name, size: it.size, mtime: it.mtime }); addLog(`Opened ${p} on this computer`); toast(`${it.name} is open as a copy. When you save it there, Postern asks whether to upload it.`, 'info', { ms: 6000 });
    } catch (e) { toast(e.message, 'error'); }
  };
  const copyChanged = useRef(null); copyChanged.current = async (cid) => {
    const c = copies.current.get(cid); if (!c || asking.current.has(cid)) return; asking.current.add(cid);
    try {
      const dir = c.path.slice(0, c.path.lastIndexOf('/')) || '/'; const now = await rawRemote(dir).then((r) => r.items.find((x) => x.name === c.name)).catch(() => null); const moved = now && (now.size !== c.size || Math.abs(now.mtime - c.mtime) > 2000);
      if (!(await dlg.confirm(`Upload ${c.name}?`, `You saved the copy of ${c.path}.${moved ? ' The file on the server was changed by someone else since you opened it, and would be replaced.' : ' The file on the server will be replaced.'}`, !!moved))) return;
      const r = await shellApi.readCopy(cid); if (r?.error) throw new Error(r.error);
      const res = await fetch(`/api/sftp/${sid}/upload?path=${encodeURIComponent(c.path)}`, { method: 'PUT', body: r.data, headers: { 'X-Requested-With': 'devhub', 'Content-Type': 'application/octet-stream' } }); if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      const after = await rawRemote(dir).then((x) => x.items.find((y) => y.name === c.name)).catch(() => null); if (after) Object.assign(c, { size: after.size, mtime: after.mtime }); addLog(`File transfer successful: ${c.path}`, 'ok'); toast(`${c.name} uploaded`, 'success'); order.filter((x) => kindOf(x) === 'remote').forEach(refreshPane);
    } catch (e) { toast(`${c.name} was not uploaded: ${e.message}`, 'error'); } finally { asking.current.delete(cid); }
  };
  useEffect(() => { if (!shellApi?.onCopyChanged) return undefined; const mine = copies.current; const off = shellApi.onCopyChanged((cid) => copyChanged.current(cid)); return () => { off(); for (const k of mine.keys()) shellApi.closeCopy(k); }; }, []); // eslint-disable-line
  const [apps, setApps] = useState({});   // by file type, asked for when a file is selected so the menu is complete when it opens
  const askedApps = useRef(new Set()); const needApps = (name) => { const x = extOf(name); if (shellApi && !askedApps.current.has(x) && askedApps.current.add(x)) shellApi.appsFor(name).then((r) => r && !r.error && setApps((o) => ({ ...o, [x]: r }))).catch(() => {}); };
  useEffect(() => { if (!shellApi || !active) return; const seen = new Map(); for (const id of order) for (const x of refs.current[id].items || []) if (x.type === 'file' && seen.size < 40) { const e = extOf(x.name); if (!seen.has(e)) seen.set(e, x.name); } seen.forEach((n) => needApps(n)); }, [local.items, remote.items, remote2.items, active]); // eslint-disable-line
  const openWith = (id, it) => {
    const acts = ['transfer', 'edit', 'preview']; const label = (a) => a === 'transfer' ? transferLabel(id) : a === 'edit' ? 'Built-in editor' : 'Preview'; const icon = { transfer: 'transfer', edit: 'edit', preview: 'eye' }; const a = apps[extOf(it.name)]; needApps(it.name);
    return { label: 'Open with', icon: 'expand', sub: [...acts.map(x => ({ label: label(x), icon: icon[x], run: () => runFile(id, it, x) })), ...(shellApi ? ['-', { heading: 'On this computer' }, { label: 'Default app', icon: 'panel', run: () => openApp(id, it, 'default') }, ...(a?.fit || []).slice(0, 8).map((x) => ({ label: x.name, icon: 'panel', run: () => openApp(id, it, x.id) })), { label: 'Choose an app…', icon: 'dots', run: async () => { const r = a || await shellApi.appsFor(it.name).catch(() => null); if (r?.platform === 'linux' && r.all.length) setPickApp({ id, it, all: r.all }); else openApp(id, it, 'choose'); } }] : [])] };
  };
  const menu = (id) => (it, items) => {
    const kind = kindOf(id), dirp = dirOf(id), A = act(id);
    if (!it) return [{ label: 'New folder…', icon: 'folder', run: () => A('mkdir', []) }, { label: 'New file…', icon: 'file', run: () => A('newfile', []) }, ...(kind === 'remote' ? [{ label: 'Upload files…', icon: 'upload', run: () => A('uploadPick', []) }] : []), '-', { label: 'Refresh', icon: 'refresh', run: () => A('refresh', []) }];
    return [
      it.type === 'dir' ? { label: 'Open', icon: 'folder', run: () => goFn[id](join(dirp, it.name)) } : { label: 'Open', icon: 'file', run: () => runFile(id, it, actionFor(it.name)) },
      ...(it.type === 'file' && items.length === 1 ? [openWith(id, it)] : []),
      { label: transferLabel(id), icon: kind === 'local' ? 'upload' : 'download', run: () => otherOf(id) ? A('copyOver', items) : kind === 'remote' ? A('download', items) : null }, '-',
      { label: 'Rename…', icon: 'edit', disabled: items.length !== 1, run: () => A('rename', items) },
      ...(kind === 'remote' ? [{ label: 'Permissions…', icon: 'lock', disabled: items.length !== 1, run: () => A('chmod', items) }] : []),
      { label: 'Copy path', icon: 'copy', disabled: items.length !== 1, run: () => A('copyPath', items) }, '-', { label: 'Delete', icon: 'trash', danger: true, run: () => A('delete', items) }];
  };
  const dropTo = (id) => (d) => transfer(d.id, id, d.names, d.path);
  const dropToDir = (id) => (d, target) => transfer(d.id, id, d.names, d.path, target);
  const cancel = (x) => x.via === 'browser' ? aborts.current[x.id]?.() : api(`/sftp/jobs/${x.id}/cancel`, { method: 'POST' }).then(() => upd(x.id, { state: 'cancelled' }));
  const retry = async (x) => {
    if (x.via === 'browser') { setQueue((q) => q.filter((y) => y.id !== x.id)); again.current[x.id]?.(); return; }
    try { await api(`/sftp/jobs/${x.id}/retry`, { method: 'POST' }); upd(x.id, { state: 'queued', error: '', failed: [], failedCount: 0 }); } catch (e) { toast(e.message, 'error'); }
  };
  const clearRows = (rows) => { const ids = rows.filter((x) => x.via === 'server').map((x) => x.id); if (ids.length) api('/sftp/jobs/remove', { method: 'POST', body: { ids } }).then(() => order.forEach(refreshPane)).catch(() => {}); setQueue((q) => q.filter((x) => !rows.includes(x))); };
  const finished = queue.filter(q => ENDED.includes(q.state)), failedRows = queue.filter((q) => q.state === 'error');
  const first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return; } if (cols.on.includes('ctime')) order.filter((x) => kindOf(x) === 'remote').forEach(refreshPane); }, [cols.on.includes('ctime')]); // eslint-disable-line
  const running = queue.filter(q => ACTIVE.includes(q.state));
  const waiting = queue.some((q) => q.state === 'waiting'); useEffect(() => { if (!waiting) return undefined; const t = setInterval(() => beat((n) => n + 1), 500); return () => clearInterval(t); }, [waiting]);
  const stateText = (x) => { const amount = `${fmtBytes(x.done)}${x.total ? ' / ' + fmtBytes(x.total) : ''}`; const n = x.count > 1 ? `${x.files} of ${x.count} files · ` : ''; if (x.state === 'running') return `${n}${amount}${x.speed ? ` · ${fmtBytes(x.speed)}/s` : ''}`; if (x.state === 'done') return `${x.count > 1 ? x.count + ' files · ' : ''}${fmtBytes(x.total || x.done)}`; if (x.state === 'paused') return `Paused · ${n}${amount}`; if (x.state === 'waiting') { const s = Math.max(0, Math.ceil(((x.nextTry || 0) - Date.now()) / 1000)); return `Attempt ${x.attempt} of ${x.attempts}${s ? ` in ${s} s` : '…'}`; } return { queued: 'Waiting its turn', error: 'Failed', cancelled: 'Cancelled' }[x.state] || x.state; };
  const rDone = running.reduce((a, x) => a + (x.done || 0), 0), rTotal = running.reduce((a, x) => a + (x.total || 0), 0);
  const rSpeed = running.reduce((a, x) => a + (x.speed || 0), 0);

  const logHits = logFind.trim() ? log.filter((l) => has(l.text, logFind)) : log, qHits = qFind.trim() ? queue.filter((x) => has(`${x.name} ${x.current || ''} ${x.error || ''} ${x.note || ''} ${stateText(x)}`, qFind)) : queue;
  const [logAt, logStep] = useStep(logFind, logHits.length), [qAt, qStep] = useStep(qFind, qHits.length);
  useEffect(() => { if (logFind.trim() || qFind.trim()) document.querySelectorAll('.tx-log .hit-now, .queue .hit-now').forEach((e) => e.scrollIntoView({ block: 'nearest' })); }, [logAt, qAt, logFind, qFind]);
  /* each pane can be minimized or fill the page; with one pane there is nothing to fill */
  const big = logP.isMax || (queueP.isMax && queue.length > 0); const paneMin = order.length > 1 ? (vw.min || []).filter((x) => order.includes(x)).slice(0, 1) : []; const paneMax = order.length > 1 && !paneMin.length && order.includes(vw.max) ? vw.max : ''; const isPaneMin = (id) => paneMin.includes(id) && paneMax !== id;
  const paneP = (id) => ({ only: order.length < 2, isMin: isPaneMin(id), isMax: paneMax === id, fold: () => order.length > 1 && setView({ min: isPaneMin(id) ? [] : [id], max: '' }), fill: () => setView({ max: paneMax === id ? '' : id, min: [] }) });

  return (
    <div className="col" style={{ flex: 1, minWidth: 0, minHeight: 0, display: active ? 'flex' : 'none' }}>
      <div className="tx-view" aria-label="Pane layout">
        <div className="seg" role="group" aria-label="Panes">
          <button className={mode === 'lr' ? 'on' : ''} disabled={!localEnabled} title={localEnabled ? 'This computer and the server' : 'Needs the Local pane (desktop app, or DEVHUB_LOCAL_ROOT on the server)'} onClick={() => setView({ mode: 'lr' })} data-testid="mode-lr">Local + Server</button>
          <button className={mode === 'rr' ? 'on' : ''} title="Two views of the same server, to move files between its folders" onClick={() => setView({ mode: 'rr' })} data-testid="mode-rr">Server + Server</button>
          <button className={mode === 'r' ? 'on' : ''} onClick={() => setView({ mode: 'r' })} data-testid="mode-r">Server only</button>
        </div>
        {order.length > 1 && <><div className="seg" role="group" aria-label="Layout">
          <button className={dirV === 'h' ? 'on' : ''} onClick={() => setView({ dir: 'h' })} data-testid="dir-h">Side by side</button>
          <button className={dirV === 'v' ? 'on' : ''} onClick={() => setView({ dir: 'v' })} data-testid="dir-v">Top / bottom</button></div>
          <button className="btn sm ghost" onClick={() => setView({ flip: !vw.flip })} title="Swap the two panes" data-testid="flip"><Icon n="swap" s={13} />Swap</button></>}
        <span className="grow" />
        <div className="tx-opts">{order.length > 1 && <button className="btn sm" data-testid="tx-compare" onClick={() => setCmp(true)} title="What is different between the two open folders"><Icon n="collapse" s={13} />Compare</button>}
        <FilterButton o={opt} save={saveOpt} toast={toast} /><SpeedLimit o={opt} save={saveOpt} dlg={dlg} toast={toast} /></div>
        {!localEnabled && <span className="muted" style={{ fontSize: 11.5 }}>Local pane: in the desktop app</span>}
      </div>
      {!queueP.isMax && <div className={'tx-log' + (logP.isMax ? ' full' : '')} data-testid="tx-log">
        <SectionBar title="Connection log" p={logP} testid="log-head" info={<span className="muted ellipsis" style={{ minWidth: 0 }}>{log[log.length - 1]?.text}</span>}>
          <FindBox value={logFind} onChange={setLogFind} at={logAt} count={logHits.length} go={logStep} label="Find in the log" testid="txlog-find" />
          <button type="button" className="btn sm" onClick={() => copyWithToast(log.map(l => `${new Date(l.t).toLocaleTimeString()} ${l.text}`).join('\n'), toast, 'Log copied')}>Copy</button><button type="button" className="btn sm" disabled={!log.length} onClick={() => setLog([])}>Clear</button></SectionBar>
        {!logP.isMin && <div className="tx-log-body mono" style={logP.isMax ? { flex: 1 } : { height: logP.size }} ref={logBox} tabIndex={0} role="region" aria-label="Connection log" aria-live="off">{log.length ? logHits.map((l, i) => <div key={i} className={(l.kind || '') + (logFind.trim() && i === logAt ? ' hit-now' : '')}><span className="muted">{new Date(l.t).toLocaleTimeString([], { hour12: false })}</span> {l.text}</div>) : <span className="muted">Nothing yet.</span>}</div>}
        {!logP.mode && <div className="tree-gutter" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="Resize connection log" aria-valuenow={logP.size} title="Drag to resize" onPointerDown={logP.drag(1)} onKeyDown={logP.onKey(1)} />}
      </div>}
      <div ref={splitRef} className={'tx-split ' + dirV} style={big ? { display: 'none' } : undefined}>
        {order.map((id, ix) => {
          if (paneMax && paneMax !== id) return null;
          const k = kindOf(id); const s = st[id];
          return <Fragment key={id}>{ix === 1 && !paneMax && !paneMin.length && <div className={'tx-gutter ' + dirV} role="separator" aria-orientation={dirV === 'h' ? 'vertical' : 'horizontal'} tabIndex={0} aria-valuenow={Math.round(ratio * 100)} title="Drag to resize the panes (double-click to reset)" data-testid="tx-gutter" onPointerDown={startSplit} onDoubleClick={() => setView({ ratio: 0.5 })} onKeyDown={(e) => { const d = dirV === 'h' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']; if (e.key === d[0]) setView({ ratio: ratio - 0.05 }); if (e.key === d[1]) setView({ ratio: ratio + 0.05 }); }} />}<Pane id={id} place={k === 'local' ? 'l' : isFtp(sess.protocol) ? 'f' : 's'} zone={zone} askZone={askZone} p={paneP(id)} strip={dirV === 'h'} kind={k} title={titleOf(id)} {...s} home={k === 'local' ? '/' : sess.cwd} copyTo={copyLabel(id)}
            onGo={(p) => { setSel(id)(new Set()); goFn[id](p); }} onAction={act(id)} selection={sel[id]} setSelection={setSel(id)} menuFor={menu(id)} onDropItems={dropTo(id)} onDropToDir={dropToDir(id)} fetchDir={k === 'local' ? rawLocal : rawRemote}
            onDropFiles={k === 'remote' ? (files) => uploadMany(files, dirOf(id), id) : undefined} onStatus={id === order[order.length - 1] ? setStatusR : undefined} style={isPaneMin(id) ? { flex: 'none' } : order.length > 1 && !paneMax ? { flex: `${ix === 0 ? ratio : 1 - ratio} 1 0`, minWidth: 0, minHeight: 0 } : undefined} /></Fragment>;
        })}
      </div>
      {queue.length > 0 && !logP.isMax && (
        <div className={'queue' + (queueP.isMax ? ' full' : '')} aria-label="Transfer queue">
          {!queueP.mode && <div className="tree-gutter top" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="Resize transfers" aria-valuenow={queueP.size} title="Drag to resize" onPointerDown={queueP.drag(-1)} onKeyDown={queueP.onKey(-1)} />}
          <SectionBar title="Transfers" p={queueP} testid="queue-head" info={<span className="muted">{running.length} active · {finished.length} finished{failedRows.length > 0 && ` · ${failedRows.length} failed`}</span>}>
            <FindBox value={qFind} onChange={setQFind} at={qAt} count={qHits.length} go={qStep} label="Find in transfers" testid="q-find" />
            {(running.length > 0 || paused) && <button className={'btn sm' + (paused ? ' primary' : '')} data-testid="q-pause" onClick={() => setPaused(!paused)} title={paused ? 'Go on where it stopped' : 'Stops in the middle of a file and goes on from there later. A file dropped in from outside finishes first.'}>{paused ? 'Continue' : 'Pause'}</button>}
            {failedRows.length > 0 && <button className="btn sm" data-testid="q-retry-all" onClick={() => failedRows.forEach(retry)}><Icon n="refresh" s={13} />Retry {failedRows.length === 1 ? 'failed' : `all ${failedRows.length} failed`}</button>}
            {finished.length > 0 && <button className="btn sm" data-testid="q-clear" onClick={() => clearRows(finished)} title={failedRows.length ? 'Also removes the half files of failed transfers' : undefined}>Clear finished</button>}
          </SectionBar>
          {!queueP.isMin && <div className="queue-body" style={queueP.isMax ? { flex: 1 } : { maxHeight: queueP.size }}>
          {paused && running.length > 0 && <div className="q-note" role="status">The queue is paused.</div>}
          {qHits.map((x, i) => (
            <Fragment key={x.id}><div className={'q-row' + (qFind.trim() && i === qAt ? ' hit-now' : '')} data-testid="q-row" data-state={x.state}>
              <Icon n={x.dir === 'up' ? 'upload' : x.dir === 'copy' ? 'copy' : 'download'} s={14} c={x.dir === 'up' ? 'var(--info)' : 'var(--ok)'} />
              <span className="ellipsis" title={[x.name, x.error, x.note].filter(Boolean).join('\n')}>{x.name}{x.state === 'waiting' && <span style={{ color: 'var(--warn)' }}> — connection lost, connecting again</span>}{x.state === 'running' && x.count > 1 && x.current && <span className="muted"> — {x.current}</span>}{x.error && <span style={{ color: 'var(--err)' }}> — {x.error}</span>}{x.note && !x.error && <span style={{ color: 'var(--warn)' }}> — {x.note}</span>}</span>
              <div><div className="progress"><div style={{ width: (x.state === 'done' ? 100 : x.total ? Math.min(100, (x.done / x.total) * 100) : 0) + '%', background: x.state === 'error' ? 'var(--err)' : x.state === 'done' ? 'var(--ok)' : ['paused', 'waiting'].includes(x.state) ? 'var(--warn)' : undefined }} /></div></div>
              <span className="muted ellipsis" style={{ fontSize: 11.5 }} data-testid="q-state">{stateText(x)}</span>
              <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                {x.failedCount > 0 && x.count > 1 && <button className="btn sm ghost" data-testid="q-why" aria-expanded={openRow === x.id} onClick={() => setOpenRow(openRow === x.id ? null : x.id)}>{openRow === x.id ? 'Hide' : 'Show'} reasons</button>}
                {x.state === 'waiting' && <button className="btn sm" data-testid="q-now" onClick={() => api(`/sftp/jobs/${x.id}/now`, { method: 'POST' }).catch(() => {})}>Try now</button>}
                {['error', 'cancelled'].includes(x.state) && <button className="btn sm" data-testid="q-retry" onClick={() => retry(x)} title={x.count > 1 ? 'Only what is not there yet' : undefined}>Retry</button>}
                {ACTIVE.includes(x.state) && <button className="btn sm ghost" onClick={() => cancel(x)}>Cancel</button>}</span>
            </div>
              {openRow === x.id && x.failedCount > 0 && <div className="q-why" data-testid="q-reasons"><div className="row"><b>{x.failedCount} not transferred</b><span className="grow" /><button className="btn sm ghost" onClick={() => copyWithToast(x.failed.map((f) => `${f.name}\t${f.error}`).join('\n'), toast, 'List copied')}>Copy list</button></div>{x.failed.map((f) => <div key={f.name} className="q-fail"><span className="mono ellipsis" title={f.name}>{f.name}</span><span>{f.error}</span></div>)}{x.failedCount > x.failed.length && <div className="muted">and {x.failedCount - x.failed.length} more</div>}</div>}</Fragment>))}
          </div>}
        </div>)}
      <div className="statusbar">
        <span><span className="dot" style={{ background: 'var(--ok)' }} /> Connected to {sess.name}</span>
        <span>{statusR.count ?? 0} items</span>{statusR.selected > 0 && <span>{statusR.selected} selected · {fmtBytes(statusR.bytes)}</span>}
        {running.length > 0 && <span className="sbar-prog" data-testid="sbar-prog" aria-live="polite">
          <Spinner />{running.length === 1 ? `${running[0].dir === 'up' ? 'Uploading' : running[0].dir === 'copy' ? 'Copying' : 'Downloading'} ${running[0].name}` : `${running.length} transfers`}
          <span className="progress"><div style={{ width: (rTotal ? Math.min(100, rDone / rTotal * 100) : 0) + '%' }} /></span>
          <span className="muted">{rTotal ? Math.round(rDone / rTotal * 100) + '%' : fmtBytes(rDone)}{rSpeed ? ` · ${fmtBytes(rSpeed)}/s` : ''}</span></span>}
        <span className="grow" /><label className="row" style={{ gap: 4 }} title="After each transfer, compare SHA-256 of both copies (size is always checked)"><input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} />Verify checksums</label>
        <button className="btn sm ghost" onClick={onClose}>Disconnect</button>
      </div>
      {dlg.el}
      {cmp && order.length > 1 && <Compare sid={sid} a={{ kind: kindOf(order[0]), path: dirOf(order[0]), title: titleOf(order[0]) }} b={{ kind: kindOf(order[1]), path: dirOf(order[1]), title: titleOf(order[1]) }} filterOn={opt.on && !!(opt.skip || opt.only)} onCopy={copyPicked} onClose={() => setCmp(false)} />}
      {pickApp && <PickApp ctx={pickApp} onClose={() => setPickApp(null)} onPick={(app) => { const { id, it } = pickApp; setPickApp(null); openApp(id, it, app); }} />}
      {choose && <ChooseAction ctx={choose} label={transferLabel(choose.id)} onClose={() => setChoose(null)} onPick={(a) => { const { id, it } = choose; setChoose(null); runFile(id, it, a); }} />}
      {viewer?.type === 'edit' && <Editor sid={sid} kind={viewer.kind} path={viewer.path} onClose={() => { setViewer(null); order.forEach(refreshPane); }} />}
      {viewer?.type === 'preview' && <Preview sid={sid} kind={viewer.kind} path={viewer.path} onClose={() => setViewer(null)} />}
    </div>
  );
}
