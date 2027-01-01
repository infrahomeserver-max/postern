// Starts a real Postern server on a free port with its own data folder, and a signed-in client for it.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net'; import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tmpDir = (n = 'x') => fs.mkdtempSync(path.join(os.tmpdir(), `postern-test-${n}-`));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
/** Waits until a server answers: as long as it needs (a busy disk or many tests at once make it slow), but not after it has stopped. `gone()` = has it stopped? */
export async function up(url, gone = () => false, ms = 90000) { for (const t0 = Date.now(); Date.now() - t0 < ms && !gone();) { try { const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); await r.arrayBuffer(); return true; } catch { await sleep(60); } } return false; }
/** For tests that start the server themselves: waits for it, and says what happened when it does not come up. */
export async function ready(url, proc) { if (await up(url, () => proc.exitCode !== null || proc.signalCode !== null)) return; throw new Error(proc.exitCode !== null ? `the server stopped while starting, with code ${proc.exitCode}` : `the server did not answer at ${url}`); }
export { freePort };
export async function start(dir, env = {}, again = 3) {
  const port = await freePort(); let log = ''; let code = null;
  const p = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', PORT: String(port), POSTERN_MOCK_PORT: String(await freePort()), DEVHUB_DATA: dir, POSTERN_BACKUP_DELAY_MS: '3600000', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; }); const exited = new Promise((r) => p.on('exit', (c, s) => { code = c ?? s; r(); }));
  const base = `http://127.0.0.1:${port}`; const ok = await up(base + '/api/ping', () => code !== null);
  if (!ok && code !== null && again > 0 && !env.PORT && /EADDRINUSE|already in use/i.test(log)) return start(dir, env, again - 1);   // another program took the port in between
  return { base, get log() { return log; }, get dead() { return code; }, async stop(sig = 'SIGTERM') { if (code === null) p.kill(sig); await exited; } };
}
export function client(base) {
  let ck = '';
  const f = async (method, url, body, extra = {}) => {
    const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'devhub', ...(body !== undefined ? { 'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' } : {}), ...(ck ? { cookie: ck } : {}), ...extra }, body: body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const c = r.headers.getSetCookie(); if (c.length) ck = c[0].split(';')[0]; const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* text */ } return { status: r.status, text, json, headers: r.headers };
  };
  f.register = (username) => f('POST', '/api/auth/register', { username, password: 'passw0rd123' }); f.login = (username) => f('POST', '/api/auth/login', { username, password: 'passw0rd123' }); return f;
}
