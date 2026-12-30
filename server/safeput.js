// Safe transfers. A file that already exists is only replaced once the new one has arrived completely, and a connection that has gone quiet ends the transfer.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isLost } from './txengine.js';
const posix = path.posix;

export const STALL_MS = Number(process.env.POSTERN_STALL_MS) || 90_000;
const lost = (m) => Object.assign(new Error(m), { lost: true });
const LOST = 'The connection to the server was lost during the transfer. Reconnect and try again.';

/** Watches one SFTP connection during a transfer: run(promise) fails when the server's file channel closes or nothing moves for STALL_MS. FTP has its own time-out. */
export function watch(client, stallMs = STALL_MS) {
  if (client.isFtp) return { run: (p) => p, tick() {}, stop() {} };
  let fail; const broken = new Promise((_, no) => { fail = no; }); broken.catch(() => {});
  const ch = client.sftp; const gone = () => fail(lost(LOST)); for (const ev of ['close', 'end']) ch?.on?.(ev, gone);
  let timer = null; const tick = () => { clearTimeout(timer); timer = setTimeout(() => fail(lost(`Nothing moved for ${Math.round(stallMs / 1000)} seconds, so the transfer was stopped. Check the connection and try again.`)), stallMs); timer.unref?.(); };
  return {
    tick, stop() { clearTimeout(timer); for (const ev of ['close', 'end']) ch?.removeListener?.(ev, gone); },
    async run(p) { p.catch?.(() => {}); tick(); try { return await Promise.race([p, broken]); } finally { clearTimeout(timer); } },
  };
}
const denied = (e) => e?.code === 3 || e?.code === 550 || e?.code === 553 || /permission denied/i.test(String(e?.message));

/** put(path) writes the file to `path` on the server. `exists`: true / false when it is already known, otherwise it is looked up. Resolves to what put() returned. */
export async function safePut(client, target, put, { exists, check, run = (p) => p, tag = crypto.randomBytes(4).toString('hex') } = {}) {
  let st = null; if (exists !== false) { try { st = await run(client.stat(target)); } catch (e) { if (isLost(e)) throw e; } }
  if (st?.isDirectory) throw new Error('A folder with that name already exists on the server');
  if (!st) {
    let r; try { r = await run(put(target)); if (check) await run(check(target)); return r; }
    catch (e) { if (!isLost(e) && !e.keep && !denied(e)) await client.delete(target).catch(() => {}); throw e; }   // no half file under the real name
  }
  let real = target; if (!client.isFtp) { try { real = await run(client.realPath(target)) || target; } catch (e) { if (isLost(e)) throw e; } }   // a link keeps pointing to the same file
  const tmp = posix.join(posix.dirname(real), `.postern-${tag}.part`);
  let r;
  try { r = await run(put(tmp)); if (check) await run(check(tmp)); }
  catch (e) {
    if (isLost(e) || e.keep) throw e;   // the half file stays, to go on with it
    let made = true; try { await run(client.stat(tmp)); } catch { made = false; }
    if (made) await client.delete(tmp).catch(() => {});
    if (!made && denied(e)) { r = await run(put(target)); if (check) await run(check(target)); return r; }   // allowed to change this file but not to add one beside it
    throw e;
  }
  if (!client.isFtp && st.mode) await run(client.chmod(tmp, st.mode & 0o7777)).catch((e) => { if (isLost(e)) throw e; });
  try {
    if (client.isFtp) await client.rename(tmp, real); else await run(client.posixRename(tmp, real));
  } catch (e) {
    if (isLost(e)) throw e;
    const old = posix.join(posix.dirname(real), `.postern-${tag}.old`);   // servers that do not replace on rename: step aside, swap, clean up
    try { await run(client.rename(real, old)); } catch (e2) { await client.delete(tmp).catch(() => {}); throw e2; }
    try { await run(client.rename(tmp, real)); } catch (e2) { await client.rename(old, real).catch(() => {}); await client.delete(tmp).catch(() => {}); throw e2; }
    await client.delete(old).catch(() => {});
  }
  return r;
}

/** The same for a file on this computer: get(path) writes it, then it takes its place in one step. */
export async function safeGet(target, get, { tag = crypto.randomBytes(4).toString('hex') } = {}) {
  let real = target, mode = null; try { real = await fsp.realpath(target); const st = await fsp.stat(real); if (st.isDirectory()) throw Object.assign(new Error('A folder with that name already exists here'), { dir: true }); mode = st.mode & 0o777; } catch (e) { if (e.dir) throw e; }
  const tmp = path.join(path.dirname(real), `.postern-${tag}.part`);
  try { await get(tmp); if (mode !== null) await fsp.chmod(tmp, mode).catch(() => {}); await fsp.rename(tmp, real); } catch (e) { if (!e.keep && !isLost(e)) await fsp.rm(tmp, { force: true }).catch(() => {}); throw e; }
}
