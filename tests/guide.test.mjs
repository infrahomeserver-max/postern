import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { TOPICS, WALKTHROUGHS, TOUR, searchGuide } from '../web/src/guide/content.js';

test('guide: every item is complete and unique', () => {
  const ids = [...TOPICS.map((t) => t.id), ...WALKTHROUGHS.map((w) => w.id)];
  assert.equal(new Set(ids).size, ids.length);
  for (const t of TOPICS) { assert.ok(t.title && t.group && t.body.length, t.id); for (const p of t.body) assert.ok(p.length > 20, t.id); }
  for (const w of WALKTHROUGHS) { assert.ok(w.title && w.time && w.steps.length >= 2, w.id); for (const s of w.steps) { assert.ok(s.text.length > 15 && s.title, w.id); assert.ok(!s.go || ['home', 'api', 'sftp', 'mock', 'settings', 'sharing'].includes(s.go), w.id + ' go=' + s.go); } }
  assert.ok(TOUR.length >= 6 && TOUR.every((s) => s.title && s.text));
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
  assert.match(all, /18080/); assert.match(all, /X-Mock-Key/); assert.match(all, /My network/); assert.match(all, /Nobody/);
  assert.ok(!/Share on LAN|Share this mock|Local network/.test(all), 'old wording');
});

test('guide: every spotlight target exists in the interface (a renamed button would silently break a step)', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.jsx$/.test(e.name) ? [path.join(d, e.name)] : []));
  const src = walk(new URL('../web/src', import.meta.url).pathname).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const declared = (n) => src.includes(`tour="${n}"`) || (n.startsWith('nav-') && src.includes("data-tour={'nav-'")) || (n.startsWith('set-') && src.includes("data-tour={'set-'"));
  const steps = [...TOUR, ...WALKTHROUGHS.flatMap((w) => w.steps)];
  for (const s of steps) for (const n of String(s.target || '').split('|').filter(Boolean)) assert.ok(declared(n), 'no element is marked data-tour="' + n + '"');
  assert.ok(steps.filter((s) => s.target).length >= 20);
});
