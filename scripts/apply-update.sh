#!/usr/bin/env bash
# Apply a Postern patch from Claude, run the checks, push it and tag the release. One command instead of five.
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch            apply, push, tag
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch --test     also run the unit tests first (npm ci, node --test)
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch --no-tag   apply and push, no tag
#   scripts/apply-update.sh ~/Downloads/postern-0.2.9.patch --dry-run  apply and check only: nothing is pushed (undo with: git reset --hard @{u})
# It stops before changing anything if the clone is not on main, has local changes or is not in sync with GitHub.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/ui.sh"
PATCH=""; TEST=0; TAGIT=1; DRY=0
for a in "$@"; do case "$a" in --test) TEST=1 ;; --no-tag) TAGIT=0 ;; --dry-run) DRY=1 ;; -h|--help) sed -n '2,7p' "$0"; exit 0 ;; *) PATCH="$a" ;; esac; done
[[ -n $PATCH && -f $PATCH ]] || die "Give the patch file: scripts/apply-update.sh ~/Downloads/postern-X.Y.Z.patch"
cd "$HERE/.."
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "This is not a git clone."
git remote get-url origin 2>/dev/null | grep -q "postern" || die "This clone's origin is not Postern. Run this from your Postern clone."

OLD=$(node -p "require('./package.json').version" 2>/dev/null || echo "?")
ui_head "Postern update" "$(basename "$PATCH")"
ui_step "Checking the clone"
BR=$(git rev-parse --abbrev-ref HEAD); [[ $BR == main ]] || die "You are on '$BR', not main. Run: git switch main"
[[ -z $(git status --porcelain) ]] || die "There are local changes. Commit or stash them first (git status shows them)."
t0=$SECONDS; ui_run "Fetching GitHub" fetch 5 git fetch -q origin main || die "Could not reach GitHub."
[[ $(git rev-parse HEAD) == $(git rev-parse origin/main) ]] || { ui_run "Pulling" pull 5 git pull --ff-only -q origin main || die "This clone cannot fast-forward to GitHub. Fix that first (git status, git log)."; }
ui_ok "on main · clean · in sync with GitHub · version $C_M$OLD$C_0"

ui_step "Applying the patch"
if ! ui_run "Applying" am 3 git am -q "$PATCH"; then git am --abort >/dev/null 2>&1 || true; die "The patch does not apply to this clone (it may already be applied, or be for another version). Nothing was changed."; fi
NEW=$(node -p "require('./package.json').version"); [[ $NEW =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Unexpected version '$NEW' after the patch."
ui_ok "$C_M$OLD$C_0 → $C_M$NEW$C_0 · $(git log -1 --format=%s | cut -c1-60)"
git --no-pager diff --stat --color="$GIT_COLOR" HEAD~1 | tail -n 8 | sed "s/^ */$IND/"

if (( TEST )); then
  ui_step "Checking"
  ui_run "Installing packages" npm-ci 40 npm ci --silent --no-audit --no-fund || die "npm ci failed (output above). The patch is applied locally but not pushed: git reset --hard @{u} undoes it."
  ui_run "Running the tests" tests 25 node --test tests/ || die "The tests failed (output above). The patch is applied locally but not pushed: git reset --hard @{u} undoes it."
fi

if (( DRY )); then ui_done "Dry run: $NEW applied locally, nothing pushed"; ui_line "Undo with:  ${C_C}git reset --hard @{u}${C_0}"; exit 0; fi
ui_step "Publishing"
ui_run "Pushing main" push 5 git push -q origin main || die "The push failed (output above)."
if (( TAGIT )); then
  git rev-parse -q --verify "refs/tags/v$NEW" >/dev/null && die "The tag v$NEW already exists."
  git tag "v$NEW"; ui_run "Pushing the tag v$NEW" tag 5 git push -q origin "v$NEW" || die "Pushing the tag failed (output above)."
fi
URL=$(git remote get-url origin); WHAT="pushed"; (( TAGIT )) && WHAT="pushed and tagged"
ui_done "Postern $NEW is $WHAT"
if [[ $URL == *github.com* ]]; then SLUG=$(echo "$URL" | sed -E 's#.*github.com[:/]##; s#\.git$##')
  ui_line "Release build:  ${C_C}https://github.com/$SLUG/actions${C_0}"
  (( TAGIT )) && ui_line "Release page:   ${C_C}https://github.com/$SLUG/releases/tag/v$NEW${C_0}"
fi
