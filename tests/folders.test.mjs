// Folders of sites and mocks: everything is in one, and what has none of its own is shown in General without changing what is saved.
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { GENERAL, folderOf, stored, folderList } from '../web/src/folders.js';
import { start, client, tmpDir } from './lib/server.mjs';
test('General: shown for what has no folder, last in the list, never stored', () => {
  assert.equal(folderOf({}), GENERAL); assert.equal(folderOf({ folder: '' }), GENERAL); assert.equal(folderOf({ folder: 'Dev' }), 'Dev'); assert.equal(stored(GENERAL), ''); assert.equal(stored('Dev'), 'Dev'); assert.equal(stored(undefined), '');
  const l = folderList([{ folder: 'Zoo', folderIcon: 'db' }, { folder: '' }, { folder: 'Zoo' }], ['Dev', { name: 'alpha', icon: 'box' }]); assert.deepEqual(l, [{ name: 'alpha', icon: 'box' }, { name: 'Dev', icon: 'folder' }, { name: 'Zoo', icon: 'db' }, { name: 'General', icon: 'folder' }]);
  assert.deepEqual(folderList([], []), []); assert.deepEqual(folderList([], ['Dev']).map((f) => f.name), ['Dev'], 'an empty General is not shown'); assert.deepEqual(folderList([{ folder: '' }, { folder: 'General' }], []).length, 1);
});
test('a site keeps its folder and icon, and moving it keeps the password', async () => {
  const S = await start(tmpDir('fold')); const A = client(S.base);
  try {
    await A.register('ann'); await A('PUT', '/api/sites/s1', { name: 'One', host: 'h.example', username: 'u', password: 'pw' }); await A('PUT', '/api/sites/s1', { name: 'One', host: 'h.example', username: 'u', folder: ' Dev ', folderIcon: 'db' });
    let s = (await A('GET', '/api/sites')).json[0]; assert.equal(s.folder, 'Dev'); assert.equal(s.folderIcon, 'db'); assert.equal(s.hasPassword, true);
    await A('PUT', '/api/sites/s1', { name: 'One', host: 'h.example', username: 'u', folderIcon: '<b>' }); s = (await A('GET', '/api/sites')).json[0]; assert.equal(s.folder, ''); assert.equal(s.folderIcon, '');
  } finally { await S.stop(); }
});
