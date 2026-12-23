import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkMockDoc } from '../server/mock.js';

test('mock folder and icon survive cleaning and are bounded', () => {
  const a = checkMockDoc({ name: 'x', routes: [], folder: '  Workday  ', folderIcon: 'db' }, 'u1', 'a'.repeat(32), {});
  assert.equal(a.folder, 'Workday'); assert.equal(a.folderIcon, 'db');
  const b = checkMockDoc({ name: 'x', routes: [], folder: 'f'.repeat(200), folderIcon: '<script>' }, 'u1', 'a'.repeat(32), {});
  assert.equal(b.folder.length, 60); assert.equal(b.folderIcon, '');
});
test('mock panel exposes folders and drag and drop', () => {
  const s = readFileSync(new URL('../web/src/modules/mock/Tree.jsx', import.meta.url), 'utf8');
  for (const w of ['tree-folder', 'tree-mock', 'tree-route', 'application/x-postern-mock', 'application/x-postern-route', 'Move to folder']) assert.ok(s.includes(w), w);
});
