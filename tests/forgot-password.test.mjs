// Forgot password without e-mail: recovery code, one-time code from the first account, and the command on the computer.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { spawnSync } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite'; import path from 'node:path'; import fs from 'node:fs';
import { start, client, tmpDir } from './lib/server.mjs';
const ROOT = path.join(import.meta.dirname, '..'); const PW = 'passw0rd123', NEW = 'another-pass-1';
const sign = (c, username, password) => c('POST', '/api/auth/login', { username, password });

test('recovery code: works once, ends open sessions, keeps the data, gives a new code', async () => {
  const dir = tmpDir('rec'); const s = await start(dir);
  try {
    const a = client(s.base); const reg = await a.register('ann'); const code = reg.json.recovery; assert.match(code, /^([2-9A-HJKMNP-TV-Z]{4}-){4}[2-9A-HJKMNP-TV-Z]{4}$/); await a('PUT', '/api/docs/environment/e1', { name: 'Kept' });
    const b = client(s.base); assert.equal((await b('POST', '/api/auth/recover', { username: 'ann', code, password: 'short' })).status, 400); assert.equal((await b('POST', '/api/auth/recover', { username: 'ann', code: 'AAAA-AAAA', password: NEW })).status, 401);
    const wrongName = await b('POST', '/api/auth/recover', { username: 'nobody', code, password: NEW }); const wrongCode = await b('POST', '/api/auth/recover', { username: 'ann', code: 'x', password: NEW }); assert.equal(wrongName.text, wrongCode.text, 'does not tell whether the account exists');
    const r = await b('POST', '/api/auth/recover', { username: 'ann', code: code.toLowerCase().replaceAll('-', ' '), password: NEW }); assert.equal(r.status, 200, r.text); assert.ok(r.json.recovery && r.json.recovery !== code);
    assert.equal((await a('GET', '/api/docs/environment')).status, 401, 'the old session ended'); assert.equal((await b('GET', '/api/docs/environment')).json[0].name, 'Kept');
    assert.equal((await b('POST', '/api/auth/recover', { username: 'ann', code, password: NEW })).status, 401, 'used up'); assert.equal((await sign(client(s.base), 'ann', PW)).status, 401); assert.equal((await sign(client(s.base), 'ann', NEW)).status, 200);
    assert.equal((await b('POST', '/api/auth/recovery', { password: 'nope' })).status, 403); const n = await b('POST', '/api/auth/recovery', { password: NEW }); assert.ok(n.json.recovery); assert.equal((await b('POST', '/api/auth/recover', { username: 'ann', code: r.json.recovery, password: NEW })).status, 401, 'a new code replaces the old one');
    for (const f of ['devhub.db', 'devhub.db-wal']) if (fs.existsSync(path.join(dir, f))) assert.ok(!fs.readFileSync(path.join(dir, f)).includes(n.json.recovery), 'only a hash is stored');
  } finally { await s.stop(); }
});
test('guessing codes is limited, also when sent together; the same code used twice at once works once', async () => {
  const s = await start(tmpDir('rec2')); try { const a = client(s.base); const code = (await a.register('ann')).json.recovery;
    const both = await Promise.all([1, 2].map(() => client(s.base)('POST', '/api/auth/recover', { username: 'ann', code, password: NEW }))); assert.deepEqual(both.map((x) => x.status).sort(), [200, 401]);
    const many = await Promise.all(Array.from({ length: 20 }, () => client(s.base)('POST', '/api/auth/recover', { username: 'bob', code: 'X', password: NEW }))); assert.equal(many.filter((x) => x.status === 401).length, 5); assert.equal(many.filter((x) => x.status === 429).length, 15); } finally { await s.stop(); }
});
test('one-time code: only the first account, only with its password, only for someone else, 15 minutes', async () => {
  const dir = tmpDir('rec3'); const s = await start(dir);
  try {
    const a = client(s.base), b = client(s.base); await a.register('ann'); await b.register('bob');
    assert.equal((await b('GET', '/api/auth/recovery')).json.isAdmin, false); assert.deepEqual((await b('GET', '/api/auth/recovery')).json.accounts, []); assert.deepEqual((await a('GET', '/api/auth/recovery')).json.accounts, ['bob']); assert.equal((await client(s.base)('GET', '/api/auth/recovery')).status, 401);
    assert.equal((await b('POST', '/api/auth/reset-code', { username: 'ann', password: PW })).status, 403); assert.equal((await a('POST', '/api/auth/reset-code', { username: 'bob', password: 'x' })).status, 403); assert.equal((await a('POST', '/api/auth/reset-code', { username: 'ann', password: PW })).status, 404);
    const r = (await a('POST', '/api/auth/reset-code', { username: 'bob', password: PW })).json; assert.equal(r.minutes, 15); assert.equal((await client(s.base)('POST', '/api/auth/recover', { username: 'ann', code: r.code, password: NEW })).status, 401, 'for bob only');
    const db = new DatabaseSync(path.join(dir, 'devhub.db')); db.prepare("UPDATE codes SET expires=? WHERE kind='reset'").run(Date.now() - 1); assert.equal((await client(s.base)('POST', '/api/auth/recover', { username: 'bob', code: r.code, password: NEW })).status, 401, 'expired'); db.close();
    const r2 = (await a('POST', '/api/auth/reset-code', { username: 'bob', password: PW })).json; assert.equal((await client(s.base)('POST', '/api/auth/recover', { username: 'bob', code: r2.code, password: NEW })).status, 200); assert.equal((await sign(client(s.base), 'bob', NEW)).status, 200);
  } finally { await s.stop(); }
});
test('the command on the computer makes a code while Postern runs, and also for data of an older version', async () => {
  const dir = tmpDir('rec4'); const s = await start(dir); const cmd = (file, ...a) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, file), ...a], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, DEVHUB_DATA: dir, POSTERN_DATA: dir } });
  try {
    const a = client(s.base); await a.register('ann'); let r = cmd('server/reset-password.js'); assert.equal(r.status, 0, r.stderr); let code = /ann:\s+(\S+)/.exec(r.stdout)[1]; assert.equal((await client(s.base)('POST', '/api/auth/recover', { username: 'ann', code, password: NEW })).status, 200);
    await a.register('bob'); r = cmd('server/reset-password.js'); assert.equal(r.status, 1); assert.match(r.stderr, /Say which account\. Accounts: ann, bob/); r = cmd('server/reset-password.js', 'zoe'); assert.match(r.stderr, /No account is called “zoe”/);
    r = cmd('desktop/launch.mjs', '--reset-password', 'bob'); assert.equal(r.status, 0, r.stderr); code = /bob:\s+(\S+)/.exec(r.stdout)[1]; await s.stop();
    const db = new DatabaseSync(path.join(dir, 'devhub.db')); db.exec('DROP TABLE codes'); db.close(); assert.equal(cmd('server/reset-password.js', 'ann').status, 0);
  } finally { await s.stop(); }
  assert.match(spawnSync(process.execPath, [path.join(ROOT, 'server/reset-password.js')], { encoding: 'utf8', env: { PATH: process.env.PATH, DEVHUB_DATA: tmpDir('none') } }).stderr, /No Postern data/);
});
