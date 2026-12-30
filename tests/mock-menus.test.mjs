import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tree = readFileSync(new URL('../web/src/modules/mock/Tree.jsx', import.meta.url), 'utf8');
const idx = readFileSync(new URL('../web/src/modules/mock/index.jsx', import.meta.url), 'utf8');

test('folder icons never reuse the icons of the main screens', () => {
  const list = /FOLDER_ICONS = \[([^\]]*)\]/.exec(tree)[1];
  for (const main of ['api', 'transfer', 'mock', 'gear', 'home']) assert.doesNotMatch(list, new RegExp(`'${main}'`));
});

test('the + menu is grouped, and a folder can create mocks', () => {
  assert.match(tree, /heading: 'Create'/); assert.match(tree, /heading: 'New mock from…'/);
  assert.match(tree, /data-testid="folder-new-mock"/); assert.match(tree, /data-testid="folder-sample-mock"/);
  assert.match(tree, /data-testid="mock-add-route"/); assert.match(tree, /Add route from a sample…/);
  assert.doesNotMatch(tree, /label: 'A (sample|collection|WSDL)/);
});

test('deleting a folder asks what happens to its mocks', () => {
  assert.match(tree, /Delete folder, keep the mock/); assert.match(tree, /Delete folder and /);
  assert.match(tree, /Delete the mocks too\?/);
});

test('a sample can be started as a new mock or as a route of a mock', () => {
  assert.match(idx, /addSample: \(id\)/); assert.match(idx, /smpMode !== 'new'/);
  assert.match(idx, /create\(n, \[\], folder\)/);
});
