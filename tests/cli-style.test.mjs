import { spawnSync } from 'node:child_process';
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const sh = (script, env = {}) => spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', ...env } });

test('install.sh carries scripts/ui.sh verbatim (the installer runs from curl | bash with nothing next to it)', () => {
  const ui = read('scripts/ui.sh').trimEnd(), inst = read('packaging/install.sh');
  const a = inst.indexOf('# >>> scripts/ui.sh'), b = inst.indexOf('# <<< scripts/ui.sh');
  assert.ok(a > 0 && b > a, 'markers present');
  const embedded = inst.slice(inst.indexOf('\n', a) + 1, b).trimEnd();
  assert.equal(embedded, ui, 'copy scripts/ui.sh between the markers in packaging/install.sh');
});
test('all shell scripts parse', () => {
  for (const f of ['scripts/ui.sh', 'scripts/apply-update.sh', 'packaging/install.sh']) { const r = spawnSync('bash', ['-n', new URL('../' + f, import.meta.url).pathname], { encoding: 'utf8' }); assert.equal(r.status, 0, f + ': ' + r.stderr); }
});
test('install.ps1 stays plain ASCII (it is run through irm | iex, whose decoding we do not control)', () => {
  const s = read('packaging/install.ps1'); const bad = [...s].filter((c) => c.charCodeAt(0) > 127); assert.deepEqual(bad, []);
});
test('timestamped log output: one event per line, symbol, message at column 14, plain when piped', () => {
  const ui = new URL('../scripts/ui.sh', import.meta.url).pathname;
  const r = sh(`source ${ui}; ui_head "T" "x"; ui_step "Step one"; ui_ok "fine"; ui_warn "careful"; ui_line "detail"; ui_done "all done"; (die "broken") || true`);
  const lines = r.stdout.split('\n').filter(Boolean);
  assert.match(lines[0], /^T\s+·\s+x$/);
  const ev = lines.filter((l) => /^\d\d:\d\d:\d\d  \S  /.test(l)).map((l) => l.slice(10, 11));
  assert.deepEqual(ev, ['●', '✔', '!', '✔']);
  assert.ok(lines.includes('             detail'), 'details sit at column 14 (13 spaces)');
  assert.match(lines.at(-1), /✔  all done   total \d+s$/);
  assert.match(r.stderr, /^\d\d:\d\d:\d\d  ✖  broken\n$/);
  assert.ok(!/\x1b/.test(r.stdout + r.stderr), 'no colour codes when piped');
});
test('sizes and durations', () => {
  const ui = new URL('../scripts/ui.sh', import.meta.url).pathname;
  const r = sh(`source ${ui}; echo "$(ui_size 0)"; echo "$(ui_size 1536)"; echo "$(ui_size 5368709120)"; echo "$(ui_dur 9)"; echo "$(ui_dur 125)"; echo "$(ui_dur 3900)"`);
  assert.deepEqual(r.stdout.split('\n').filter(Boolean), ['0 B', '1.5 KB', '5.0 GB', '9s', '2m 05s', '1h 05m']);
});
