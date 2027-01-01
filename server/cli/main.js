// postern run <collection.json>    sends every request of a collection, runs its tests, and ends with 0 (all passed), 1 (something failed) or 2 (it could not start)
// postern mock <mocks.json>        answers with exported mocks until Ctrl+C
// Works from files the app exports. It never opens your Postern data: a throwaway folder is used and removed at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json'), 'utf8')).version;
export const HELP = `Postern ${VERSION} in the terminal

  postern run <collection.json> [options]     send every request and run its tests
      --env <file>          an environment exported from Postern
      --var <name=value>    set one variable (repeat for more); wins over --env
      --folder <name>       only this folder or request (repeat for more)
      --iterations <n>      run everything n times (default 1)
      --delay <ms>          wait between requests
      --timeout <ms>        longest wait for one answer (default 30000)
      --bail                stop at the first failure
      --cookies             keep cookies between the requests
      --insecure            accept certificates that cannot be checked
      --json <file>         write the results as JSON
      --junit <file>        write the results as JUnit XML, for build servers
      --quiet               only failures and the summary

  postern mock <mocks.json> [options]         answer with mocks exported from Postern
      --port <n>            default 18080
      --host <address>      default 127.0.0.1 (this computer only); 0.0.0.0 lets others in

  Ends with 0 when all passed, 1 when something failed, 2 when it could not start.
`;
const FLAGS = { run: { env: 1, var: 'many', folder: 'many', iterations: 1, delay: 1, timeout: 1, bail: 0, cookies: 0, insecure: 0, json: 1, junit: 1, quiet: 0 }, mock: { port: 1, host: 1 } };
class Usage extends Error {}
export function parseArgs(argv) {
  const [cmd, ...rest] = argv; if (!cmd || ['help', '--help', '-h'].includes(cmd) || rest.includes('--help') || rest.includes('-h')) return { cmd: 'help' }; if (cmd === '--version') return { cmd: 'version' };
  if (!Object.hasOwn(FLAGS, cmd)) throw new Usage(`Unknown command “${cmd}”`); const known = FLAGS[cmd], o = {}, files = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]; if (!a.startsWith('--')) { files.push(a); continue; } const eq = a.indexOf('='); const name = a.slice(2, eq < 0 ? undefined : eq); if (!Object.hasOwn(known, name)) throw new Usage(`Unknown option --${name}`);
    if (known[name] === 0) { if (eq >= 0) throw new Usage(`--${name} takes no value`); o[name] = true; continue; } const v = eq >= 0 ? a.slice(eq + 1) : rest[++i]; if (v === undefined) throw new Usage(`--${name} needs a value`); if (known[name] === 'many') (o[name] ??= []).push(v); else o[name] = v;
  }
  for (const [k, lo, hi] of [['iterations', 1, 100000], ['delay', 0, 600000], ['timeout', 100, 300000], ['port', 0, 65535]]) if (o[k] !== undefined) { const n = Number(o[k]); if (!Number.isInteger(n) || n < lo || n > hi) throw new Usage(`--${k} must be a whole number from ${lo} to ${hi}`); o[k] = n; }
  if (files.length !== 1) throw new Usage(files.length ? 'Give one file at a time' : `Give the file to ${cmd === 'run' ? 'run' : 'answer with'}`); return { cmd, file: files[0], o };
}
const readJson = (f, what) => { let t; try { t = fs.readFileSync(f, 'utf8'); } catch (e) { throw new Usage(`Cannot read ${what} ${f}: ${e.code === 'ENOENT' ? 'there is no such file' : e.message}`); } try { return JSON.parse(t.replace(/^\uFEFF/, '')); } catch { throw new Usage(`${f} is not valid JSON`); } };

/* ---- output, in the style of docs/CLI_STYLE.md ---- */
const color = process.stdout.isTTY && !process.env.NO_COLOR; const paint = (n, s) => (color ? `\x1b[${n}m${s}\x1b[0m` : s); const PAD = ' '.repeat(13);
const clean = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ''); // an answer must not be able to steer the terminal
const line = (sym, c, text) => console.log(`${paint(90, new Date().toTimeString().slice(0, 8))}  ${paint(c, sym)}  ${text}`); const rule = () => console.log(paint(90, '─'.repeat(Math.min(78, Math.max(56, process.stdout.columns || 78)))));
const xml = (s) => clean(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\uFFFE\uFFFF]/g, '');
export function junit(name, rows) {
  const suites = rows.map((r) => { const cases = r.tests.length ? r.tests : [{ name: r.name, pass: r.ok, error: r.error }]; const bad = cases.filter((t) => !t.pass).length;
    return `  <testsuite name="${xml(r.name)}" tests="${cases.length}" failures="${bad}" time="${((r.ms || 0) / 1000).toFixed(3)}">\n${cases.map((t) => `    <testcase classname="${xml(name)}" name="${xml(t.name)}" time="0"${t.pass ? '/>' : `><failure message="${xml(t.error || r.error || 'failed')}"/></testcase>`}`).join('\n')}\n  </testsuite>`; });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="${xml(name)}">\n${suites.join('\n')}\n</testsuites>\n`;
}
const NO_CONTENT = new Set(['Script error']);

async function run(file, o) {
  const { fromCollectionJson, envFromJson, collectionVars } = await import('../shared/collfile.js'); const core = await import('../shared/reqcore.js');
  const j = readJson(file, 'the collection'); if (!j?.info || !Array.isArray(j.item)) throw new Usage(`${file} is not a collection. In Postern: right-click a collection, Export.`); const col = fromCollectionJson(j);
  let list = core.flatRequests(col.items); const sockets = JSON.stringify(j).includes('"ws":') ? (() => { let n = 0; core.walk(col.items, (it) => { if (it.ws) n++; }); return n; })() : 0;
  if (o.folder) { const want = o.folder.map((x) => x.toLowerCase()); list = list.filter(({ req, path: p }) => want.some((w) => req.name.toLowerCase() === w || p.toLowerCase() === w || p.toLowerCase().startsWith(w + ' / ') || p.toLowerCase().split(' / ').includes(w))); if (!list.length) throw new Usage(`Nothing in this collection is called “${o.folder.join('”, “')}”`); }
  if (!list.length) throw new Usage('This collection has no requests'); const env = o.env ? core.envToVars((() => { const e = readJson(o.env, 'the environment'); if (!Array.isArray(e?.values)) throw new Usage(`${o.env} is not an environment exported from Postern`); return envFromJson(e); })()) : {}; for (const v of collectionVars(j)) if (!Object.hasOwn(env, v.key)) env[v.key] = v.value;
  for (const v of o.var || []) { const i = v.indexOf('='); if (i < 1) throw new Usage(`--var needs name=value, not “${v}”`); env[v.slice(0, i)] = v.slice(i + 1); }
  for (const f of [o.json, o.junit]) if (f) { try { fs.accessSync(path.dirname(path.resolve(f)), fs.constants.W_OK); } catch { throw new Usage(`Cannot write to ${f}`); } }
  const { sendRequest } = await import('../http.js'); const { NET_DEFAULTS } = await import('../netconf.js'); const { Jar } = await import('../cookies.js'); const { openSandbox } = await import('./sandbox.js');
  const net0 = { ...NET_DEFAULTS, proxyMode: 'system', timeoutMs: o.timeout ?? NET_DEFAULTS.timeoutMs, verifySsl: !o.insecure }; const jar = o.cookies ? new Jar() : null; const box = openSandbox(); let dom = false; let stopped = false;
  const execute = core.makeExecute({ runScript: (s, ctx) => box.run(s, ctx),
    send: async (spec) => { if (/^mock:/i.test(spec.url)) throw new Error('mock:// addresses only work inside the app. Use the full address of the mock.'); if (o.insecure) spec.verifySsl = false; const own = spec.cookies === false ? null : jar || (spec.cookies === true ? (list.jar ??= new Jar()) : null); return (await sendRequest(net0, spec, { jar: own })).answer; },
    loadXml: async () => { const m = await import('../shared/soapcheck.js'); if (!dom) { const { DOMParser } = await import('@xmldom/xmldom'); const xp = (await import('xpath')).default; dom = true;
      m.useDom({ parse: (t) => { let bad = ''; let d; try { d = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') bad ||= msg; } }).parseFromString(t, 'text/xml'); } catch { bad = 'x'; } if (bad || !d?.documentElement) throw new Error('Response is not well-formed XML'); return d; }, evaluate: (e, d, ns) => xp.evaluate(e, d, { lookupNamespaceURI: ns }, 0, null) }); } return m; } });
  process.on('SIGINT', () => { if (stopped) process.exit(130); stopped = true; }); const rows = [], times = o.iterations ?? 1; const t0 = Date.now(); const scope = { env, globals: {}, vars: {} };
  console.log(`${paint(1, 'Postern run')}  ·  ${paint(90, clean(col.name))}`); rule(); line('●', 96, `${list.length} request${list.length === 1 ? '' : 's'}${times > 1 ? `, ${times} times` : ''}`); if (sockets) line('·', 90, `${sockets} WebSocket${sockets === 1 ? ' is' : 's are'} left out: a run has only requests with one answer`);
  outer: for (let n = 1; n <= times; n++) for (const { req, path: p } of list) {
    if (stopped) break outer; const name = (p ? p + ' / ' : '') + req.name, row = { name, method: req.method, iteration: n, tests: [], ok: false }; const at = Date.now();
    try { const r = await execute(req, scope); Object.assign(row, { url: r.prepared.url.replace(/\?.*$/, ''), status: r.resp.status, ms: r.resp.timeMs, size: r.resp.size, tests: r.tests.map((t) => ({ name: String(t.name), pass: !!t.pass, error: t.error || undefined })) }); row.ok = row.tests.length ? row.tests.every((t) => t.pass) : row.status < 400; const pre = r.logs.find((l) => l.level === 'error' && /^Pre-request script: /.test(l.text)); if (pre) { row.ok = false; row.error = pre.text; } else if (!row.ok && !row.tests.length) row.error = `status ${row.status}`; }
    catch (e) { row.error = e.message; row.ms = Date.now() - at; }
    rows.push(row); const good = row.tests.filter((t) => t.pass).length;
    if (!o.quiet || !row.ok) line(row.ok ? '✔' : '✖', row.ok ? 92 : 91, `${paint(row.ok ? 0 : 91, `${row.method} ${clean(name)}`)}  ${row.status ?? ''}${row.tests.length ? paint(90, `  ${good}/${row.tests.length} tests`) : ''}${paint(90, `   ${row.ms} ms`)}`);
    if (row.error) console.log(PAD + paint(91, clean(row.error))); for (const t of row.tests) if (!t.pass) console.log(PAD + paint(91, `${clean(t.name)}${t.error ? ': ' + clean(t.error) : ''}`)); if (!row.ok && o.bail) { line('!', 93, 'Stopped at the first failure (--bail)'); break outer; } if (o.delay && !stopped) await new Promise((r) => setTimeout(r, o.delay));
  }
  box.stop(); const failed = rows.filter((r) => !r.ok).length, tests = rows.flatMap((r) => r.tests).filter((t) => !NO_CONTENT.has(t.name)); const sum = { requests: rows.length, failed, tests: tests.length, testsFailed: tests.filter((t) => !t.pass).length, ms: Date.now() - t0 };
  if (o.json) fs.writeFileSync(o.json, JSON.stringify({ collection: col.name, at: new Date(t0).toISOString(), summary: sum, results: rows }, null, 2)); if (o.junit) fs.writeFileSync(o.junit, junit(col.name, rows));
  rule(); if (stopped) line('!', 93, 'Stopped by you'); line(failed || stopped ? '✖' : '✔', failed || stopped ? 91 : 92, paint(1, `${rows.length - failed} of ${rows.length} requests passed`) + (tests.length ? `, ${tests.length - sum.testsFailed} of ${tests.length} tests` : '') + paint(90, `   total ${(sum.ms / 1000).toFixed(1)}s`)); return failed || stopped ? 1 : 0;
}

async function mock(file, o) {
  const j = readJson(file, 'the mocks'); const list = Array.isArray(j) ? j : j?.mocks; if (!Array.isArray(list) || !list.length || !list.every((m) => m && Array.isArray(m.routes))) throw new Usage(`${file} has no mock servers. In Postern: Mocks, Export.`);
  const { docs, db } = await import('../db.js'); const m = await import('../mock.js'); const express = (await import('express')).default; const crypto = await import('node:crypto');
  db.prepare('INSERT INTO users(username,salt,hash,created) VALUES(?,?,?,?)').run('runner', Buffer.alloc(16), Buffer.alloc(32), Date.now()); const uid = Number(db.prepare('SELECT id FROM users').get().id); const names = new Set(), out = [];
  for (const x of list) { const base = String(x.name || 'mock').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mock'; let slug = base, n = 2; while (names.has(slug)) slug = `${base}-${n++}`; names.add(slug); const id = crypto.randomUUID(); const doc = m.checkMockDoc({ name: x.name, routes: x.routes, fallback: x.fallback, cors: x.cors, enabled: x.enabled !== false }, uid, id); docs.put(uid, 'mock', id, doc); out.push({ slug, id, name: x.name, n: x.routes.length }); }
  const app = express(); app.disable('x-powered-by'); const go = (id, rest, req, res) => m.serveMock(req, res, { id, rest, ip: req.ip, scope: 'app' });
  app.all('/*path', m.rawBody, (req, res) => { const s = req.path.split('/').filter(Boolean).map((v) => { try { return decodeURIComponent(v); } catch { return v; } }); const hit = out.find((x) => x.slug === s[0]?.toLowerCase()); if (hit && out.length > 1) return go(hit.id, s.slice(1), req, res); if (out.length === 1) return go(out[0].id, s, req, res); return res.status(404).json({ error: 'Not found', mocks: out.map((x) => '/' + x.slug) }); }); app.all('/', m.rawBody, (req, res) => (out.length === 1 ? go(out[0].id, [], req, res) : res.json({ mocks: out.map((x) => '/' + x.slug) })));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _q, res, _n) => { if (!res.headersSent) res.status(err.status || 400).json({ error: 'Bad request' }); else res.destroy(); });
  const host = o.host ?? '127.0.0.1', port = o.port ?? 18080; const srv = await new Promise((ok, no) => { const s = app.listen(port, host); s.once('listening', () => ok(s)); s.once('error', (e) => no(new Usage(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Choose another one with --port.` : e.message))); });
  const at = `http://${host === '0.0.0.0' || host === '::' ? 'localhost' : host.includes(':') ? `[${host}]` : host}:${srv.address().port}`; console.log(`${paint(1, 'Postern mock')}  ·  ${paint(90, path.basename(file))}`); rule(); for (const x of out) line('✔', 92, `${clean(x.name)}  ${paint(96, out.length > 1 ? `${at}/${x.slug}` : at)}${paint(90, `   ${x.n} route${x.n === 1 ? '' : 's'}`)}`); if (!/^(127\.|localhost$|::1$)/.test(host)) line('!', 93, 'Other computers can call this mock while it runs'); line('·', 90, 'Ctrl+C stops it');
  m.calls.on('call', (e) => line('·', 90, `${e.method ?? ''} ${clean(e.path ?? '')}  ${e.status}`)); await new Promise((ok) => { process.once('SIGINT', ok); process.once('SIGTERM', ok); }); srv.closeAllConnections?.(); srv.close(); return 0;
}

export async function main(argv) {
  let dir = null; const tidy = () => { if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* removed with the temporary files of the system */ } dir = null; } }; process.on('exit', tidy);
  try {
    const a = parseArgs(argv); if (a.cmd === 'help') { console.log(HELP); return argv.length ? 0 : 2; } if (a.cmd === 'version') { console.log(VERSION); return 0; }
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postern-cli-')); process.env.DEVHUB_DATA = dir; return await (a.cmd === 'run' ? run(a.file, a.o) : mock(a.file, a.o));
  } catch (e) { console.error(paint(91, clean(e instanceof Usage || e.status ? e.message : e.stack || e.message))); if (e instanceof Usage) console.error('postern --help shows how it is used'); return 2; }
}
