// Request filters through a real mock: allowed values, echo, date ranges, with the long parameter names a real service uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3345; const B = `http://127.0.0.1:${PORT}`;
let proc, dir, cookie = '';
const api = async (m, u, b) => { const r = await fetch(B + '/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'devhub', cookie }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ } const c = r.headers.getSetCookie?.().map((x) => x.split(';')[0]).join('; '); if (c) cookie = c; return [r.status, j]; };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-filt-'));
  proc = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DEVHUB_DATA: dir, PORT: String(PORT), HOST: '127.0.0.1', POSTERN_MOCK_PORT: '18345', NODE_ENV: 'production', DEVHUB_ALLOW_REGISTER: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const [s] = await api('POST', '/auth/register', { username: 'filtuser1', password: 'S3cure-passw0rd!' }); assert.equal(s, 200, 'register');
});
test.after(() => { proc?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const id = 'd'.repeat(32);
const XML = '<wd:Report_Data>\n{{#each records}}\n  <wd:Report_Entry>\n    <wd:companycode>XX</wd:companycode>\n    <wd:updatedmoment>2020-01-01T00:00:00.000-08:00</wd:updatedmoment>\n  </wd:Report_Entry>\n{{/each}}\n</wd:Report_Data>';
const route = (extra = {}) => ({ id: 'a', enabled: true, method: 'GET', path: '/ccx/service/customreport2/acme/ISU/Journal_Extract', status: 200, headers: [{ key: 'Content-Type', value: 'application/xml' }], body: XML, delay: 0, paging: { enabled: true, style: 'offset', total: 5, size: 5 },
  scenarios: [{ id: 's1', name: 'No data', status: 200, headers: [{ key: 'Content-Type', value: 'application/xml' }], body: '<wd:Report_Data/>', delay: 0, empty: false, when: [] }],
  filters: [{ kind: 'param', param: 'Company!Organization_Reference_ID', only: ['RB', 'FQ'], otherwise: 'No data', echo: ['wd:companycode'] },
            { kind: 'range', start: 'Last_Updated_Moment_Start', end: 'Last_Updated_Moment_End', fields: ['wd:updatedmoment'] }], ...extra });
const put = (r) => api('PUT', '/docs/mock/' + id, { name: 'Filt', enabled: true, cors: true, requireKey: false, key: '', routes: [r] });
const P = '/ccx/service/customreport2/acme/ISU/Journal_Extract';
const call = async (qs) => { const r = await fetch(`${B}/mock/${id}${P}${qs}`); return [r.status, await r.text()]; };

test('the filters are stored with the route, cleaned', async () => {
  const [s] = await put(route({ filters: [{ kind: 'param', param: 'Company!Organization_Reference_ID', only: ['RB', 'FQ'], otherwise: 'No data', echo: ['wd:companycode'], junk: 1 }, { kind: 'x' }] })); assert.equal(s, 200);
  const m = (await api('GET', '/docs/mock'))[1].find((x) => x.id === id); assert.equal(m.routes[0].filters.length, 1); assert.equal(m.routes[0].filters[0].junk, undefined);
  await put(route());
});
test('an allowed value is echoed into the answer; the long parameter names with ! in them work', async () => {
  const [s, t] = await call('?Period!WID=a!b!c&Company!Organization_Reference_ID=FQ&Include_Beginning_Balance=0');
  assert.equal(s, 200); assert.equal((t.match(/<wd:companycode>FQ<\/wd:companycode>/g) || []).length, 5, t); assert.ok(!/\n\s*\n/.test(t));
});
test('a value that is not allowed answers with the example chosen for it, or with a 400', async () => {
  const [s, t] = await call('?Company!Organization_Reference_ID=ZZ'); assert.equal(s, 200); assert.equal(t, '<wd:Report_Data/>');
  await put(route({ filters: [{ kind: 'param', param: 'Company!Organization_Reference_ID', only: ['RB'], otherwise: '', required: true }] }));
  const [s2, t2] = await call('?Company!Organization_Reference_ID=ZZ'); assert.equal(s2, 400); assert.match(JSON.parse(t2).error, /"ZZ" is not an allowed value for Company!Organization_Reference_ID\. Allowed: RB/);
  const [s3, t3] = await call(''); assert.equal(s3, 400); assert.match(JSON.parse(t3).error, /is required/);
  await put(route());
});
test('dates in the answer fall inside the requested range (a + in the URL and a date alone as the end work)', async () => {
  const a = `Last_Updated_Moment_Start=${encodeURIComponent('2026-12-15T00:00:00.000-06:00')}&Last_Updated_Moment_End=${encodeURIComponent('2026-12-15T23:59:59.999-06:00')}`;
  let [s, t] = await call('?' + a); assert.equal(s, 200);
  const ts = [...t.matchAll(/<wd:updatedmoment>([^<]+)</g)].map((m) => m[1]); assert.equal(ts.length, 5);
  for (const x of ts) assert.match(x, /^2026-12-15T\d\d:\d\d:\d\d\.\d{3}-06:00$/, x);
  [s, t] = await call('?Last_Updated_Moment_Start=2026-12-15T10:00:00.000+05:30&Last_Updated_Moment_End=2026-12-15'); assert.equal(s, 200, 'a raw + arrives as a space and is read as +');
  for (const x of [...t.matchAll(/<wd:updatedmoment>([^<]+)</g)].map((m) => m[1])) assert.match(x, /^2026-12-15T\d\d:\d\d:\d\d\.\d{3}\+05:30$/, x);
  [s, t] = await call('?Last_Updated_Moment_Start=yesterday'); assert.equal(s, 400); assert.match(JSON.parse(t).error, /Last_Updated_Moment_Start must be a date or a timestamp/);
  [s, t] = await call(''); assert.equal(s, 200); assert.match(t, /2020-01-01T00:00:00\.000-08:00/, 'without range parameters the sample dates are left alone');
});
