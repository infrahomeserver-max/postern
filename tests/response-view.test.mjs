import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8');
const code = readFileSync(new URL('../web/src/modules/api/CodeView.jsx', import.meta.url), 'utf8');
const resp = readFileSync(new URL('../web/src/modules/api/Response.jsx', import.meta.url), 'utf8');
const prefs = readFileSync(new URL('../web/src/prefs.js', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../web/src/modules/Settings.jsx', import.meta.url), 'utf8');

test('a find match is always dark text on a bright background', () => {
  assert.match(css, /\.cv-mark span, \.cv-mark \* \{ color: #111 !important/);
  assert.match(css, /\.cv-mark\.cv-cur \{ background: #ff8a1f/);
});

test('response text can be selected, and Ctrl+F picks up the selection', () => {
  assert.match(css, /\.cv-txt, \.cv-txt \* \{ user-select: text/);
  assert.match(code, /window\.getSelection/); assert.match(code, /setQ\(sel\)/);
  assert.match(code, /k === 'a'/);   // Ctrl+A selects the response, not the page
});

test('the viewer limit is a setting, with No limit', () => {
  assert.match(prefs, /viewerKB: 512/); assert.match(settings, /data-testid="viewer-limit"/); assert.match(settings, /<option value=\{0\}>No limit/);
  assert.match(resp, /ui\.viewerKB > 0 \? ui\.viewerKB \* 1024 : Infinity/);
  assert.doesNotMatch(resp, /Showing first 512 KB/);
});
test('what is open in a request tab belongs to that tab, not to the window', () => {
  const at = resp.indexOf('export default function Response('); assert.ok(at > 0); assert.doesNotMatch(resp.slice(at), /useState\(/, 'the response pane is shared by all tabs, so state in it leaks from one request to the next');
  assert.match(resp, /const sub = view\.res/); assert.match(resp, /<BodyView key=\{tab\.tid/);
});
test('the left panel of Requests switches its own list, not something in the open tab', () => {
  const app = readFileSync(new URL('../web/src/modules/api/index.jsx', import.meta.url), 'utf8'); const side = /<Sidebar [^]*?\/>/.exec(app)[0];
  assert.match(side, /view=\{view\} setView=\{setView\}/); assert.match(app, /<Editor [^>]*setView=\{setTabView\}/); assert.match(app, /<Response [^>]*setView=\{setTabView\}/);
});
