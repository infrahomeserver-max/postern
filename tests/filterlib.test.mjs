import test from 'node:test';
import assert from 'node:assert/strict';
import { jsonPath, tableOf, parsePath } from '../web/src/modules/api/filterlib.js';

const d = { total: 2, data: [{ id: 1, name: 'a', tags: ['x', 'y'] }, { id: 2, name: 'b', tags: [] }] };
test('JSON path: keys, indexes, wildcards and recursive names', () => {
  assert.deepEqual(jsonPath(d, '$.total'), [2]);
  assert.deepEqual(jsonPath(d, 'data[0].name'), ['a']);
  assert.deepEqual(jsonPath(d, '$.data[*].id'), [1, 2]);
  assert.deepEqual(jsonPath(d, '$.data[-1].id'), [2]);
  assert.deepEqual(jsonPath(d, "$['data'][1]['name']"), ['b']);
  assert.deepEqual(jsonPath(d, '$..name'), ['a', 'b']);
  assert.deepEqual(jsonPath(d, '$.data.*.tags[0]'), ['x']);
  assert.deepEqual(jsonPath(d, '$.missing.deep'), []);
});
test('JSON path rejects unsupported syntax with a message', () => {
  assert.throws(() => parsePath('$.data[?(@.id==1)]'), /Unsupported/);
  assert.throws(() => parsePath('$.data['), /Missing/);
});
test('table rows come from an array of objects, or the first such array inside an object', () => {
  assert.equal(tableOf(d).length, 2);
  assert.equal(tableOf(d.data).length, 2);
  assert.equal(tableOf([1, 2, 3]), null);
  assert.equal(tableOf({ a: 1 }), null);
});
