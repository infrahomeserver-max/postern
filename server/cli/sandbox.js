// Runs the pre-request and test scripts of a collection for the terminal runner. The same code as in the app (sandbox/runner.html), in its own process:
// started with Node's permission model (no files, no other programs), with an empty environment, and without network functions. A script that hangs is stopped.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
if (process.send && process.env.POSTERN_SANDBOX === '1') { // the child
  const send = process.send.bind(process); let html = '';
  process.once('message', (m) => {
    html = m.html; const code = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
    // Only plain language features inside: no require, process, fetch, timers of the host or files. Messages go in and out as text.
    const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: true, wasm: false } });
    const listen = vm.runInContext(`(() => { const out = []; let onMessage = () => {}; globalThis.parent = { postMessage: (v) => out.push(JSON.stringify(v)) }; globalThis.addEventListener = (_n, f) => { onMessage = f; };
      return { give: (t) => onMessage({ source: globalThis.parent, data: JSON.parse(t) }), take: () => out.shift() }; })()`, ctx);
    vm.runInContext(code, ctx, { timeout: 5000 }); listen.take(); send({ ready: true });
    process.on('message', (j) => { listen.give(j.text); const wait = () => { const t = listen.take(); if (t) send({ text: t }); else setImmediate(wait); }; wait(); });
  });
  send({ hello: true });
}

const NONE = { tests: [], logs: [], error: '', env: {}, globals: {}, vars: {}, headers: [] };
/** A sandbox for one run. run(script, ctx) gives what the app's sandbox gives; stop() ends the process. */
export function openSandbox({ timeoutMs = 5000 } = {}) {
  const root = path.join(path.dirname(here), '..', '..', 'web'); const file = [path.join(root, 'dist', 'sandbox', 'runner.html'), path.join(root, 'public', 'sandbox', 'runner.html')].find((f) => fs.existsSync(f)); if (!file) throw new Error('The script runner is missing (web/dist/sandbox/runner.html)');
  const html = fs.readFileSync(file, 'utf8'); let child = null, up = null, n = 0;
  const start = () => { up = new Promise((ok, no) => {
    child = fork(here, [], { execArgv: ['--permission', `--allow-fs-read=${path.dirname(here)}`, '--disable-warning=ExperimentalWarning', '--disable-warning=SecurityWarning', '--max-old-space-size=256'], env: { POSTERN_SANDBOX: '1', ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'json' });
    let err = ''; child.stderr.on('data', (d) => { err = (err + d).slice(-500); }); child.once('error', no); child.once('exit', () => no(new Error('The script sandbox could not start. ' + err.trim().split('\n').pop())));
    child.on('message', function first(m) { if (m.hello) child.send({ html }); else if (m.ready) { child.off('message', first); ok(); } });
  }); return up; };
  const stop = () => { child?.removeAllListeners(); child?.on('error', () => {}); child?.kill('SIGKILL'); child = null; up = null; };
  return { stop, async run(script, ctx) {
    if (!script?.trim()) return { ...NONE }; await (up || start()); const id = String(++n);
    return new Promise((ok) => { const done = (v) => { clearTimeout(t); child?.removeAllListeners('message'); child?.removeAllListeners('exit'); ok(v); };
      const t = setTimeout(() => { stop(); done({ ...NONE, error: `Script timed out (${timeoutMs / 1000}s)` }); }, timeoutMs); child.once('exit', () => { child = null; up = null; done({ ...NONE, error: 'The script ended the sandbox' }); });
      child.on('message', (m) => { let v; try { v = JSON.parse(m.text); } catch { return; } if (v.id === id) done({ ...NONE, ...v }); }); child.send({ text: JSON.stringify({ id, script, ctx }) }); });
  } };
}
