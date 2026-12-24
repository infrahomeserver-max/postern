import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = (p) => readFileSync(new URL('../web/src/' + p, import.meta.url), 'utf8');

test('Requests, Mocks and Transfer share one panel bar', () => {
  for (const f of ['modules/api/Sidebar.jsx', 'modules/mock/Tree.jsx', 'modules/sftp/index.jsx']) assert.ok(src(f).includes("panelbar.jsx"), f);
  const bar = src('panelbar.jsx');
  for (const w of ['Collapse all', 'Import / Export', 'Hide side panel', 'panel-new', 'panel-more']) assert.ok(bar.includes(w), w);
});
test('Sample ERP refreshes instead of duplicating', () => {
  const s = src('modules/mock/Samples.jsx');
  assert.ok(s.includes('oldS') && s.includes('Reset my copy') && s.includes('Use outside Postern'));
});
test('response viewer has wrap, filter, table and earlier responses', () => {
  const s = src('modules/api/Response.jsx');
  for (const w of ['wrap-toggle', 'filter-open', 'table-view', 'past-responses']) assert.ok(s.includes(w), w);
});
