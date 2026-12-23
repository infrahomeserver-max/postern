// The response viewer's pure parts: colouring, match marks, foldable blocks, find.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colour, withMarks, findBlocks, findAll, indentOf } from '../web/src/modules/api/codelib.js';

const prep = (text, fold = true) => { const lines = text.split('\n'); const ind = lines.map((l) => (fold ? indentOf(l) : 0)); const rest = lines.map((l, i) => l.slice(ind[i])); return { lines, ind, rest }; };

test('JSON colouring splits keys, strings, numbers and literals without losing text', () => {
  const line = '  "a": "x y", "n": -1.5e3, "t": true, "z": null';
  const segs = colour(line, 'json'); assert.equal(segs.map((s) => s.t).join(''), line);
  assert.deepEqual(segs.filter((s) => s.c).map((s) => [s.c, s.t]), [['tok-k', '"a"'], ['tok-s', '"x y"'], ['tok-k', '"n"'], ['tok-n', '-1.5e3'], ['tok-k', '"t"'], ['tok-b', 'true'], ['tok-k', '"z"'], ['tok-b', 'null']]);
});
test('XML colouring marks tag names and attribute values', () => {
  const line = '<wd:ID wd:type="WID">abc</wd:ID>'; const segs = colour(line, 'xml'); assert.equal(segs.map((s) => s.t).join(''), line);
  assert.deepEqual(segs.filter((s) => s.c).map((s) => [s.c, s.t]), [['tok-k', 'wd:ID'], ['tok-s', '"WID"'], ['tok-k', 'wd:ID']]);
});
test('plain text and unknown kinds stay one piece', () => assert.deepEqual(colour('hello <b>', 'text'), [{ t: 'hello <b>', c: '' }]));
test('withMarks cuts coloured pieces at match edges and flags the current one', () => {
  const segs = colour('"name": "Anna"', 'json'); const out = withMarks(segs, [[1, 3, false], [9, 13, true]]);
  assert.equal(out.map((s) => s.t).join(''), '"name": "Anna"');
  assert.deepEqual(out.filter((s) => s.m).map((s) => [s.t, s.m]), [['na', 1], ['Anna', 2]]);
  assert.deepEqual(withMarks([{ t: 'abc', c: 'x' }], []), [{ t: 'abc', c: 'x', m: 0 }]);
});
test('findBlocks: JSON objects and arrays fold, the closing line goes with the block', () => {
  const { lines, ind, rest } = prep('{\n  "a": [\n    1,\n    2\n  ],\n  "b": 1\n}');
  const b = findBlocks(lines, rest, ind);
  assert.deepEqual([...b.keys()], [0, 1]);
  assert.deepEqual({ ...b.get(1), indent: 2 }, { start: 1, indent: 2, hiddenTo: 4, guideTo: 3, closer: '],' });
  assert.deepEqual([b.get(0).hiddenTo, b.get(0).guideTo, b.get(0).closer], [6, 5, '}']);
});
test('findBlocks: XML elements fold, leaf lines do not, blank lines do not end a block', () => {
  const { lines, ind, rest } = prep('<a>\n  <b>x</b>\n\n  <c>\n    <d>1</d>\n  </c>\n</a>');
  const b = findBlocks(lines, rest, ind); assert.deepEqual([...b.keys()], [0, 3]);
  assert.equal(b.get(0).hiddenTo, 6); assert.equal(b.get(3).closer, '</c>');
});
test('findBlocks: nothing folds in raw text', () => assert.equal(findBlocks(...(() => { const p = prep('{\n  "a": 1\n}', false); return [p.lines, p.rest, p.ind]; })()).size, 0));
test('findAll: case, several hits per line, and a cap', () => {
  const { rest } = prep('Ab ab AB\nxx\nab', false);
  assert.deepEqual(findAll(rest, 'ab', false), [[0, 0], [0, 3], [0, 6], [2, 0]]);
  assert.deepEqual(findAll(rest, 'ab', true), [[0, 3], [2, 0]]);
  assert.deepEqual(findAll(rest, '', false), []);
  assert.equal(findAll(['aaaa'], 'a', false, 2).length, 2);
});
