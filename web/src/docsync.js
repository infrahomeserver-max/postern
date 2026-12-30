// Keeps saved items of one kind in step with the server. No React in here, so every rule can be tested.
//   - an edit is sent after a short pause; edits made while one is being sent go out right after it
//   - no answer from the server: the edit is kept and sent again by itself until it is saved
//   - the item was changed in another window: both changes are merged; only when the same thing was changed twice the person is asked
import { merge3, same } from './merge.js';

const strip = ({ _updated, ...d }) => d;
const TRY_AGAIN = [1000, 2000, 4000, 8000, 15000, 30000];
/** No answer, a server error, signed out for the moment, too many calls: worth trying again. Anything else was refused and would be refused again. */
export const isTemporary = (x) => !x?.status || x.status >= 500 || [401, 408, 429].includes(x.status);

/** put(id, doc, base) saves and resolves to { _updated }; it rejects with { status, code, data }. ask({ id, kind, doc, conflicts }) resolves to 'mine' or 'theirs'. */
export function createSync({ put, onDoc = () => {}, onGone = () => {}, onState = () => {}, ask = async () => 'mine', delay = 400, waits = TRY_AGAIN }) {
  const all = new Map(); const dropped = new Map(); let tick = 0, last = '', closed = false;
  const entry = (id) => { let e = all.get(id); if (!e) { e = { id, cur: null, base: 0, baseDoc: null, dirty: false, touch: 0, timer: 0, sending: null, tries: 0, fail: '', msg: '' }; all.set(id, e); } return e; };
  const emit = () => {
    if (closed) return; const es = [...all.values()]; const bad = es.find((e) => e.fail === 'refused'), off = es.find((e) => e.fail === 'offline');
    const st = bad ? 'error' : off ? 'offline' : es.some((e) => e.dirty || e.sending) ? 'saving' : 'saved'; const msg = (bad || off)?.msg || '';
    if (st + '|' + msg !== last) { last = st + '|' + msg; onState(st, msg); }
  };
  const later = (e, ms) => { clearTimeout(e.timer); e.timer = setTimeout(() => { e.timer = 0; e.fail = e.fail === 'offline' ? '' : e.fail; flush(e); }, ms); };
  const slot = (e, work) => { const p = work(); e.sending = p.catch(() => {}).then(() => { e.sending = null; emit(); }); emit(); return p; };

  async function settle(e, theirs) { // the server holds a newer copy
    let m = merge3(e.baseDoc, e.cur, theirs);
    if (m.conflicts.length) { const a = await ask({ id: e.id, kind: 'changed', doc: e.cur, conflicts: m.conflicts }); if (e.gone) return; m = merge3(e.baseDoc, e.cur, theirs, a === 'theirs' ? 'theirs' : 'mine'); }
    e.base = theirs._updated; e.baseDoc = theirs; e.cur = { ...m.doc, id: e.id }; e.dirty = !same(strip(e.cur), strip(theirs)); onDoc(e.cur);
  }
  async function attempt(e) {
    const sent = e.cur; e.dirty = false;
    try { const r = await put(e.id, strip(sent), e.base); if (e.gone) return; e.base = r?._updated ?? e.base; e.baseDoc = sent; e.fail = ''; e.msg = ''; e.tries = 0; }
    catch (x) {
      if (e.gone) return; e.dirty = true;
      if (x?.code === 'changed' && x.data?.current) return settle(e, x.data.current);
      if (x?.code === 'gone') { const a = await ask({ id: e.id, kind: 'gone', doc: e.cur, conflicts: [] }); if (e.gone) return; if (a === 'theirs') { drop(e.id); onGone(e.id); } else { e.base = 0; e.baseDoc = null; } return; }
      e.msg = x?.message || 'Could not save';
      if (isTemporary(x)) { e.fail = 'offline'; if (!closed) later(e, waits[Math.min(e.tries++, waits.length - 1)]); } else e.fail = 'refused';
    }
  }
  /** Sends what is waiting. Resolves when it was saved, or when it could not be for now. */
  function flush(e) {
    if (e.sending) return e.sending.then(() => (e.dirty && !e.fail && !e.gone ? flush(e) : undefined));
    clearTimeout(e.timer); e.timer = 0; if (!e.dirty || e.gone) { emit(); return Promise.resolve(); }
    slot(e, () => attempt(e)); return e.sending.then(() => (e.dirty && !e.fail && !e.timer && !e.gone ? flush(e) : undefined));
  }
  function drop(id) { const e = all.get(id); if (e) { e.gone = true; clearTimeout(e.timer); all.delete(id); } dropped.set(id, ++tick); if (dropped.size > 500) dropped.delete(dropped.keys().next().value); emit(); }

  return {
    mark: () => tick,
    /** A fresh list from the server (asked for at `mark`). Edits that are not saved yet stay; returns what to show. */
    loaded(list, mark = tick) {
      const seen = new Set(); const out = [];
      for (const x of list) {
        if ((dropped.get(x.id) || 0) > mark) continue; seen.add(x.id); const e = entry(x.id);
        if (e.dirty || e.sending || e.touch > mark || (e.cur && e.base > x._updated)) { out.push(e.cur || x); continue; }
        if (e.base !== x._updated || !e.cur) { e.base = x._updated; e.baseDoc = x; e.cur = x; } out.push(e.cur);
      }
      const mine = []; for (const e of [...all.values()]) if (!seen.has(e.id)) { if (e.dirty || e.sending || e.touch > mark) mine.push(e.cur); else all.delete(e.id); }
      return [...mine.reverse(), ...out];
    },
    /** Is the server's list of versions different from what is shown here? */
    isStale: (versions) => { const ids = Object.keys(versions); for (const id of ids) { const e = all.get(id); if (!e ? !dropped.has(id) : versions[id] > e.base && !e.sending) return true; } return [...all.values()].some((e) => !(e.id in versions) && !e.dirty && !e.sending && e.base > 0); },
    save(doc, { immediate } = {}) {
      const e = entry(doc.id); e.cur = doc; e.dirty = true; e.touch = ++tick; e.fail = ''; dropped.delete(doc.id); emit();
      if (immediate) return flush(e);
      later(e, delay); return undefined;
    },
    /** Saves a few fields at once and rejects when the server refuses them; the refused values are not kept. */
    async patch(id, fields) {
      const e = entry(id); await flush(e);
      return slot(e, async () => {
        for (let i = 0; ; i++) {
          const sent = { ...e.cur, ...fields };
          try { const r = await put(id, strip(sent), e.base); e.base = r?._updated ?? e.base; e.baseDoc = sent; e.cur = { ...e.cur, ...fields }; e.touch = ++tick; onDoc(e.cur); return; }
          catch (x) { if (x?.code !== 'changed' || i > 4) throw x; const t = x.data.current; const m = merge3(e.baseDoc, e.cur, t); e.base = t._updated; e.baseDoc = t; e.cur = { ...m.doc, id }; onDoc(e.cur); }
        }
      });
    },
    /** A change the server makes by itself (a new access key). `call` returns { _was, _updated, … }, `apply` puts it in a copy of the item. */
    async server(id, call, apply) {
      const e = entry(id); await flush(e);
      return slot(e, async () => { const r = await call(); if (r._was === e.base) { e.base = r._updated; e.baseDoc = apply(e.baseDoc || e.cur, r); } e.cur = apply(e.cur, r); e.touch = ++tick; onDoc(e.cur); return r; });
    },
    drop, flushAll: () => Promise.all([...all.values()].map(flush)),
    /** The connection is back, or the window is in use again: do not wait for the next try. */
    retry() { for (const e of all.values()) if (e.fail === 'offline') { e.fail = ''; e.tries = 0; flush(e); } },
    unsaved: () => [...all.values()].filter((e) => e.dirty).map((e) => ({ id: e.id, doc: strip(e.cur), base: e.base })),
    open() { closed = false; },
    /** The screen is gone (signed out): one last try for what is waiting, then nothing is sent any more, so it can never land in another account. */
    close() { closed = true; const p = [...all.values()].map(flush); for (const e of all.values()) { clearTimeout(e.timer); e.timer = 0; } return Promise.all(p); },
  };
}
