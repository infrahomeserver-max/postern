// Moves one file in pieces that can be stopped at any moment and continued later, within a speed limit. Same calls for SFTP and FTP.
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import { Transform, Writable } from 'node:stream';
import { docs } from './db.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (fn) => new Promise((res, rej) => fn((err, ...a) => (err ? rej(err) : res(a))));

/* ---- settings of the Transfer screen (doc settings/transfer) ---- */
const seen = new Map();
export function txSettings(uid) {
  const c = seen.get(uid); if (c && Date.now() - c.at < 500) return c.v;
  const d = docs.get(uid, 'settings', 'transfer') || {}; const n = Math.trunc(Number(d.limitKB));
  const v = { limitKB: Number.isFinite(n) && n > 0 ? Math.min(10_000_000, Math.max(10, n)) : 0, on: d.on === true, skip: String(d.skip || '').slice(0, 4000), only: String(d.only || '').slice(0, 4000) };
  if (seen.size > 500) seen.clear(); seen.set(uid, { at: Date.now(), v }); return v;
}

export const dropTxSettings = (uid) => seen.delete(uid);   // a saved change counts at once

/* ---- speed limit: one budget for everything an account transfers ---- */
const budget = new Map();
export async function take(uid, bytes, alive = () => {}) {
  alive(); const rate = txSettings(uid).limitKB * 1024; if (!rate) return;
  let b = budget.get(uid); if (!b || b.rate !== rate) { b = { rate, next: 0 }; budget.set(uid, b); }
  const at = Math.max(Date.now(), b.next); b.next = at + (bytes / rate) * 1000;
  while (Date.now() < at) { await sleep(Math.min(200, at - Date.now())); alive(); if (txSettings(uid).limitKB * 1024 !== rate) return; }   // a changed limit counts at once
}

/* ---- SFTP: many pieces on the way at once. `ack` is how far the file is complete without a gap: from there it can go on. ---- */
async function pieces({ from, size, chunk, window, move, onAck }) {
  let next = from, ack = from, failure = null; const got = new Map();
  const worker = async () => {
    while (!failure && next < size) {
      const pos = next, len = Math.min(chunk, size - next); next += len;
      try { await move(pos, len); got.set(pos, len); while (got.has(ack)) { const l = got.get(ack); got.delete(ack); ack += l; } onAck(ack); } catch (e) { failure ||= e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(window, Math.ceil((size - from) / chunk)) }, worker)); if (failure) throw failure;
}
const CHANGED = 'The file changed while it was being transferred';
async function sftpPut(sftp, file, remote, from, { size, chunk, window, gate, onAck }) {
  const fd = await fsp.open(file, 'r'); let h;
  try {
    [h] = await call((cb) => sftp.open(remote, from > 0 ? 'r+' : 'w', cb));
    await pieces({ from, size, chunk, window, onAck, move: async (pos, len) => { await gate(len); const b = Buffer.allocUnsafe(len); let n = 0; while (n < len) { const r = await fd.read(b, n, len - n, pos + n); if (!r.bytesRead) throw new Error(CHANGED); n += r.bytesRead; } await call((cb) => sftp.write(h, b, 0, len, pos, cb)); } });
    const x = h; h = null; await call((cb) => sftp.close(x, cb));
  } finally { await fd.close().catch(() => {}); if (h) sftp.close(h, () => {}); }
}
async function sftpGet(sftp, remote, file, from, { size, chunk, window, gate, onAck }) {
  const fd = await fsp.open(file, from > 0 ? 'r+' : 'w'); let h;
  try {
    [h] = await call((cb) => sftp.open(remote, 'r', cb));
    await pieces({ from, size, chunk, window, onAck, move: async (pos, len) => { await gate(len); const b = Buffer.allocUnsafe(len); let n = 0; while (n < len) { const [k] = await call((cb) => sftp.read(h, b, n, len - n, pos + n, cb)); if (!k) throw new Error(CHANGED); n += k; } await fd.write(b, 0, len, pos); } });
  } finally { await fd.close().catch(() => {}); if (h) sftp.close(h, () => {}); }
}

/* ---- FTP: one stream, in order ---- */
async function ftpPut(client, file, remote, from, { gate, onAck }) {
  let at = from; const src = fs.createReadStream(file, { start: from, highWaterMark: 32768 });
  const t = new Transform({ transform(c, _e, cb) { gate(c.length).then(() => { at += c.length; onAck(at); cb(null, c); }, cb); } }); src.on('error', (e) => t.destroy(e)); src.pipe(t);
  try { await client.stream((c) => (from > 0 ? c.appendFrom(t, remote) : c.uploadFrom(t, remote))); } finally { src.destroy(); }
}
async function ftpGet(client, remote, file, from, { gate, onAck }) {
  const fd = await fsp.open(file, from > 0 ? 'r+' : 'w'); let at = from;
  const w = new Writable({ write(c, _e, cb) { (async () => { await gate(c.length); await fd.write(c, 0, c.length, at); at += c.length; onAck(at); })().then(() => cb(), cb); } });
  try { await client.stream((c) => c.downloadTo(w, remote, from)); } finally { await fd.close().catch(() => {}); }
}
/** put / get one file, starting at byte `from`. o: { size, chunk, window, gate(bytes), onAck(position) } */
export const putFile = (client, file, remote, from, o) => (client.isFtp ? ftpPut(client, file, remote, from, o) : sftpPut(client.sftp, file, remote, from, o));
export const getFile = (client, remote, file, from, o) => (client.isFtp ? ftpGet(client, remote, file, from, o) : sftpGet(client.sftp, remote, file, from, o));

const CODES = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNREFUSED', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNABORTED', 'ERR_NOT_CONNECTED', 'ERR_STREAM_PREMATURE_CLOSE', 421, 426]);
/** Did the connection go, as opposed to the server refusing this file? */
export const isLost = (e) => !!e && (e.lost === true || CODES.has(e.code) || /client is closed|closed because|timeout \(|no response from server|not connected|no sftp connection|connection (was )?(lost|closed|ended)|socket (disconnected|hang up|closed)|sent FIN|timed out while waiting for handshake/i.test(String(e.message)));
