// scripts/apply-update.sh --release and scripts/release.sh, tested in a scratch git repo with a bare "origin", a fake npm and a fake gh.
// What this cannot test: real GitHub CI, real tagging on GitHub, and the real shape of gh's JSON (only the fields the script asks for are faked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const SCRIPTS = new URL('../scripts/', import.meta.url).pathname;
const { NODE_TEST_CONTEXT, ...CLEAN_ENV } = process.env; // inside `node --test` this variable would make a nested `node --test` skip the real run
const sh = (cmd, cwd, env = {}) => spawnSync('bash', ['-c', cmd], { cwd, encoding: 'utf8', env: { ...CLEAN_ENV, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', ...env } });
const lockOf = (v) => JSON.stringify({ name: 'postern', version: v, lockfileVersion: 3, packages: { '': { name: 'postern', version: v } } }, null, 2) + '\n';

function scratch(v = '0.2.9') {
  const d = mkdtempSync(join(tmpdir(), 'rel-')); const origin = join(d, 'postern.git'); const work = join(d, 'work'); const bin = join(d, 'bin');
  mkdirSync(bin); sh(`git init -q --bare -b main "${origin}" && git clone -q "${origin}" "${work}" 2>/dev/null`, d);
  mkdirSync(join(work, 'scripts')); mkdirSync(join(work, 'tests')); mkdirSync(join(work, '.github', 'workflows'), { recursive: true });
  for (const w of ['ci.yml', 'release.yml']) writeFileSync(join(work, '.github', 'workflows', w), 'name: x\n');
  for (const f of ['ui.sh', 'apply-update.sh', 'release.sh']) copyFileSync(join(SCRIPTS, f), join(work, 'scripts', f));
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'postern', version: v }, null, 2) + '\n'); writeFileSync(join(work, 'package-lock.json'), lockOf(v));
  writeFileSync(join(work, 'tests', 'ok.test.mjs'), "import {test} from 'node:test'; test('ok', () => {});\n");
  sh('git add -A && git commit -q -m "Release ' + v + '" && git branch -M main && git push -q origin main', work);
  writeFileSync(join(bin, 'npm'), '#!/usr/bin/env bash\necho "$*" >>"$NPM_LOG"\n'); chmodSync(join(bin, 'npm'), 0o755);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash
case "$1 $2" in
 "auth status") [ -n "$GH_AUTH_FAIL" ] && exit 1; exit 0 ;;
 "run list") w=ci; case "$*" in *release.yml*) w=rel ;; esac; f="$GH_DIR/$w"; [ -s "$f" ] || exit 0
   line=$(head -n1 "$f"); [ "$(wc -l <"$f")" -gt 1 ] && sed -i 1d "$f"; echo "$line" >"$f.cur"; read -r st con tot fin real att q <<<"$line"
   [ "$st" = none ] && exit 0; [ "$st" = err ] && { echo "HTTP 502" >&2; exit 1; }
   [ $w = ci ] && echo "tags:$(git -C "$ORIGIN" tag -l | paste -sd,)" >>"$GH_LOG"; [ "$con" = "-" ] && con=""
   if [ $w = ci ]; then echo "101 $st $con"; else echo "202 $st $con"; fi ;;
 "run view") w=ci; [ "$3" = 202 ] && w=rel; read -r st con tot fin real att q <"$GH_DIR/$w.cur"; a="$*"
   case "$a" in *verify-release*) echo "\${GH_VERIFY:-}" ;; *attempt*) echo 'Unknown JSON field: "attempt"' >&2; exit 1 ;; *'| .name'*) echo build ;; *'steps[]'*) echo "\${real:-0}" ;; *queued*) echo "\${q:-0}" ;; *'select(.status'*) echo "$fin" ;; *length*) echo "$tot" ;; esac ;;
 "run rerun") echo "rerun $3" >>"$GH_LOG" ;;
esac
`); chmodSync(join(bin, 'gh'), 0o755); mkdirSync(join(d, 'gh'));
  const env = { PATH: `${bin}:${process.env.PATH}`, ORIGIN: origin, GH_DIR: join(d, 'gh'), GH_LOG: join(d, 'ghlog'), NPM_LOG: join(d, 'npmlog'), POSTERN_POLL: '1', POSTERN_CI_APPEAR: '3', XDG_CACHE_HOME: join(d, 'cache'), HOME: d };
  const seq = (lines) => writeFileSync(join(d, 'gh', 'ci'), lines.join('\n') + '\n');
  const rel = (lines) => writeFileSync(join(d, 'gh', 'rel'), lines.join('\n') + '\n'); rel(['completed success 2 2 0 1']);
  const tags = () => sh('git -C "$ORIGIN" tag -l', d, env).stdout.trim();
  // a patch for the next version, made in a second clone
  const patchFor = (nv) => { const dev = join(d, 'dev'); sh(`rm -rf "${dev}" && git clone -q "${origin}" "${dev}"`, d);
    writeFileSync(join(dev, 'package.json'), JSON.stringify({ name: 'postern', version: nv }, null, 2) + '\n'); writeFileSync(join(dev, 'package-lock.json'), lockOf(nv)); writeFileSync(join(dev, 'feature.txt'), 'x\n');
    sh(`git add -A && git commit -q -m "Release ${nv}: a deliberately long subject line so that format-patch has to fold it over two header lines for sure"`, dev);
    const p = join(d, `postern-${nv}.patch`); sh(`git format-patch -1 --stdout > "${p}"`, dev); return p; };
  const run = (cmd) => sh(cmd, work, env);
  return { d, work, origin, env, seq, rel, tags, patchFor, run, log: (n) => (existsSync(join(d, n)) ? readFileSync(join(d, n), 'utf8') : '') };
}

test('plain apply-update.sh applies and pushes but never tags', () => {
  const s = scratch(); const p = s.patchFor('0.2.10');
  const r = s.run(`scripts/apply-update.sh "${p}"`); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.tags(), ''); assert.match(r.stdout, /Postern 0\.2\.10 is pushed \(not tagged\)/); assert.match(r.stdout, /scripts\/release\.sh/);
  assert.equal(s.run('git rev-parse HEAD').stdout, s.run('git rev-parse origin/main').stdout);
});

test('--release applies, tests, builds, pushes, waits for CI and tags only after it is green', () => {
  const s = scratch(); const p = s.patchFor('0.2.10'); s.seq(['queued - 0 0', 'in_progress - 3 1', 'in_progress - 3 2', 'completed success 3 3']);
  const r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.tags(), 'v0.2.10'); assert.match(r.stdout, /CI is green/); assert.match(r.stdout, /Postern 0\.2\.10 is released/);
  const seen = s.log('ghlog').trim().split('\n'); assert.ok(seen.length >= 3); for (const l of seen.slice(0, -1)) assert.equal(l, 'tags:', 'no tag may exist while CI is running');
  assert.match(s.log('npmlog'), /ci/); assert.match(s.log('npmlog'), /run build/);
});

test('CI failure: nothing is tagged; the same command run again finishes the job', () => {
  const s = scratch(); const p = s.patchFor('0.2.10'); s.seq(['completed failure 3 3']);
  let r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /CI ended with 'failure'.*failed: build/s); assert.match(r.stdout + r.stderr, /Nothing was tagged/); assert.equal(s.tags(), '');
  s.seq(['completed success 3 3']); r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /already applied/); assert.equal(s.tags(), 'v0.2.10');
  r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.equal(r.status, 0, 'a third run on a finished release is harmless'); assert.match(r.stdout, /already tagged|already on GitHub/);
});

test('a stop after the push (before CI) is resumed by the same command', () => {
  const s = scratch(); const p = s.patchFor('0.2.10'); s.seq(['completed success 3 3']);
  assert.equal(s.run(`scripts/apply-update.sh --dry-run "${p}"`).status, 0); // applied locally, not pushed
  assert.equal(s.run('git rev-list --count origin/main..HEAD').stdout.trim(), '1');
  const r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /not on GitHub yet/); assert.equal(s.tags(), 'v0.2.10');
});

test('release.sh minor bumps package.json and package-lock.json, commits, pushes, waits, tags', () => {
  const s = scratch('0.2.9'); s.seq(['in_progress - 3 1', 'completed success 3 3']);
  const r = s.run('scripts/release.sh minor'); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(s.run('git log -1 --format=%s').stdout.trim(), 'Release 0.3.0'); assert.equal(s.tags(), 'v0.3.0');
  assert.equal(JSON.parse(readFileSync(join(s.work, 'package.json'))).version, '0.3.0'); const l = JSON.parse(readFileSync(join(s.work, 'package-lock.json'))); assert.equal(l.version, '0.3.0'); assert.equal(l.packages[''].version, '0.3.0');
  assert.equal(s.run('git rev-parse HEAD').stdout, s.run('git rev-parse origin/main').stdout);
  assert.equal(sh('git -C "$ORIGIN" rev-parse v0.3.0^{commit}', s.d, s.env).stdout, s.run('git rev-parse HEAD').stdout);
});

test('release.sh patch, an exact version, and a rerun after a failed CI do not bump twice', () => {
  const s = scratch('0.2.9'); s.seq(['completed failure 3 3']);
  assert.notEqual(s.run('scripts/release.sh patch').status, 0); assert.equal(s.tags(), ''); assert.equal(JSON.parse(readFileSync(join(s.work, 'package.json'))).version, '0.2.10');
  s.seq(['completed success 3 3']); const r = s.run('scripts/release.sh patch'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(s.tags(), 'v0.2.10'); assert.match(r.stdout, /already committed/);
  s.seq(['completed success 3 3']); assert.equal(s.run('scripts/release.sh 1.0.0').status, 0); assert.equal(s.tags(), 'v0.2.10\nv1.0.0');
  assert.notEqual(s.run('scripts/release.sh 0.5.0').status, 0, 'an older version is refused');
});

test('stops when the last commit says one version and package.json another', () => {
  const s = scratch('0.2.9'); sh('git commit -q --allow-empty -m "Release 0.2.99" && git push -q origin main', s.work, s.env); s.seq(['completed success 3 3']);
  const r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /must match/); assert.equal(s.tags(), '');
});

test('stops when the tag already exists on another commit', () => {
  const s = scratch('0.2.9'); sh('git tag v0.2.9 HEAD~0 && git commit -q --allow-empty -m "later" && git push -q origin main v0.2.9', s.work, s.env); s.seq(['completed success 3 3']);
  const r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /different commit/);
});

test('bad options are refused before anything is changed', () => {
  const s = scratch(); const p = s.patchFor('0.2.10');
  let r = s.run(`scripts/apply-update.sh --release=bogus "${p}"`); assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /--release= takes/);
  r = s.run(`scripts/apply-update.sh --release --no-tag "${p}"`); assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, /do not go together/);
  assert.equal(s.run('git rev-parse HEAD').stdout, s.run('git rev-parse origin/main').stdout);
});

test('output is plain when not a terminal: no colour codes', () => {
  const s = scratch(); s.seq(['completed success 3 3']); const r = s.run('scripts/release.sh patch'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.doesNotMatch(r.stdout, /\x1b\[/);
});

const reads = (s) => JSON.parse(readFileSync(join(s.work, 'package.json'))).version;
const out = (r) => r.stdout + r.stderr;

test('release.sh run twice in a row after a push failure: the second run finishes it without bumping again', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); writeFileSync(join(s.d, 'block'), '');
  writeFileSync(join(s.origin, 'hooks', 'pre-receive'), '#!/bin/sh\n[ -e "$BLOCK" ] && { echo blocked >&2; exit 1; }\nexit 0\n'); chmodSync(join(s.origin, 'hooks', 'pre-receive'), 0o755);
  s.env.BLOCK = join(s.d, 'block');
  let r = s.run('scripts/release.sh patch'); assert.notEqual(r.status, 0); assert.equal(s.tags(), ''); assert.equal(reads(s), '0.2.10'); assert.equal(s.run('git rev-list --count origin/main..HEAD').stdout.trim(), '1');
  sh(`rm "${join(s.d, 'block')}"`, s.d);
  r = s.run('scripts/release.sh patch'); assert.equal(r.status, 0, out(r)); assert.equal(reads(s), '0.2.10', 'not bumped twice'); assert.equal(s.tags(), 'v0.2.10'); assert.equal(s.run('git log --format=%s').stdout.split('\n').filter((l) => l === 'Release 0.2.10').length, 1);
  s.seq(['completed success 3 3']); r = s.run('scripts/release.sh'); assert.equal(r.status, 0, out(r)); assert.equal(s.tags(), 'v0.2.10'); assert.match(r.stdout, /already/);
});

test('a tag that exists locally but not on GitHub is pushed; one on another commit stops the release', () => {
  let s = scratch('0.2.9'); s.seq(['completed success 3 3']); sh('git tag v0.2.9', s.work, s.env);
  let r = s.run('scripts/release.sh'); assert.equal(r.status, 0, out(r)); assert.equal(s.tags(), 'v0.2.9');
  s = scratch('0.2.9'); s.seq(['completed success 3 3']); sh('git commit -q --allow-empty -m "Release 0.2.9" && git push -q origin main && git tag v0.2.9 HEAD~1', s.work, s.env);
  r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0); assert.match(out(r), /local tag v0\.2\.9 points at another commit/); assert.equal(s.tags(), '');
});

test('--release with a patch whose package.json still has the old version: stops, nothing pushed or tagged', () => {
  const s = scratch('0.2.9'); const p = s.patchFor('0.2.10'); const wrong = join(s.d, 'postern-0.2.11.patch'); sh(`mv "${p}" "${wrong}"`, s.d); s.seq(['completed success 3 3']);
  const r = s.run(`scripts/apply-update.sh --release "${wrong}"`); assert.notEqual(r.status, 0); assert.match(out(r), /named 0\.2\.11 but package\.json says 0\.2\.10/);
  assert.equal(s.tags(), ''); assert.notEqual(s.run('git rev-parse HEAD').stdout, s.run('git rev-parse origin/main').stdout, 'applied locally only'); assert.equal(s.run('git rev-list --count origin/main..HEAD').stdout.trim(), '1');
  const old = s.patchFor('0.2.9'); // a patch that keeps the old number
  assert.ok(old);
});

test('a bump keyword together with a patch file is refused (it would bump twice)', () => {
  const s = scratch(); const p = s.patchFor('0.2.10'); const r = s.run(`scripts/apply-update.sh --release=patch "${p}"`);
  assert.notEqual(r.status, 0); assert.match(out(r), /already carries its version/); assert.equal(reads(s), '0.2.9');
  s.seq(['completed success 3 3']); const ok = s.run('scripts/apply-update.sh --release=patch'); assert.equal(ok.status, 0, out(ok)); assert.equal(reads(s), '0.2.10'); assert.equal(s.tags(), 'v0.2.10');
});

test('CI that never starts: stops with a clear message and tags nothing', () => {
  const s = scratch('0.2.9'); s.seq(['none']); const r = s.run('scripts/release.sh');
  assert.notEqual(r.status, 0); assert.match(out(r), /CI did not start within 3s/); assert.match(out(r), /Nothing was tagged/); assert.equal(s.tags(), '');
});

test('gh not signed in: stops in the first section, before anything changes', () => {
  const s = scratch('0.2.9'); s.env.GH_AUTH_FAIL = '1'; const r = s.run('scripts/release.sh patch'); assert.notEqual(r.status, 0); assert.match(out(r), /gh auth login/); assert.equal(reads(s), '0.2.9');
});

test('Release workflow: a real failed step stops and is never rerun, even with --resume', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.rel(['completed failure 2 2 1 1']);
  let r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0); assert.match(out(r), /step of its own/); assert.equal(s.tags(), 'v0.2.9'); assert.doesNotMatch(out(r), /\$'/, 'no literal $\'\\n\' in a message'); assert.match(out(r), /step of its own[^\n]*\n\s+See: gh run view/);
  s.rel(['completed failure 2 2 1 1']); r = s.run('scripts/release.sh --resume'); assert.notEqual(r.status, 0); assert.match(out(r), /step of its own/); assert.doesNotMatch(s.log('ghlog'), /rerun/);
});

test('Release workflow: when GitHub itself failed, --resume reruns it; plain release only says so', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.rel(['completed cancelled 2 2 0 1']);
  let r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0); assert.match(out(r), /GitHub itself failed/); assert.match(out(r), /--resume/); assert.doesNotMatch(s.log('ghlog'), /rerun/);
  s.rel(['completed cancelled 2 2 0 1', 'completed cancelled 2 2 0 1', 'in_progress - 2 1 0 2', 'completed success 2 2 0 2']);
  r = s.run('scripts/release.sh --resume'); assert.equal(r.status, 0, out(r)); assert.match(out(r), /rerunning the failed jobs \(1 of 2\)/); assert.match(out(r), /Release v0\.2\.9 is published/); assert.equal(s.log('ghlog').match(/rerun/g).length, 1);
});

test('Release workflow: --resume reruns at most twice', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.rel(['completed cancelled 2 2 0 1']); s.run('scripts/release.sh');
  s.rel(['completed cancelled 2 2 0 1', 'in_progress - 2 1 0 2', 'completed cancelled 2 2 0 2', 'in_progress - 2 1 0 3', 'completed cancelled 2 2 0 3']);
  const r = s.run('scripts/release.sh --resume'); assert.notEqual(r.status, 0); assert.match(out(r), /rerun twice/); assert.equal(s.log('ghlog').match(/rerun/g).length, 2);
});

test('a gh without the "attempt" field (older versions): a rerun that finishes is noticed, not waited on until the time limit', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.rel(['completed cancelled 2 2 0 1']); s.run('scripts/release.sh');
  s.rel(['completed cancelled 2 2 0 1', 'completed cancelled 2 2 0 1', 'in_progress - 2 1 0 1', 'in_progress - 2 1 0 1', 'completed success 2 2 0 1']); s.env.POSTERN_CI_TIMEOUT = '20';
  const r = s.run('scripts/release.sh --resume'); assert.equal(r.status, 0, out(r)); assert.match(out(r), /Release v0\.2\.9 is published/); assert.doesNotMatch(out(r), /still running/);
});

test('a rerun that never starts is reported as such, with a way on', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.rel(['completed cancelled 2 2 0 1']); s.run('scripts/release.sh');
  s.rel(['completed cancelled 2 2 0 1']); const r = s.run('scripts/release.sh --resume'); assert.notEqual(r.status, 0); assert.match(out(r), /The rerun did not start within 3s/); assert.match(out(r), /--resume/);
});

test('a gh call that fails after the run was seen is retried: it is not taken for "no run" (and not for "did not start")', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']);
  s.rel(['in_progress - 2 1 0 1 0', 'err', 'err', 'err', 'err', 'err', 'err', 'completed success 2 2 0 1']);   // more failures than the 3 s "did not start" limit
  const r = s.run('scripts/release.sh'); assert.equal(r.status, 0, out(r)); assert.match(out(r), /Release v0\.2\.9 is published/); assert.doesNotMatch(out(r), /did not start/);
});

test('jobs waiting for a runner are said so; the limit message says it too', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.env.POSTERN_CI_TIMEOUT = '3';
  s.rel(['in_progress - 3 2 0 1 1']); const r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0);
  assert.match(out(r), /1 job\(s\) are waiting for a runner on GitHub's side/); assert.match(out(r), /still running after 3s \(1 job\(s\) still waiting for a runner/);
});

test('the run that never shows up is still reported after the short "did not start" limit', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); s.rel(['none']);
  const r = s.run('scripts/release.sh'); assert.notEqual(r.status, 0); assert.match(out(r), /Release did not start within 3s/);
});

test('--dry-run changes nothing (no commit, no bump, no push, no tag, no rerun) and still runs the gh queries', () => {
  const s = scratch('0.2.9'); s.seq(['completed success 3 3']); const before = [s.run('git rev-parse HEAD').stdout, s.run('git status --porcelain').stdout, s.tags()];
  const r = s.run('scripts/release.sh patch --dry-run'); assert.equal(r.status, 0, out(r)); assert.match(r.stdout, /Dry run finished/); assert.match(r.stdout, /would: change package\.json/); assert.match(r.stdout, /CI run 101/);
  assert.deepEqual([s.run('git rev-parse HEAD').stdout, s.run('git status --porcelain').stdout, s.tags()], before); assert.equal(reads(s), '0.2.9'); assert.doesNotMatch(s.log('ghlog'), /rerun/);
  assert.equal(sh('git -C "$ORIGIN" rev-parse main', s.d, s.env).stdout, before[0]);
});

test('apply-update.sh --release --dry-run applies locally, then checks the release without pushing', () => {
  const s = scratch('0.2.9'); const p = s.patchFor('0.2.10'); s.seq(['completed success 3 3']); const origin = sh('git -C "$ORIGIN" rev-parse main', s.d, s.env).stdout;
  const r = s.run(`scripts/apply-update.sh --release --dry-run "${p}"`); assert.equal(r.status, 0, out(r)); assert.match(r.stdout, /git reset --hard @\{u\}/); assert.match(r.stdout, /Dry run finished/);
  assert.equal(sh('git -C "$ORIGIN" rev-parse main', s.d, s.env).stdout, origin); assert.equal(s.tags(), '');
});

test('the unit tests really run before anything is pushed: a failing test stops --release and plain --test', () => {
  const s = scratch('0.2.9'); const p = s.patchFor('0.2.10'); s.seq(['completed success 3 3']);
  // a patch that also adds a failing test
  const dev = join(s.d, 'dev'); writeFileSync(join(dev, 'tests', 'bad.test.mjs'), "import {test} from 'node:test'; test('bad', () => { throw new Error('boom'); });\n");
  sh('git add -A && git commit -q --amend --no-edit', dev, s.env); const bad = join(s.d, 'postern-0.2.10.patch'); sh(`git format-patch -1 --stdout > "${bad}"`, dev, s.env);
  for (const flags of ['--release', '--test']) {
    const r = s.run(`scripts/apply-update.sh ${flags} "${bad}"`); assert.notEqual(r.status, 0, flags); assert.match(out(r), /tests failed/); assert.equal(s.tags(), '');
    assert.equal(s.run('git rev-list --count origin/main..HEAD').stdout.trim(), '1', 'applied locally only'); sh('git reset -q --hard origin/main', s.work, s.env);
  }
  assert.ok(p);
});

test('an already applied patch is recognised even in a long history (git log | grep -q ends in SIGPIPE there)', () => {
  const s = scratch('0.2.9');
  sh('for i in $(seq 1 120); do git commit -q --allow-empty -m "filler commit number $i with a fairly long message so the log output is not tiny at all, really"; done && git push -q origin main', s.work, s.env);
  const p = s.patchFor('0.2.10'); s.seq(['completed failure 3 3']);
  let r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.notEqual(r.status, 0); assert.match(out(r), /CI ended with 'failure'/);
  s.seq(['completed success 3 3']); r = s.run(`scripts/apply-update.sh --release "${p}"`); assert.equal(r.status, 0, out(r)); assert.match(out(r), /already applied/); assert.equal(s.tags(), 'v0.2.10');
});

test('only the Apple silicon Mac files missing: the release counts as released, and --resume tries to add them', () => {
  const s = scratch(); s.env.GH_VERIFY = 'success'; s.seq(['completed success 3 3']); s.rel(['completed failure 9 9 0 1']);
  let r = s.run('scripts/release.sh patch'); assert.equal(r.status, 0, out(r)); assert.match(out(r), /Mac files for Apple silicon are missing/); assert.match(out(r), /is released/); assert.doesNotMatch(s.log('ghlog'), /rerun/);
  s.rel(['completed failure 9 9 0 1', 'in_progress - 9 3 0 2', 'completed success 9 9 0 2']); r = s.run('scripts/release.sh --resume'); assert.equal(r.status, 0, out(r)); assert.match(s.log('ghlog'), /rerun/); assert.doesNotMatch(out(r), /are missing/);
  s.rel(['completed failure 9 9 0 1', 'in_progress - 9 3 0 2', 'completed failure 9 9 0 2', 'in_progress - 9 3 0 3', 'completed failure 9 9 0 3']); r = s.run('scripts/release.sh --resume'); assert.equal(r.status, 3, out(r)); assert.match(out(r), /are missing/);
});
