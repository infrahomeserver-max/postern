#!/usr/bin/env bash
# Release Postern: (bump the version,) push, wait for CI to go green on that exact commit, then tag, then watch the Release workflow.
# The tag is only ever made after CI is green.
#   scripts/release.sh                       release the version that is in package.json now (what a patch from Claude carries)
#   scripts/release.sh patch|minor|major     bump package.json and package-lock.json first, commit "Release X.Y.Z", push, then as above
#   scripts/release.sh X.Y.Z                 the same with an exact version
#   scripts/release.sh --dry-run [...]       every check, including the real read-only gh queries; changes nothing
#   scripts/release.sh --resume              finish a release whose Release workflow failed: reruns it up to twice, but only when GitHub itself failed
# Safe to run again after ANY stop (CI failed, no network, Ctrl-C): every section looks at what is already done and skips it.
# Needs git, node and the GitHub CLI signed in (gh auth login). Tuning for tests: POSTERN_POLL (10 s), POSTERN_CI_APPEAR (180 s), POSTERN_CI_TIMEOUT (3600 s).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UI_NAME=postern
source "$HERE/ui.sh"
NL=$'\n'   # inside "double quotes" $'\n' stays literal, ${NL} is a real line break
BUMP=""; DRY=0; RESUME=0
for a in "$@"; do case "$a" in
  -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
  --dry-run) DRY=1 ;; --resume) RESUME=1 ;;
  patch|minor|major) BUMP=$a ;;
  *) [[ $a =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] && BUMP=$a || die "Unknown argument '$a'. Use: scripts/release.sh [patch|minor|major|X.Y.Z] [--dry-run] [--resume]" ;;
esac; done
POLL=${POSTERN_POLL:-10}; APPEAR=${POSTERN_CI_APPEAR:-180}; TIMEOUT=${POSTERN_CI_TIMEOUT:-3600}
cd "$HERE/.."
pkgver() { node -p "require('./package.json').version"; }
remote_tag() { git ls-remote --tags origin "refs/tags/v$1" "refs/tags/v$1^{}" 2>/dev/null | awk '{print $1}' | tail -n 1; }   # commit the tag points at on GitHub, or nothing
would() { if (( DRY )); then ui_info "would: $*"; return 0; fi; return 1; }

# watch_run WORKFLOW LABEL FIND-ARGS...: wait for a run of that workflow to finish. Sets RUN ST CON. Shows "jobs finished n/total" (a real count).
# "Did not start" counts only until the run has been seen once. A gh call that fails is retried, never taken as "no run".
HINT=""
gh_latest() { local out; out=$(gh run list --workflow "$1" "${@:2}" --limit 5 --json databaseId,status,conclusion -q '.[] | "\(.databaseId) \(.status) \(.conclusion)"' 2>/dev/null) || return 1; printf '%s\n' "${out%%${NL}*}"; }
watch_run() {
  local wf=$1 label=$2; shift 2; local t0=$SECONDS line total fin pct det queued seen=0 told=0
  RUN=""; ST=""; CON=""
  while :; do
    if ! line=$(gh_latest "$wf" "$@"); then line="__gh_failed__"; fi
    if [[ $line == __gh_failed__ ]]; then
      (( SECONDS - t0 > TIMEOUT )) && { ui_live_end; die "$label: GitHub did not answer for $(ui_dur "$TIMEOUT"). Run this script again to keep waiting.${HINT:+${NL}$HINT}"; }
      ui_wait "$POLL" "$label" "" "waiting for GitHub to answer" "$t0"; continue
    fi
    if [[ -z $line ]]; then
      (( ! seen )) && (( SECONDS - t0 > APPEAR )) && { ui_live_end; die "$label did not start within $(ui_dur "$APPEAR"). Check the Actions page (a path filter or a disabled workflow can cause this), then run this script again.${HINT:+${NL}$HINT}"; }
      (( seen )) && (( SECONDS - t0 > TIMEOUT )) && { ui_live_end; die "$label is still running after $(ui_dur "$TIMEOUT"). Run this script again to keep waiting.${HINT:+${NL}$HINT}"; }
      ui_wait "$POLL" "$label" "" "waiting for it to start" "$t0"; continue
    fi
    seen=1; read -r RUN ST CON <<<"$line"
    if [[ $ST == completed ]]; then ui_live_end; return 0; fi
    total=$(gh run view "$RUN" --json jobs -q '.jobs | length' 2>/dev/null || echo 0); fin=$(gh run view "$RUN" --json jobs -q '[.jobs[] | select(.status == "completed")] | length' 2>/dev/null || echo 0)
    queued=$(gh run view "$RUN" --json jobs -q '[.jobs[] | select(.status == "queued")] | length' 2>/dev/null || echo 0); [[ $queued =~ ^[0-9]+$ ]] || queued=0
    pct=""; det="jobs starting"; if [[ $total =~ ^[0-9]+$ && $fin =~ ^[0-9]+$ ]] && (( total > 0 )); then pct=$(( fin * 100 / total )); det="$fin/$total jobs finished"; fi
    if (( queued > 0 )); then det="$det · $queued waiting for a runner"; (( told )) || { ui_live_end; ui_info "$queued job(s) are waiting for a runner on GitHub's side: nothing is wrong, it only needs time"; told=1; }; fi
    (( SECONDS - t0 > TIMEOUT )) && { ui_live_end; die "$label is still running after $(ui_dur "$TIMEOUT")$( ((queued > 0)) && echo " ($queued job(s) still waiting for a runner on GitHub's side)"). Run this script again to keep waiting.${HINT:+${NL}$HINT}"; }
    ui_wait "$POLL" "$label" "$pct" "$det" "$t0"
  done
}
# after "gh run rerun": the run keeps its old finished status for a moment. Wait until it is running again, so that old status is not read as the end.
wait_rerun_started() {
  local t0=$SECONDS line st
  while :; do
    if line=$(gh_latest release.yml --branch "v$VER") && [[ -n $line ]]; then read -r _ st _ <<<"$line"; [[ $st != completed ]] && return 0; fi
    (( SECONDS - t0 > APPEAR )) && die "The rerun did not start within $(ui_dur "$APPEAR"). Look at the run: gh run view $RUN${NL}Then run scripts/release.sh --resume again."
    ui_wait "$POLL" "Release" "" "waiting for the rerun to start" "$t0"
  done
}
failed_jobs() { gh run view "$1" --json jobs -q '.jobs[] | select(.conclusion == "failure") | .name' 2>/dev/null | paste -sd, - || true; }
# real_failures RUN: how many failed jobs had a failed STEP (a test, the build): that is our code, rerunning would fail again
real_failures() { gh run view "$1" --json jobs -q '[.jobs[] | select(.conclusion == "failure") | select([.steps[]? | select(.conclusion == "failure")] | length > 0)] | length' 2>/dev/null || echo 1; }

# published RUN: the release is out (its own check of the published files passed). Only the Apple silicon Mac files can still be missing then.
published() { [[ $(gh run view "$1" --json jobs -q '.jobs[] | select(.name == "verify-release") | .conclusion' 2>/dev/null) == success ]]; }

ui_head "Postern release" "bump, push, wait for CI, tag$( ((DRY)) && echo "  (dry run)")"
(( DRY )) && ui_info "dry run: every check runs, nothing is changed or pushed"

# ---- 1. the clone ------------------------------------------------------------------------------------------------
ui_step "Checking the clone"
for need in git node gh; do command -v "$need" >/dev/null || die "'$need' is not installed.$([[ $need == gh ]] && echo ' Install the GitHub CLI, then run: gh auth login')"; done
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "This is not a git clone."
git remote get-url origin 2>/dev/null | grep -q "postern" || die "This clone's origin is not Postern. Run this from your Postern clone."
gh auth status >/dev/null 2>&1 || die "gh is not signed in to GitHub. Run: gh auth login"
[[ -f .github/workflows/ci.yml && -f .github/workflows/release.yml ]] || die "The workflow files .github/workflows/ci.yml and release.yml are missing from this clone."
BR=$(git rev-parse --abbrev-ref HEAD); [[ $BR == main ]] || die "You are on '$BR', not main. Run: git switch main"
[[ -z $(git status --porcelain) ]] || die "There are local changes. Commit or stash them first (git status shows them)."
ui_run "Fetching GitHub" fetch 5 git fetch -q origin main || die "Could not reach GitHub."
BEHIND=$(git rev-list --count HEAD..origin/main); AHEAD=$(git rev-list --count origin/main..HEAD)
(( BEHIND == 0 )) || die "GitHub has $BEHIND newer commit(s) than this clone. Run: git pull --ff-only"
if (( AHEAD )); then ui_ok "git, node, gh ready · on main · clean · $AHEAD commit(s) not on GitHub yet"; else ui_ok "git, node, gh ready · on main · clean · in sync with GitHub"; fi

# ---- 2. the version ----------------------------------------------------------------------------------------------
ui_step "Choosing the version"
CUR=$(pkgver); [[ $CUR =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Unexpected version '$CUR' in package.json."
SUBJ=$(git log -1 --format=%s)
if [[ $SUBJ =~ ^Release\ ([0-9]+\.[0-9]+\.[0-9]+)$ && ${BASH_REMATCH[1]} != "$CUR" ]]; then
  die "The last commit says 'Release ${BASH_REMATCH[1]}' but package.json says $CUR. They must match before anything is tagged. Fix one of them, then run this again."; fi
DO_BUMP=0; VER=$CUR
nextver() { local MA MI PA; IFS=. read -r MA MI PA <<<"$1"; case "$BUMP" in patch) echo "$MA.$MI.$((PA + 1))" ;; minor) echo "$MA.$((MI + 1)).0" ;; major) echo "$((MA + 1)).0.0" ;; *) echo "$BUMP" ;; esac; }
if [[ -n $BUMP ]]; then
  NEXT=$(nextver "$CUR")
  PREV=$(git show HEAD~1:package.json 2>/dev/null | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).version" 2>/dev/null || true)   # the version before the last commit
  if [[ $SUBJ == "Release $CUR" && -n $PREV && $(nextver "$PREV") == "$CUR" && -z $(remote_tag "$CUR") && -z $(git tag -l "v$CUR") ]]; then
    ui_info "the bump $PREV → $CUR is already committed and not tagged yet: continuing it"
  elif [[ $NEXT == "$CUR" ]]; then ui_info "package.json is already at $CUR"
  else
    [[ $(printf '%s\n' "$CUR" "$NEXT" | sort -V | tail -n 1) == "$NEXT" ]] || die "$NEXT is not newer than $CUR."
    [[ -z $(remote_tag "$NEXT") && -z $(git tag -l "v$NEXT") ]] || die "The tag v$NEXT already exists."
    VER=$NEXT; DO_BUMP=1
  fi
fi
if (( DO_BUMP )) && ! would "change package.json and package-lock.json from $CUR to $VER and commit \"Release $VER\""; then
  node -e '
    const fs = require("fs"); const [cur, nu] = process.argv.slice(1); const re = new RegExp("(\"version\"\\s*:\\s*\")" + cur.replace(/\./g, "\\.") + "(\")", "g");
    const edit = (f, n) => { if (!fs.existsSync(f)) return null; let c = 0; const t = fs.readFileSync(f, "utf8").replace(re, (m, a, b) => (++c <= n ? a + nu + b : m)); fs.writeFileSync(f, t); return JSON.parse(t); };
    const p = edit("package.json", 1); if (p.version !== nu) throw new Error("package.json was not updated");
    const l = edit("package-lock.json", 2); if (l && (l.version !== nu || (l.packages && l.packages[""] && l.packages[""].version !== nu))) throw new Error("package-lock.json was not updated");
  ' "$CUR" "$VER" 2>/dev/null || die "Could not change the version in package.json / package-lock.json. Nothing was committed (git checkout package*.json undoes a partial edit)."
  [[ $(pkgver) == "$VER" ]] || die "package.json still says $(pkgver) after the bump."
  git add package.json; [[ -f package-lock.json ]] && git add package-lock.json
  git commit -q -m "Release $VER" || die "The commit failed (output above)."
  ui_ok "package.json and package-lock.json: $C_M$CUR$C_0 → $C_M$VER$C_0 · committed \"Release $VER\""
elif (( ! DO_BUMP )); then ui_ok "releasing $C_M$VER$C_0 (from package.json)"; fi
SHA=$(git rev-parse HEAD); SHORT=${SHA:0:7}

# ---- 3. publish the commit ---------------------------------------------------------------------------------------
ui_step "Publishing the commit"
if (( ! DO_BUMP )) && [[ $SHA == "$(git rev-parse origin/main)" ]]; then ui_info "$SHORT is already on GitHub"
elif ! would "push main to GitHub"; then ui_run "Pushing main" push 5 git push -q origin main || die "The push failed (output above). Run this script again when it is fixed."; fi

# ---- 4. CI on that exact commit ----------------------------------------------------------------------------------
RT=$(remote_tag "$VER")
if (( DRY )); then
  ui_step "Checking the CI query"
  OS=$(git rev-parse origin/main); line=$(gh run list --workflow ci.yml --commit "$OS" --limit 1 --json databaseId,status,conclusion -q '.[] | "\(.databaseId) \(.status) \(.conclusion)"' 2>/dev/null | head -n 1 || true)
  if [[ -z $line ]]; then ui_warn "GitHub lists no CI run for the newest commit on GitHub (${OS:0:7}); the query itself did not fail"
  else read -r RUN ST CON <<<"$line"; ui_ok "CI run $RUN for ${OS:0:7}: $ST${CON:+ ($CON)} · $(gh run view "$RUN" --json jobs -q '.jobs | length') jobs"; fi
  would "wait for CI on the release commit and tag only when it is green"
elif [[ -n $RT && $RT == "$SHA" ]]; then ui_step "Waiting for CI on $C_Y$SHORT$C_0"; ui_info "v$VER is already tagged on this commit: nothing to wait for"
else
  ui_step "Waiting for CI on $C_Y$SHORT$C_0"; t0=$SECONDS
  HINT="Nothing was tagged."; watch_run ci.yml "CI" --commit "$SHA"
  if [[ $CON == success ]]; then ui_finished "CI is green on $SHORT" $(( SECONDS - t0 ))
  else BAD=$(failed_jobs "$RUN")
    die "CI ended with '$CON' on $SHORT${BAD:+ (failed: $BAD)}. Nothing was tagged.${NL}See: gh run view $RUN --log-failed${NL}Fix it, push, then run scripts/release.sh again."
  fi
fi

# ---- 5. the tag ---------------------------------------------------------------------------------------------------
ui_step "Tagging v$VER"
if (( DRY )); then
  if [[ -z $RT ]]; then ui_ok "the tag v$VER is free"
  elif (( ! DO_BUMP )) && [[ $RT == "$SHA" ]]; then ui_ok "v$VER is already on GitHub on this commit"
  else die "The tag v$VER already exists on GitHub for another commit (${RT:0:7}). Pick a new version."; fi
  would "check that package.json in the release commit says $VER, create v$VER and push it"
else
  [[ $(git show "$SHA:package.json" | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).version") == "$VER" ]] || die "package.json in commit $SHORT does not say $VER, so v$VER must not be created. Nothing was tagged."
  if [[ -n $RT && $RT == "$SHA" ]]; then ui_info "v$VER is already on GitHub"
  elif [[ -n $RT ]]; then die "The tag v$VER already exists on GitHub for a different commit (${RT:0:7}). Pick a new version; nothing was changed."
  else
    LT=$(git rev-parse -q --verify "refs/tags/v$VER^{commit}" 2>/dev/null || true)
    [[ -z $LT || $LT == "$SHA" ]] || die "A local tag v$VER points at another commit. Delete it (git tag -d v$VER) or pick a new version."
    [[ -n $LT ]] || git tag "v$VER" "$SHA"
    ui_run "Pushing the tag v$VER" tag 5 git push -q origin "v$VER" || die "Pushing the tag failed (output above). Run this script again."
  fi
fi

# ---- 6. the Release workflow --------------------------------------------------------------------------------------
ui_step "Watching the Release workflow for v$VER"
URL=$(git remote get-url origin); SLUG=""; [[ $URL == *github.com* ]] && SLUG=$(echo "$URL" | sed -E 's#.*github.com[:/]##; s#\.git$##')
if (( DRY )); then
  line=$(gh run list --workflow release.yml --limit 1 --json databaseId,status,conclusion -q '.[] | "\(.databaseId) \(.status) \(.conclusion)"' 2>/dev/null | head -n 1 || true)
  [[ -n $line ]] && ui_ok "the Release query works (latest run: $line)" || ui_warn "GitHub lists no Release run yet; the query itself did not fail"
  ui_done "Dry run finished: nothing was changed"; exit 0
fi
t0=$SECONDS; RERUNS=0; LATE=0
while :; do
  HINT="The tag v$VER exists. Once the run exists, scripts/release.sh --resume finishes the job."; watch_run release.yml "Release" --branch "v$VER"
  [[ $CON == success ]] && break
  OUT=0; published "$RUN" && OUT=1
  if (( OUT )) && (( ! RESUME || RERUNS >= 2 )); then
    ui_warn "The Mac files for Apple silicon are missing: GitHub had no free machine for them, or their job failed. Everything else is out."
    ui_line "Add them later with: scripts/release.sh --resume"; LATE=1; break
  fi
  REAL=$(real_failures "$RUN"); BAD=$(failed_jobs "$RUN")
  if (( REAL > 0 && ! OUT )); then
    die "The Release workflow failed in a step of its own (${BAD:-a job}): a test, the build or a check. Running it again would fail the same way.${NL}See: gh run view $RUN --log-failed${NL}Fix it and release a new patch version. The tag v$VER stays; v$VER is not published."
  fi
  if (( ! RESUME )); then
    die "The Release workflow ended with '$CON' but no step of ours failed: GitHub itself failed (a lost runner or a cancelled job).${NL}Run: scripts/release.sh --resume   (it reruns the failed jobs, at most twice)"
  fi
  (( RERUNS < 2 )) || die "The Release workflow was rerun twice and GitHub failed it again ('$CON'). Look at the run before trying again: gh run view $RUN"
  RERUNS=$(( RERUNS + 1 ))
  ui_warn "GitHub failed the Release run ('$CON'): rerunning the failed jobs ($RERUNS of 2)"
  gh run rerun "$RUN" --failed >/dev/null 2>&1 || die "Could not start the rerun (gh run rerun $RUN --failed failed)."
  wait_rerun_started
done
ui_finished "Release v$VER is published" $(( SECONDS - t0 ))
ui_done "Postern $VER is released"
[[ -n $SLUG ]] && ui_line "Release page:   ${C_C}https://github.com/$SLUG/releases/tag/v$VER${C_0}"
(( LATE && RESUME )) && exit 3   # released, but --resume could not add the Mac files yet
exit 0
