// The desktop shell's renderer bridge is an allow-list: the list in tests/electron-shell.mjs (which only runs on the built app in the Release
// workflow) must name exactly what electron/preload.cjs exposes. Checking it here means a new bridge function cannot fail a release at the very end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the bridge functions in preload.cjs are exactly the allow-list of the shell test', () => {
  const pre = readFileSync(join(ROOT, 'electron/preload.cjs'), 'utf8');
  const body = pre.slice(pre.indexOf("exposeInMainWorld('posternShell', {") + "exposeInMainWorld('posternShell', {".length);
  const exposed = [...body.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).sort();
  const t = readFileSync(join(ROOT, 'tests/electron-shell.mjs'), 'utf8');
  const listed = t.match(/sh === '([^']+)'/)?.[1].split(',');
  assert.ok(exposed.length > 5 && listed, 'both lists were found');
  assert.deepEqual(exposed, listed);
});
