// The transfer queue. One queue per connection, one job at a time; a job is a file, or a folder with everything in it.
//   - connection lost: connects again by itself and goes on in the middle of the file
//   - a file that is refused does not stop the rest; what failed and why is listed, and only that is tried again
//   - pause and cancel work in the middle of a file
import crypto from 'node:crypto'; import fsp from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path';
import { safePut, safeGet, watch } from './safeput.js'; import { putFile, getFile, isLost, sleep, take, txSettings } from './txengine.js';
import { nameFilter, dropEmptyFolders } from './namefilter.js'; import { getNet } from './netconf.js';
const posix = path.posix;
export const LOST = 'The connection to the server was lost.';
/** Pauses between attempts to connect again: about 5 minutes in all. */
const WAITS = String(process.env.POSTERN_RECONNECT_MS || '0,2000,5000,10000,20000,30000,30000,30000,60000,60000,60000').split(',').map(Number);
const SAME_ERROR_MAX = 25;   // so many files in a row refused for the same reason (disk full): stop instead of trying thousands more
const keep = (what) => Object.assign(new Error(what), { keep: true });   // stopped on purpose: the part that arrived stays, to go on from there

export function transferQueue({ jobs, sessions, localSafe, mustBeInside, walkLocal, walkRemote, friendly, verifyTransfer }) {
  const refresh = (job) => { let done = 0, files = 0; for (const e of job.items || []) if (e.ok) { done += (e.size || 0) * job.times; if (!e.dir) files++; } job.base = done; job.files = files; if (!job.live) job.done = done; };

  /** What there is to do. Made once; a retry goes on with the same list. */
  async function plan(job, client, w) {
    const f = nameFilter(txSettings(job.uid)); const skip = { n: 0, f: 0 }; let items;
    if (job.only) items = job.only.map((rel) => ({ rel }));   // chosen by hand in the folder comparison: no filter
    else if (job.dir === 'up') items = await walkLocal(await localSafe(job.local), '', skip, [], f);
    else { const st = await w.run(client.stat(job.remote)); items = st.isDirectory ? await walkRemote(client, job.remote, '', w, f, skip) : [{ rel: '', size: st.size }]; }
    if (f && !job.only && txSettings(job.uid).only.trim()) items = dropEmptyFolders(items);
    if (job.only) for (const e of items) { try { e.size = job.dir === 'up' ? (await fsp.stat(await localSafe(posix.join(job.local, e.rel)))).size : (await w.run(client.stat(posix.join(job.remote, e.rel)))).size; } catch (x) { if (isLost(x)) throw x; e.size = 0; } }
    const notes = []; if (skip.n) notes.push(`${skip.n} link${skip.n === 1 ? '' : 's'} left out: they lead out of this folder, in a circle or nowhere`); if (skip.f) notes.push(`${skip.f} item${skip.f === 1 ? '' : 's'} left out by the name filter`);
    job.note = notes.join('. '); job.times = job.dir === 'copy' ? 2 : 1; job.items = items; job.count = items.filter((e) => !e.dir).length; job.total = items.reduce((a, e) => a + (e.size || 0), 0) * job.times;
  }

  /** Goes through everything that is not done yet. Throws only for reasons that concern the whole job. */
  async function pass(job, s) {
    const client = s.client, NC = getNet(job.uid), w = watch(client);
    const alive = () => { w.tick(); if (job.cancel) throw keep('cancelled'); if (s.paused) throw keep('paused'); };
    const gate = (n) => take(job.uid, n, alive);
    const o = (e, plus = 0) => { const slow = txSettings(job.uid).limitKB; return { size: e.size, chunk: slow && slow < 4096 ? 32768 : NC.sftpChunkKB * 1024, window: slow && slow < 4096 ? 4 : NC.sftpConcurrency, gate, onAck: (at) => { w.tick(); e.at = at; job.live = true; job.done = job.base + plus + at; } }; };
    const dirs = new Map(); const there = async (target) => { // what a folder already holds, looked up once per folder and not once per file
      const d = posix.dirname(target); if (!dirs.has(d)) { let names = null; try { names = new Set((await w.run(client.list(d))).map((x) => x.name)); } catch (x) { if (isLost(x)) throw x; } dirs.set(d, names); }
      const names = dirs.get(d); return names ? names.has(posix.basename(target)) : undefined; };
    /** Where to go on: only in the same half file, made from the same source. */
    const start = async (e, to, stamp, sizeOf) => { if (e.to !== to || e.stamp !== stamp || !e.at) { e.to = to; e.stamp = stamp; e.at = 0; return 0; } let have = 0; try { have = await sizeOf(to); } catch (x) { if (isLost(x)) throw x; } e.at = Math.min(client.isFtp ? have : e.at, have, e.size); if (e.at) job.resumed = (job.resumed || 0) + 1; return e.at; };
    const localStamp = async (f) => { const st = await fsp.stat(f); return `${st.size}:${st.mtimeMs}`; };
    const put = async (e, abs, target, plus) => {
      const st = await fsp.stat(abs); e.size = st.size; const stamp = `${st.size}:${st.mtimeMs}`;
      if (e.existed === undefined) e.existed = await (job.items.length > 1 ? there(target) : w.run(client.stat(target)).then(() => true, (x) => { if (isLost(x)) throw x; return false; }));
      await safePut(client, target, async (to) => { const from = await start(e, to, stamp, async (p) => (await client.stat(p)).size); await putFile(client, abs, to, from, o(e, plus)); },
        { exists: e.existed, tag: e.tag ||= crypto.randomBytes(4).toString('hex'), run: w.run, check: async (to) => { if (await localStamp(abs) !== stamp) throw new Error('The file changed while it was being transferred'); await verifyTransfer(client, abs, to, job.verify); } });
    };
    const get = async (e, from, target, plus) => {
      const st = await w.run(client.stat(from)); if (st.isDirectory) throw new Error('This is a folder on the server'); e.size = st.size;
      await safeGet(target, async (to) => { const at = await start(e, to, `${st.size}:${st.modifyTime || 0}`, async (p) => (await fsp.stat(p)).size); await w.run(getFile(client, from, to, at, o(e, plus))); await w.run(verifyTransfer(client, to, from, job.verify)); }, { tag: e.tag ||= crypto.randomBytes(4).toString('hex') });
    };
    try {
      if (!job.items) await plan(job, client, w);
      refresh(job); let row = 0, why = '';
      const base = job.dir === 'copy' ? null : await localSafe(job.local); const at = (root, rel) => (rel ? posix.join(root, rel) : root);
      const mkRemote = new Set();
      for (const e of job.items) {
        if (e.ok) continue; alive(); job.live = false; job.current = e.rel || job.name; e.error = '';
        const here = base && (e.rel ? path.join(base, ...e.rel.split('/')) : base); const far = at(job.remote, e.rel);
        try {
          if (job.dir === 'up') {
            if (e.dir) await w.run(client.mkdir(far, true));
            else { if (job.only && e.rel.includes('/') && !mkRemote.has(posix.dirname(far))) { await w.run(client.mkdir(posix.dirname(far), true)); mkRemote.add(posix.dirname(far)); } await put(e, await mustBeInside(here), far, 0); }
          } else if (job.dir === 'down') {
            const target = await mustBeInside(here); await fsp.mkdir(e.dir ? target : path.dirname(target), { recursive: true }); if (!e.dir) await get(e, far, target, 0);
          } else {   // server to server inside one connection, through a temporary file here
            const to = at(job.to, e.rel); if (e.dir) await w.run(client.mkdir(to, true));
            else {
              if (job.only && e.rel.includes('/') && !mkRemote.has(posix.dirname(to))) { await w.run(client.mkdir(posix.dirname(to), true)); mkRemote.add(posix.dirname(to)); }
              job.tmp ||= await fsp.mkdtemp(path.join(os.tmpdir(), 'postern-cp-')); const f = path.join(job.tmp, 'f');
              if (e.got !== f) { await get(e, far, f, 0); e.got = f; e.at = 0; e.to = ''; e.tag = ''; } await put(e, f, to, e.size); await fsp.rm(f, { force: true });
            }
          }
          e.ok = true; job.live = false; refresh(job); row = 0;
        } catch (x) {
          if (x.keep || job.cancel || s.paused || isLost(x)) throw x;
          e.error = friendly(x); e.at = 0; e.to = ''; e.existed = undefined; e.got = undefined; if (e.dir && !e.rel) throw x;
          row = e.error === why ? row + 1 : 1; why = e.error; if (row >= SAME_ERROR_MAX) { job.stopped = `Stopped after ${row} files in a row failed: ${why}`; break; }
        }
      }
      job.total = job.items.reduce((a, e) => a + (e.size || 0), 0) * job.times;
    } finally { w.stop(); job.live = false; }
  }

  async function connectAgain(job, s, why) {
    if (!s.reopen) return why;
    for (const [i, ms] of WAITS.entries()) {
      job.state = 'waiting'; job.attempt = i + 1; job.attempts = WAITS.length; job.now = false; const until = Date.now() + ms; job.nextTry = until;
      while (Date.now() < until && !job.now) { if (job.cancel || s.closed) return ''; await sleep(Math.min(100, until - Date.now())); }
      if (job.cancel || s.closed) return '';
      try { await s.reopen(); return null; } catch (e) { why = friendly(e); if (e.final) return why; }
    }
    return `${LOST} ${WAITS.length} attempts to connect again failed${why ? ': ' + why : '.'}`;
  }

  async function run(job, s) {
    Object.assign(job, { started: Date.now(), finished: 0, error: '', stopped: '' }); let quick = 0;
    for (;;) {
      job.state = 'running'; const before = job.done;
      try {
        if (s.down) throw Object.assign(new Error(LOST), { lost: true });
        await pass(job, s);
        const bad = job.items.filter((e) => e.error), n = job.items.filter((e) => !e.ok).length;
        if (!n) job.state = 'done'; else { job.state = 'error'; job.error = job.stopped || (job.count <= 1 ? bad[0]?.error : `${bad.length} of ${job.count} files failed`) || 'Not everything was transferred'; }
        break;
      } catch (e) {
        if (job.cancel || s.closed) { job.state = 'cancelled'; break; }
        if (s.paused) { job.state = 'paused'; while (s.paused && !job.cancel && !s.closed) await sleep(80); if (job.cancel || s.closed) { job.state = 'cancelled'; break; } continue; }
        if (!isLost(e)) { job.state = 'error'; job.error = friendly(e); break; }
        quick = job.done > before ? 0 : quick + 1;   // it connects each time but never gets anywhere (a server that takes the connection and then stops)
        const gaveUp = quick > 3 ? friendly(e) : await connectAgain(job, s, friendly(e));
        if (job.cancel || s.closed) { job.state = 'cancelled'; break; }
        if (gaveUp !== null) { s.gaveUp = true; job.state = 'error'; job.error = gaveUp || LOST; break; }
      }
    }
    if (job.state === 'cancelled') { job.state = 'running'; await leftovers(job, s); job.state = 'cancelled'; }   // it counts as cancelled only when the half file is gone
    if (job.state !== 'error' && job.tmp) { await fsp.rm(job.tmp, { recursive: true, force: true }).catch(() => {}); job.tmp = ''; for (const e of job.items || []) e.got = undefined; }
    job.current = ''; job.nextTry = 0; job.live = false; refresh(job); job.finished = Date.now();
  }

  /** Removes the half file of a job that will not go on. */
  async function leftovers(job, s) {
    for (const e of job.items || []) if (!e.ok && e.to && (posix.basename(e.to.replaceAll('\\', '/')).startsWith('.postern-') || e.existed === false)) {   // never a file that was there before
      if (job.dir === 'down' || !e.to.startsWith('/') || e.to.startsWith(job.tmp || '\0')) await fsp.rm(e.to, { force: true }).catch(() => {});
      else if (!s.down && !s.ended) await Promise.race([s.client.delete(e.to).catch(() => {}), sleep(4000)]);
      e.at = 0; e.to = ''; e.existed = undefined;
    }
    if (job.tmp) { await fsp.rm(job.tmp, { recursive: true, force: true }).catch(() => {}); job.tmp = ''; for (const e of job.items || []) e.got = undefined; }
  }

  async function pump(s) {
    if (s.working) return; s.working = true;
    try {
      for (;;) {
        const job = [...jobs.values()].find((j) => j.s === s && j.state === 'queued'); if (!job) break;
        if (s.closed) { job.state = 'cancelled'; job.finished = Date.now(); continue; }
        if (s.paused) { await sleep(80); continue; }
        if (s.gaveUp) { job.state = 'error'; job.error = `${LOST} Press Retry when the server can be reached again.`; job.finished = Date.now(); continue; }
        await run(job, s);
      }
    } finally { s.working = false; s.last = Date.now(); if (s.down) { sessions.delete(s.sid); s.client?.end?.().catch?.(() => {}); } }
  }

  return {
    add(job, s) { Object.assign(job, { s, sid: s.sid, total: 0, done: 0, base: 0, times: 1, files: 0, count: 0, state: 'queued', error: '', note: '', items: null }); jobs.set(job.id, job); pump(s); return job.id; },
    cancel(job) { job.cancel = true; if (job.state === 'queued' || job.state === 'error') { job.state = 'cancelled'; job.finished = Date.now(); return leftovers(job, job.s); } return undefined; },
    retry(job) { if (!['error', 'cancelled'].includes(job.state)) return; job.cancel = false; job.error = ''; job.s.gaveUp = false; for (const e of job.items || []) e.error = ''; job.state = 'queued'; job.finished = 0; pump(job.s); },
    leftovers,
    view: ({ uid: _u, s, items, tmp: _t, base: _b, live: _l, only: _o, cancel: _c, times: _x, stopped: _p, ...j }) => { const bad = (items || []).filter((e) => e.error); return { ...j, sidPaused: !!s.paused, failedCount: bad.length, failed: bad.slice(0, 200).map((e) => ({ name: e.rel || j.name, error: e.error })) }; },
  };
}
