// The template preview in the sample screen shows records without the empty lines the loop boundaries would add.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fillTemplate } from '../web/src/modules/mock/samplegen.js';

test('fillTemplate: a loop on its own lines leaves no empty line', () => {
  const t = fillTemplate('<r>\n{{#each records}}\n  <i>{{$int 1 1}}</i>\n{{/each}}\n</r>');
  assert.equal(t, '<r>\n  <i>1</i>\n</r>');
});
test('fillTemplate: a loop inside a line is untouched', () => {
  assert.equal(fillTemplate('<r>{{#each records}}<i>{{$int 1 1}}</i>{{/each}}</r>'), '<r><i>1</i></r>');
});
