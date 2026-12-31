import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ftpFriendly, FtpAdapter } from '../server/ftp.js';

test('FTP errors are explained in plain words', () => {
  assert.match(ftpFriendly(Object.assign(new Error('530 Login incorrect'), { code: 530 })), /Login failed/);
  assert.match(ftpFriendly(new Error('self-signed certificate')), /untrusted certificate/);
  assert.equal(ftpFriendly(new Error('something else')), null);
});
test('FTP adapter offers the calls the Transfer routes use', () => {
  const a = new FtpAdapter();
  for (const m of ['connect', 'list', 'stat', 'exists', 'mkdir', 'rename', 'delete', 'rmdir', 'chmod', 'get', 'put', 'fastGet', 'fastPut', 'download', 'upload', 'end', 'cwd', 'realPath', 'on']) assert.equal(typeof a[m], 'function', m);
  assert.equal(a.isFtp, true);
});
test('site form offers all four protocols and the advanced section', () => {
  const s = readFileSync(new URL('../web/src/modules/sftp/SiteDialog.jsx', import.meta.url), 'utf8');
  for (const w of ["id: 'sftp'", "id: 'ftp'", "id: 'ftps'", "id: 'ftps-implicit'", 'tx-advanced', 'Jump host', 'Accept an untrusted certificate']) assert.ok(s.includes(w), w);
});
test('jump host password is a stored secret and the keys are pinned', () => {
  const s = readFileSync(new URL('../server/sftp.js', import.meta.url), 'utf8');
  assert.ok(s.includes("'jumpPassword'") && s.includes('jumpHostKey'));
});
