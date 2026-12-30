import { test } from 'node:test'; import assert from 'node:assert/strict';
import { openTab, closeTab, pruneTabs, dropTab } from '../web/src/modules/mock/tabs.js'; import { countRecords } from '../web/src/modules/api/filterlib.js';
const a = { m: '1', r: 'a' }, b = { m: '1', r: 'b' }, c = { m: '2', r: 'a' };
test('open tabs: no duplicates, close goes right then left, deleted routes go, order can change', () => {
  assert.equal(openTab([a], { ...a }).length, 1); assert.deepEqual(openTab([a], b), [a, b]);
  assert.deepEqual(closeTab([a, b, c], b, b), { tabs: [a, c], next: c }); assert.deepEqual(closeTab([a, b], b, b), { tabs: [a], next: a }); assert.deepEqual(closeTab([a], a, a), { tabs: [], next: null }); assert.deepEqual(closeTab([a, b], a, b).next, b);
  const mocks = [{ id: '1', routes: [{ id: 'a' }] }]; assert.deepEqual(pruneTabs([a, b, c], mocks), [a]); const same = [a]; assert.equal(pruneTabs(same, mocks), same);
  assert.deepEqual(dropTab([a, b, c], a, c, true), [b, c, a]); assert.deepEqual(dropTab([a, b, c], c, a, false), [c, a, b]);
});
test('"n of m records shown" is right for JSON and XML, and silent when it cannot be sure', () => {
  const j = JSON.stringify({ items: Array.from({ length: 50 }, (_, i) => ({ id: i, name: 'n' })) }, null, 2); const cut = Math.floor(j.length / 2); const r = countRecords(j, cut, 'json'); assert.equal(r.total, 50); assert.ok(r.shown > 20 && r.shown <= 25, String(r.shown));
  const x = '<?xml version="1.0"?><w:Data xmlns:w="u"><w:Entry a="1"><w:Entry_ID>1</w:Entry_ID></w:Entry>' + '<w:Entry><w:Entry_ID>2</w:Entry_ID></w:Entry>'.repeat(29) + '</w:Data>'; assert.deepEqual(countRecords(x, x.length, 'xml'), { shown: 30, total: 30 });
  assert.equal(countRecords(JSON.stringify([{ id: 1, sub: { id: 2 } }, { id: 3 }]), 10, 'json'), null); assert.equal(countRecords('plain', 3, ''), null);
});
