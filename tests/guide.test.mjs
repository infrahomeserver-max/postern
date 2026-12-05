import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPICS, WALKTHROUGHS, TOUR, searchGuide } from '../web/src/guide/content.js';

test('guide: every item is complete and unique', () => {
  const ids = [...TOPICS.map((t) => t.id), ...WALKTHROUGHS.map((w) => w.id)];
  assert.equal(new Set(ids).size, ids.length);
  for (const t of TOPICS) { assert.ok(t.title && t.group && t.body.length, t.id); for (const p of t.body) assert.ok(p.length > 20, t.id); }
  for (const w of WALKTHROUGHS) { assert.ok(w.title && w.time && w.steps.length >= 2, w.id); for (const s of w.steps) { assert.ok(s.text.length > 15, w.id); assert.ok(!s.go || ['home', 'api', 'sftp', 'mock', 'settings', 'sharing'].includes(s.go), w.id + ' go=' + s.go); } }
  assert.ok(TOUR.length >= 4 && TOUR.every((s) => s.icon && s.title && s.text));
});
test('guide: search needs every word, ignores case, and empty shows everything', () => {
  assert.equal(searchGuide('').topics.length, TOPICS.length);
  assert.equal(searchGuide('   ').walks.length, WALKTHROUGHS.length);
  const r = searchGuide('INTERNET key');
  assert.ok(r.topics.some((t) => t.id === 'sharing') && r.walks.some((w) => w.id === 'share-internet'));
  assert.ok(searchGuide('wsdl').topics.some((t) => t.id === 'soap'));
  const none = searchGuide('zzzz-nothing'); assert.equal(none.topics.length + none.walks.length, 0);
  assert.ok(searchGuide('sftp host').topics.length >= 1 && searchGuide('sftp banana').topics.length === 0);
});
test('guide: statements agree with the product (ports, headers, modes)', () => {
  const all = JSON.stringify([TOPICS, WALKTHROUGHS]);
  assert.match(all, /18080/); assert.match(all, /X-Mock-Key/); assert.match(all, /Local network/); assert.match(all, /Off/);
  assert.ok(!/Share on LAN/.test(all), 'old wording');
});
