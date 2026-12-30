export async function api(path, { method = 'GET', body, raw, signal, headers, keepalive } = {}) {
  const res = await fetch('/api' + path, {
    method, signal, keepalive, credentials: 'same-origin',
    headers: { 'X-Requested-With': 'devhub', ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status, code: data.code, data });
  return data;
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14));
export const fmtBytes = (n) => { if (n == null) return ''; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + ' ' + u[i]; };
export const fmtDate = (t) => { if (!t) return ''; const d = new Date(t); return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); };

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function pickFile(accept) {
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept;
    i.onchange = () => resolve(i.files[0] || null); i.click();
  });
}
export const readText = (f) => f.text();
export const readBase64 = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(f); });

/* Docs store hook: the saved items of one kind. Shows an edit at once and saves it in the background (see docsync.js for the rules). */
import { useState, useEffect, useMemo, useRef } from 'react';
import { createSync } from './docsync.js';
export const docsChanged = (kind) => window.dispatchEvent(new CustomEvent('postern:docs-changed', { detail: kind }));
const VERSIONED = new Set(['collection', 'environment', 'mock']);   // kinds that are edited over a long time, so two windows can hold different copies
/** asks: this screen shows <DocNotices>, which asks when the same thing was changed in two windows. Otherwise the change made here wins there. */
export function useDocs(kind, { asks = false } = {}) {
  const [items, setItems] = useState(null); const [save, setSave] = useState({ state: 'saved', msg: '' });   // state: 'saved' | 'saving' | 'offline' (kept, tried again) | 'error' (refused)
  const [questions, setQuestions] = useState([]); const live = useRef(false);
  const s = useMemo(() => {
    const versioned = VERSIONED.has(kind);
    const send = (id, doc, base, extra) => api(`/docs/${kind}/${encodeURIComponent(id)}`, { method: 'PUT', body: doc, headers: versioned ? { 'X-Base-Version': String(base || 0) } : undefined, ...extra });
    const show = (doc) => setItems((p) => { const l = p || []; const i = l.findIndex((x) => x.id === doc.id); if (i < 0) return [doc, ...l]; if (kind === 'history') return [doc, ...l.filter((x) => x.id !== doc.id)]; const n = [...l]; n[i] = doc; return n; });   // an edit never moves an item
    const sync = createSync({
      put: send, onDoc: show, onGone: (id) => setItems((p) => (p || []).filter((x) => x.id !== id)), onState: (state, msg) => setSave({ state, msg }),
      ask: (q) => (asks && live.current ? new Promise((res) => setQuestions((l) => [...l, { ...q, answer: (a) => { setQuestions((k) => k.filter((x) => x.id !== q.id)); res(a); } }])) : Promise.resolve('mine')),
    });
    const load = () => { const mark = sync.mark(); return api('/docs/' + kind).then((d) => { if (live.current) setItems(sync.loaded(d, mark)); }).catch(() => { if (live.current) setItems((p) => p || []); }); };
    return {
      sync, load, send, versioned,
      save: (doc, opt) => { show(doc); return sync.save(doc, opt); },
      patch: sync.patch, server: sync.server,
      remove: (id) => { sync.drop(id); setItems((p) => (p || []).filter((x) => x.id !== id)); return api(`/docs/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
      clear: () => { setItems([]); return api(`/docs/${kind}`, { method: 'DELETE' }).then(load); },
      bulk: async (list) => { await api(`/docs/${kind}/bulk`, { method: 'POST', body: { items: list } }); await load(); },
    };
  }, [kind]); // eslint-disable-line
  useEffect(() => {
    live.current = true; s.sync.open(); s.load(); let checked = Date.now();
    const changed = (e) => { if (e.detail === kind) s.load(); };                      // another screen added items of this kind
    const back = () => { s.sync.retry(); if (!s.versioned || Date.now() - checked < 1500) return; checked = Date.now(); api(`/docs/${kind}/versions`).then((v) => { if (live.current && s.sync.isStale(v)) s.load(); }).catch(() => {}); };   // the window is in use again: did another one change something?
    const leave = () => { for (const u of s.sync.unsaved()) { const body = JSON.stringify(u.doc); s.send(u.id, u.doc, u.base, { keepalive: body.length < 60000 }).catch(() => {}); } };   // closed within the short pause after an edit
    addEventListener('postern:docs-changed', changed); addEventListener('focus', back); addEventListener('online', back); addEventListener('pagehide', leave);
    return () => { live.current = false; s.sync.close(); removeEventListener('postern:docs-changed', changed); removeEventListener('focus', back); removeEventListener('online', back); removeEventListener('pagehide', leave); };
  }, [kind, s]);
  return { items, setItems, saveState: save.state, saveMsg: save.msg, questions, save: s.save, patch: s.patch, server: s.server, remove: s.remove, clear: s.clear, bulk: s.bulk };
}
