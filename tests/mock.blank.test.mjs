// A repeated block ({{#each records}}) must not leave empty lines between records, in XML or JSON, in new and old mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3344; const B = `http://127.0.0.1:${PORT}`;
let proc, dir, cookie = '';
const api = async (m, u, b) => { const r = await fetch(B + '/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'devhub', cookie }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ } const c = r.headers.getSetCookie?.().map((x) => x.split(';')[0]).join('; '); if (c) cookie = c; return [r.status, j]; };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-blank-'));
  proc = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DEVHUB_DATA: dir, PORT: String(PORT), HOST: '127.0.0.1', POSTERN_MOCK_PORT: '18344', NODE_ENV: 'production', DEVHUB_ALLOW_REGISTER: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const [s] = await api('POST', '/auth/register', { username: 'blankuser1', password: 'S3cure-passw0rd!' }); assert.equal(s, 200, 'register');
});
test.after(() => { proc?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const id = 'e'.repeat(32);
const route = (extra = {}) => ({ id: 'a', enabled: true, method: 'GET', path: '/p', status: 200, headers: [{ key: 'Content-Type', value: 'application/xml' }], body: '{}', delay: 0, paging: { enabled: true, style: 'offset', total: 3, size: 3 }, ...extra });
const put = (routes) => api('PUT', '/docs/mock/' + id, { name: 'Blank', enabled: true, cors: true, requireKey: false, key: '', routes });
const call = async (p) => { const r = await fetch(`${B}/mock/${id}${p}`); return [r.status, await r.text()]; };

test('XML: no empty line between records, before the first or after the last', async () => {
  const body = '<wd:Report_Data>\n{{#each records}}\n  <wd:Report_Entry>\n    <wd:ID>{{@n}}</wd:ID>\n  </wd:Report_Entry>\n{{/each}}\n</wd:Report_Data>';
  await put([route({ body })]); const [s, t] = await call('/p');
  assert.equal(s, 200); assert.equal(t, '<wd:Report_Data>\n  <wd:Report_Entry>\n    <wd:ID>1</wd:ID>\n  </wd:Report_Entry>\n  <wd:Report_Entry>\n    <wd:ID>2</wd:ID>\n  </wd:Report_Entry>\n  <wd:Report_Entry>\n    <wd:ID>3</wd:ID>\n  </wd:Report_Entry>\n</wd:Report_Data>');
  assert.ok(!/\n\s*\n/.test(t), 'no empty line anywhere');
});
test('a block written on one line (no line breaks around it) is left alone', async () => {
  const body = '<r>{{#each records}}<i>{{@n}}</i>{{/each}}</r>';
  await put([route({ body })]); assert.equal((await call('/p'))[1], '<r><i>1</i><i>2</i><i>3</i></r>');
});
test('JSON lists keep their commas and line breaks', async () => {
  const body = '{"a":[\n{{#each records}}  {"n":{{@n}}}{{@comma}}\n{{/each}}]}';
  await put([route({ body, headers: [{ key: 'Content-Type', value: 'application/json' }] })]); const [, t] = await call('/p');
  assert.deepEqual(JSON.parse(t), { a: [{ n: 1 }, { n: 2 }, { n: 3 }] });
});
