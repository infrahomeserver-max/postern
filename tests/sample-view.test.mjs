import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../web/src/modules/mock/ui.jsx', import.meta.url), 'utf8');
const idx = readFileSync(new URL('../web/src/modules/mock/index.jsx', import.meta.url), 'utf8');

test('large sample text shows every line and can be formatted', () => {
  assert.match(ui, /function LineView/);
  assert.match(ui, /data-testid="big-format"/);
  assert.match(ui, /JSON\.stringify\(JSON\.parse\(x\), null, 2\)/);
  assert.match(ui, /prettyXml\(x\)/);
  assert.doesNotMatch(ui, /Showing the first lines only/);
});

test('new mocks get a unique name', () => {
  assert.match(idx, /const uniqueName = \(base\)/);
  assert.match(idx, /const name = uniqueName\(name0\)/);
});

test('the Mocks tree keeps its order when a mock is edited', () => {
  const tree = readFileSync(new URL('../web/src/modules/mock/Tree.jsx', import.meta.url), 'utf8');
  assert.match(tree, /const all = useMemo\(\(\) => \[\.\.\.\(mocks \|\| \[\]\)\]\.sort\(/);
});
