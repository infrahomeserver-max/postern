# Release checklist

Run through this before announcing a release. The Linux desktop build is tested in CI (the Electron shell security suite) and by hand; the macOS and Windows installers are **unsigned and only built, never launched, in CI**, so they need a human on a real machine.

## Before tagging
- [ ] `npm audit` reports 0 vulnerabilities, `npm test` passes, `npm run build` succeeds.
- [ ] CHANGELOG has an entry for the version, `package.json` has the same version.
- [ ] `main` is green in the CI, Security audit and Dependabot checks.

## After the Release workflow turns green
- [ ] The release page has: `Postern-<ver>-linux-{amd64,arm64}.deb`, `.AppImage`, macOS `.dmg`/`.zip`, Windows `.exe`/portable, lite bundles, `SHA256SUMS`, `install.sh`.
- [ ] `verify-release` is green. If the apt repository is enabled, `apt-repo` is green too.
- [ ] Ubuntu: `curl -fsSL .../install.sh | bash -s -- --purge` installs, the progress bar behaves, `postern` starts, sign-up works.

## In-app update (Ubuntu, needs the previous release installed from its .deb)
- [ ] Install the previous version, open Help → Check for updates: the dialog offers the new version with an **Install update** button.
- [ ] Choose Install update: the system password prompt appears, the package installs, Postern restarts on the new version (Help → About shows it) and your data is still there.
- [ ] Cancel the password prompt once: the dialog says nothing was installed and shows the `sudo apt install` command; the app keeps working.
- [ ] Settings → About & updates → Check for updates says you are on the latest version afterwards.

## macOS (Apple silicon and Intel if you have both)
- [ ] Open the `.dmg`, drag Postern to Applications. First launch: right-click → Open (the app is unsigned, Gatekeeper will warn). If macOS says it is damaged: `xattr -dr com.apple.quarantine /Applications/Postern.app`.
- [ ] The app opens to the sign-in page; create an account; the menu bar shows File / Edit / View / Security / Window / Help; Sign out is disabled before sign-in and enabled after.
- [ ] Send a request to `https://httpbin.org/get`; open Mocks → "Workday-Mock ERP" → add to workspace → send one of its requests.
- [ ] Quit with Cmd+Q: no `postern`/node process is left running (Activity Monitor).
- [ ] Settings → Network → "Local server and mocks": set a fixed port, apply and restart; the app comes back on that port.

## Windows 10/11
- [ ] Run the installer `.exe` (SmartScreen: More info → Run anyway). Start menu entry appears; the app opens to sign-in.
- [ ] Same checks as macOS (sign-up, menu bar, request, Workday-Mock ERP, quit leaves no `postern.exe`/`node.exe`). Help → Check for updates should open the download page (no self-update on Windows/macOS yet).
- [ ] The portable build runs from a folder without installing and leaves its data next to the profile folder only.
- [ ] Windows Defender Firewall must not prompt for inbound access (the engine listens on 127.0.0.1 only).
- [ ] Uninstall from Apps & features; data is kept unless you remove it yourself.

## Record the result
Note the OS version and build number you tested in the release notes ("tested on macOS 15 arm64, Windows 11 23H2").
