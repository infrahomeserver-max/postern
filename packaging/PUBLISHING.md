# Publishing Postern

Repository: `infrahomeserver-max/postern` (public). Releases are built by `.github/workflows/release.yml` when a `vX.Y.Z` tag is pushed.

## Release steps
1. Bump `version` in `package.json` (and `package-lock.json`), add a `CHANGELOG.md` entry, run `npm test`.
2. Commit and push `main`; wait for the **CI** workflow to go green.
3. Tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. The **Release** workflow checks the tag matches `package.json`, builds the source tarball, the lite `.deb` files, the lite portable bundles and the desktop installers for Linux, macOS and Windows, then **publish** writes `SHA256SUMS` and attaches everything to the GitHub release. It takes about 6 minutes.
   The Apple silicon Mac files have their own job and are attached afterwards by **add-mac-arm64**, because GitHub often has no free machine for them. If they are missing, `scripts/release.sh --resume` adds them later. *Actions → Test, Apple silicon app built on an Intel Mac* checks whether they could be built on the Intel machine instead.
5. Open Actions → Release and confirm every job is green. If one job fails on an artifact upload timeout, use **Re-run failed jobs** (not a full re-run).
6. Smoke-test: `bash packaging/install.sh vX.Y.Z --purge` (the workflow also attaches it to the release as `install.sh`).

## Re-doing a release (same tag)
Delete the release on the Releases page, then:
```
git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z
git tag vX.Y.Z && git push origin vX.Y.Z
```

## apt repository (optional, one-time setup)
Each release can also publish a signed apt repository on GitHub Pages, so users get updates with `apt upgrade`. It is skipped until the signing key exists, and the release never depends on it.
1. Create a signing key (on your own machine, once): `gpg --quick-gen-key "Postern apt <you@example.com>" ed25519 sign never` (leave the passphrase empty, or set one and store it as the secret `APT_GPG_PASSPHRASE`).
2. Export the private key and store it as the repository secret `APT_GPG_PRIVATE_KEY` (Settings → Secrets and variables → Actions): `gpg --armor --export-secret-keys <KEYID>`. Keep a backup of the key somewhere safe; if it is lost, every user has to re-add the repository with a new key.
3. Push a release tag. The `apt-repo` job builds `packaging/build-apt-repo.sh` output and force-pushes it as a single commit to the `gh-pages` branch.
4. Settings → Pages → Build and deployment: Source "Deploy from a branch", branch `gh-pages`, folder `/ (root)`. The repository is then at `https://<owner>.github.io/postern`.
5. Users run `install.sh --apt` (or add the source by hand, see docs/INSTALL.md).
Only the latest release's packages are kept in the repository. Test locally with `APT_UNSIGNED=1 bash packaging/build-apt-repo.sh <debs-dir> <out-dir>` (needs `dpkg-dev`).

## Notes
- Linux desktop `.deb` files are built by `packaging/build-desktop-deb.sh` from electron-builder's unpacked app folder, replacing electron-builder's own `.deb`, which came out with stray bytes or a damaged xz stream on CI runners. The script verifies the result (archive layout and a full decompression of the file tree) and fails the build if it is bad.
- `npmRebuild` is off: the engine is pure JavaScript, and rebuilding native modules breaks cross-architecture builds.
- Local build for the current OS: `npm run build && npm run dist`. Lite bundles: `NODE_DIST_DIR=<extracted Node folder> bash packaging/build-portable.sh linux x64 dist`; `bash packaging/build-deb.sh`.

Assets per release: desktop app `Postern-<ver>-{linux,macos,windows}-<arch>` (`.deb`, `.AppImage`, `.dmg`, `.zip`, `.exe`); lite `.deb` (amd64, arm64); `postern-<ver>-{linux,macos}-{x64,arm64}.tar.gz` and `-windows-x64.zip` (each bundles Node.js 22 and an installer); `postern-<ver>.tar.gz` (source/server, for `deploy/install.sh --service`); `SHA256SUMS`.
The macOS and Windows installers are unsigned and only the Linux ones have been tested; smoke-test them on real machines before announcing.
