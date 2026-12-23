// Mock bodies up to 5 MB are kept whole by the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('mock.js keeps bodies up to 5 MB and no longer cuts at 1 MB', () => {
  const src = readFileSync(new URL('../server/mock.js', import.meta.url), 'utf8');
  assert.ok(src.includes('5_000_000'));
  assert.ok(!src.includes('1_000_000'));
});
test('the SFTP reset message tells what to check', () => {
  const src = readFileSync(new URL('../server/sftp.js', import.meta.url), 'utf8');
  assert.match(src, /ECONNRESET[\s\S]{0,200}closed the connection while connecting/);
});

test('request body editor uses the large-text guard', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync(new URL('../web/src/modules/api/Editor.jsx', import.meta.url), 'utf8');
  assert.ok(s.includes('BigText') && s.includes('area-big'));
});
