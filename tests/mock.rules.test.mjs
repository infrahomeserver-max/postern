// Field rules on the server: kept with the route (cleaned and capped), and the token filters in real mock answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3343; const B = `http://127.0.0.1:${PORT}`;
let proc, dir, cookie = '';
const api = async (m, u, b) => { const r = await fetch(B + '/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'devhub', cookie }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ } const c = r.headers.getSetCookie?.().map((x) => x.split(';')[0]).join('; '); if (c) cookie = c; return [r.status, j]; };
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pst-rules-'));
  proc = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, DEVHUB_DATA: dir, PORT: String(PORT), HOST: '127.0.0.1', POSTERN_MOCK_PORT: '18343', NODE_ENV: 'production', DEVHUB_ALLOW_REGISTER: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(B + '/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const [s] = await api('POST', '/auth/register', { username: 'rulesuser1', password: 'S3cure-passw0rd!' }); assert.equal(s, 200, 'register');
});
test.after(() => { proc?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const id = 'f'.repeat(32);
const route = (extra = {}) => ({ id: 'a', enabled: true, method: 'GET', path: '/p', status: 200, headers: [{ key: 'Content-Type', value: 'application/json' }], body: '{}', delay: 0, ...extra });
const put = (routes) => api('PUT', '/docs/mock/' + id, { name: 'Rules', enabled: true, cors: true, requireKey: false, key: '', routes });
const get = async () => (await api('GET', '/docs/mock'))[1].find((x) => x.id === id);
const call = async (p) => { const r = await fetch(`${B}/mock/${id}${p}`); return [r.status, await r.text()]; };

test('a route keeps its field rules, cleaned: unknown types become Any, lengths are numbers or null, junk is dropped', async () => {
  const schema = { v: 9, kind: 'weird', list: { name: 'Entry', path: 'Entry' }, fields: [
    { id: 'row:a', path: 'Entry[].a', key: 'a', group: 'Each record', type: 'integer', quoted: 1, required: true, nullable: false, min: '2', max: 9, secret: 'x' },
    { id: 'row:b', path: 'Entry[].b', key: 'b', type: 'banana', required: 'yes', min: -4, max: '' }, { id: 'row:c', path: '', key: 'c' }] };
  const [s] = await put([route({ schema })]); assert.equal(s, 200);
  const sc = (await get()).routes[0].schema; assert.equal(sc.v, 1); assert.equal(sc.kind, 'json'); assert.equal(sc.fields.length, 2, 'a field without a path is dropped');
  assert.deepEqual(sc.fields[0], { id: 'row:a', path: 'Entry[].a', key: 'a', group: 'Each record', type: 'integer', quoted: false, required: true, nullable: false, min: 2, max: 9 });
  assert.equal(sc.fields[1].type, ''); assert.equal(sc.fields[1].required, false); assert.equal(sc.fields[1].min, 0, 'a negative length is clamped'); assert.equal(sc.fields[1].max, null);
  assert.ok(!('secret' in sc.fields[0]));
});

test('too many field rules are refused; setting the schema to null removes it', async () => {
  const many = Array.from({ length: 501 }, (_, i) => ({ id: 'row:' + i, path: 'a' + i, key: 'a' + i, type: '' }));
  const [s, j] = await put([route({ schema: { fields: many } })]); assert.equal(s, 400); assert.match(JSON.stringify(j), /500 field rules/);
  assert.equal((await put([route({ schema: { fields: [{ id: 'x', path: 'x', key: 'x' }] } })]))[0], 200); assert.ok((await get()).routes[0].schema);
  assert.equal((await put([route({ schema: null })]))[0], 200); assert.equal((await get()).routes[0].schema, undefined);
});

test('token filters in a real answer: JSON stays valid, ~null gives null, ~max and ~min set the length', async () => {
  const body = '{"a": "{{$name ~null=100}}", "n": {{$int 5 9 ~null=100}}, "s": "{{$pick abcdefghijkl|mnopqrstuvwx ~max=4}}", "t": "{{$pick ab ~min=7}}", "k": "{{$pick fixed ~null=0}}"}';
  assert.equal((await put([route({ body })]))[0], 200);
  const [st, t] = await call('/p'); assert.equal(st, 200); const j = JSON.parse(t);
  assert.equal(j.a, null); assert.equal(j.n, null); assert.equal(j.s.length, 4); assert.ok(j.t.length >= 7 && j.t.startsWith('ab')); assert.equal(j.k, 'fixed');
  const xml = '<R><A>{{$name ~null=100}}</A><B>{{$pick abcdef ~max=3}}</B></R>';
  assert.equal((await put([route({ body: xml, headers: [{ key: 'Content-Type', value: 'text/xml' }] })]))[0], 200);
  const [, x] = await call('/p'); assert.match(x, /<A><\/A>/); assert.match(x, /<B>abc<\/B>/);
});

test('a list answer with a sometimes-empty field: every record is valid JSON, some are null', async () => {
  const body = '{"Items": [\n{{#each records}}{"id": {{$int 1 9}}, "memo": "{{$pick note ~null=50}}"}{{@comma}}\n{{/each}}]}';
  assert.equal((await put([route({ body, paging: { enabled: true, style: 'offset', total: 200, size: 100 }, repeatable: true })]))[0], 200);
  const [, t] = await call('/p?limit=100'); const rows = JSON.parse(t).Items; assert.equal(rows.length, 100);
  const nulls = rows.filter((r) => r.memo === null).length; assert.ok(nulls > 15 && nulls < 85, 'about half are null: ' + nulls); assert.ok(rows.every((r) => r.memo === null || r.memo === 'note'));
  const [, again] = await call('/p?limit=100'); assert.equal(again, t, 'repeatable: the same records every call');
});
