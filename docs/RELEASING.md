# Releasing Postern

Needs git, node and the GitHub CLI signed in (`gh auth login`).

## Every release

```
scripts/apply-update.sh --release --dry-run ~/Downloads/postern-X.Y.Z.patch    # every check, nothing pushed (undo: git reset --hard @{u})
scripts/apply-update.sh --release ~/Downloads/postern-X.Y.Z.patch              # the real one
```

The real one applies the patch, runs the tests and the build, pushes, then `scripts/release.sh` waits for CI on that exact commit and tags `vX.Y.Z` only when CI is green. It then watches the Release workflow until the release is published.

**Who owns the version:** the patch. It already contains `package.json` X.Y.Z and its file name says so; they must match. `release.sh` bumps only when you ask it to (`patch`, `minor`, `major`, `X.Y.Z`), and never together with a patch file.

| Command | What it does |
|---|---|
| `scripts/apply-update.sh FILE` | applies and pushes; never tags |
| `scripts/apply-update.sh --release FILE` | the full release described above |
| `scripts/apply-update.sh --release=minor` | no file: bump `package.json`, commit "Release X.Y.Z", push, wait for CI, tag (also `major`, `patch`, `X.Y.Z`) |
| `scripts/release.sh [--dry-run]` | releases the version already in `package.json` |
| `scripts/release.sh --resume` | the Release workflow failed: reruns it (see below) |

## If it stops

Run the same command again. Each section looks at what is already done (patch applied, commit made, pushed, CI green, tag on GitHub, release published) and skips it.

* **CI failed:** nothing is tagged. Fix it, push, run `scripts/release.sh`.
* **CI never started** (3 minutes) or **is still running after 60 minutes:** the message says so and nothing is tagged. If jobs are "waiting for a runner" it is GitHub being busy: run the script again to keep waiting. Check the Actions page.
* **The Release workflow failed after the tag:** if a step of ours failed (a test, the build), it is not rerun: fix it and release a new patch version. If GitHub itself failed (a cancelled job, no runner), `scripts/release.sh --resume` reruns the failed jobs, at most twice.
* **"The last commit says Release A but package.json says B":** the two must match before a tag is made.
* A tag made by hand that does not match `package.json` is refused by the release workflow. Delete it: `git push origin :refs/tags/vX.Y.Z && git tag -d vX.Y.Z`.
