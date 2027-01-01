#!/usr/bin/env bash
# Apply a Postern patch from Claude, run the checks and push it. One command instead of five. It never tags: only --release does, and only after CI is green.
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch            apply and push (no tag; release it later with scripts/release.sh)
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch --test     also run the unit tests first (npm ci, node --test)
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch --dry-run  apply and check only: nothing is pushed (undo with: git reset --hard @{u})
#   scripts/apply-update.sh --release ~/Downloads/postern-0.2.9.patch  apply, test, build, push, then scripts/release.sh waits for CI and tags only when it is green
#   scripts/apply-update.sh --release --dry-run FILE   apply locally, test, then every release check without changing anything on GitHub
#   scripts/apply-update.sh --release=minor            (or =major, =patch, =X.Y.Z) no patch file: bump, push, wait for CI, tag. A patch file already carries its version.
#   If a --release run stops (CI failed, no network), fix it and run the SAME command again: what is done is skipped, the rest continues.
# It stops before changing anything if the clone is not on main, has local changes or is not in sync with GitHub.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/ui.sh"
IND_NL=$'\n'"$IND"
PATCH=""; TEST=0; DRY=0; RELEASE=0; BUMP=""; NOTAG=0
for a in "$@"; do case "$a" in --test) TEST=1 ;; --no-tag) NOTAG=1 ;; --release) RELEASE=1 ;; --release=*) RELEASE=1; BUMP=${a#--release=} ;; --dry-run) DRY=1 ;; -h|--help) sed -n '2,11p' "$0"; exit 0 ;; *) PATCH="$a" ;; esac; done
if (( RELEASE )) && [[ -n $BUMP ]] && ! [[ $BUMP =~ ^(patch|minor|major|[0-9]+\.[0-9]+\.[0-9]+)$ ]]; then die "--release= takes minor, major, patch or a version like 1.2.3 (not '$BUMP')."; fi
(( RELEASE && NOTAG )) && die "--no-tag and --release do not go together: --release is the one that tags."
if [[ -n $PATCH && -n $BUMP ]]; then die "A patch file already carries its version, so --release=$BUMP cannot be combined with it (that would bump twice).$IND_NL""Use --release FILE alone, or --release=$BUMP without a file."; fi
if (( RELEASE )) && [[ -z $PATCH && -n $BUMP ]]; then :; else [[ -n $PATCH && -f $PATCH ]] || die "Give the patch file: scripts/apply-update.sh ~/Downloads/postern-X.Y.Z.patch"; fi
# The name and the reason of every failed test: the last lines of the output rarely show them.
# A busy computer can make a single test fail by chance: the files with a failure run once more, alone. A real fault fails again. CI runs everything before a release anyway.
again() {
  local log=$1 files=(); mapfile -t files < <(awk '/^not ok /{ on = 1; next } on && /^  \.\.\./ { on = 0 } on && /^  location:/ { print }' "$log" | grep -oE "tests/[A-Za-z0-9._-]+\.test\.mjs" | sort -u)
  (( ${#files[@]} > 0 && ${#files[@]} <= 5 )) || return 1
  failed_tests "$log"; ui_run "Running ${files[*]} once more" tests-again 30 node --test --test-reporter=tap --test-concurrency=1 "${files[@]}" || return 1
  ui_ok "passed the second time: it failed by chance"
}
failed_tests() {
  ui_ev "✖" "$C_R" "Failed:"
  awk '/^not ok /{ sub(/^not ok [0-9]+ - /, ""); print; on = 1; next } on && /^  \.\.\./ { on = 0 } on && /^  (location|error):/ { more = /\|-?$/; print "    " substr($0, 3); next } on && more && /^    / { print "    " $0; more = 0 }' "$1" | cut -c1-300 | head -n 40 | sed "s/^/$IND/"
  ui_info "the whole output is in $1"
}
cd "$HERE/.."
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "This is not a git clone."
git remote get-url origin 2>/dev/null | grep -q "postern" || die "This clone's origin is not Postern. Run this from your Postern clone."

OLD=$(node -p "require('./package.json').version" 2>/dev/null || echo "?")
WHAT=${PATCH:+$(basename "$PATCH")}; ui_head "Postern update" "${WHAT:-release}"
ui_step "Checking the clone"
BR=$(git rev-parse --abbrev-ref HEAD); [[ $BR == main ]] || die "You are on '$BR', not main. Run: git switch main"
[[ -z $(git status --porcelain) ]] || die "There are local changes. Commit or stash them first (git status shows them)."
t0=$SECONDS; ui_run "Fetching GitHub" fetch 5 git fetch -q origin main || die "Could not reach GitHub."
SYNC="in sync with GitHub"
if [[ $(git rev-parse HEAD) != $(git rev-parse origin/main) ]]; then
  if (( RELEASE )) && git merge-base --is-ancestor origin/main HEAD; then SYNC="$(git rev-list --count origin/main..HEAD) commit(s) not on GitHub yet (an earlier run stopped here)"
  else ui_run "Pulling" pull 5 git pull --ff-only -q origin main || die "This clone cannot fast-forward to GitHub. Fix that first (git status, git log)."; fi
fi
ui_ok "on main · clean · $SYNC · version $C_M$OLD$C_0"

ui_step "Applying the patch"
SKIP=0
if [[ -z $PATCH ]]; then SKIP=1; ui_info "no patch given: releasing what is in the clone"
elif (( RELEASE )); then PSUBJ=$(git mailinfo /dev/null /dev/null <"$PATCH" 2>/dev/null | sed -n 's/^Subject: //p' | head -n 1)
  RECENT=$(git log -n 50 --format=%s)   # captured first: "git log | grep -q" can end in SIGPIPE, which pipefail turns into "no match" in a long history
  if [[ -n $PSUBJ ]] && grep -qxF -- "$PSUBJ" <<<"$RECENT"; then SKIP=1; ui_info "this patch is already applied (an earlier run): continuing from there"; fi; fi
if (( ! SKIP )) && ! ui_run "Applying" am 3 git am -q "$PATCH"; then git am --abort >/dev/null 2>&1 || true; die "The patch does not apply to this clone (it may already be applied, or be for another version). Nothing was changed."; fi
NEW=$(node -p "require('./package.json').version"); [[ $NEW =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Unexpected version '$NEW' after the patch."
if [[ -n $PATCH && $(basename "$PATCH") =~ postern-([0-9]+\.[0-9]+\.[0-9]+)\.patch$ && ${BASH_REMATCH[1]} != "$NEW" ]]; then
  die "The patch is named ${BASH_REMATCH[1]} but package.json says $NEW after applying it, so a tag would not match.$IND_NL""Nothing is pushed. Undo the local apply with: git reset --hard @{u}"; fi
ui_ok "$C_M$OLD$C_0 → $C_M$NEW$C_0 · $(git log -1 --format=%s | cut -c1-60)"
(( SKIP )) || git --no-pager diff --stat --color="$GIT_COLOR" HEAD~1 | tail -n 8 | sed "s/^ */$IND/"

(( RELEASE )) && TEST=1
if (( TEST )); then
  ui_step "Checking"
  ui_run "Installing packages" npm-ci 40 npm ci --silent --no-audit --no-fund || die "npm ci failed (output above). The patch is applied locally but not pushed: git reset --hard @{u} undoes it."
  ui_run "Running the tests" tests 25 node --test --test-reporter=tap tests/*.test.mjs || again "$UI_LOG" || { failed_tests "$UI_LOG"; die "The tests failed (see above). The patch is applied locally but not pushed: git reset --hard @{u} undoes it."; }
  if (( RELEASE )); then ui_run "Building the app" build 20 npm run build --silent || die "The build failed (output above). Nothing is pushed."; fi
fi

if (( DRY && RELEASE )); then
  ui_info "dry run: $NEW is applied locally only. Undo it afterwards with:  ${C_C}git reset --hard @{u}${C_0}"
  REL=${POSTERN_RELEASE_SCRIPT:-$HERE/release.sh}; [[ -f $REL ]] || die "The release script is missing: $REL"
  exec bash "$REL" --dry-run ${BUMP:+"$BUMP"}
fi
if (( DRY )); then ui_done "Dry run: $NEW applied locally, nothing pushed"; ui_line "Undo with:  ${C_C}git reset --hard @{u}${C_0}"; exit 0; fi
ui_step "Publishing"
ui_run "Pushing main" push 5 git push -q origin main || die "The push failed (output above)."
if (( RELEASE )); then
  REL=${POSTERN_RELEASE_SCRIPT:-$HERE/release.sh}; [[ -f $REL ]] || die "The release script is missing: $REL"
  ui_info "handing over to the release script: it waits for CI and tags only when CI is green"
  exec bash "$REL" ${BUMP:+"$BUMP"}
fi
URL=$(git remote get-url origin)
ui_done "Postern $NEW is pushed (not tagged)"
if [[ $URL == *github.com* ]]; then SLUG=$(echo "$URL" | sed -E 's#.*github.com[:/]##; s#\.git$##')
  ui_line "CI:             ${C_C}https://github.com/$SLUG/actions${C_0}"
fi
ui_line "To release it:  ${C_C}scripts/release.sh --dry-run${C_0}  then  ${C_C}scripts/release.sh${C_0}   (it waits for CI before it tags)"
