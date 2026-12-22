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
- [ ] Install the previous version, open Help → Check for updates: Settings → About & updates opens and its card offers the new version with an **Install update** button (a blue dot is on Settings; no separate window).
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
- [ ] Same checks as macOS (sign-up, menu bar, request, Workday-Mock ERP, quit leaves no `postern.exe`/`node.exe`). Help → Check for updates should show the card with **Open download page** (no self-update on Windows/macOS yet).
- [ ] The portable build runs from a folder without installing and leaves its data next to the profile folder only.
- [ ] Windows Defender Firewall must not prompt for inbound access (the engine listens on 127.0.0.1 only; the mock port only opens to the network after you turn on Share on LAN, and then Windows may ask once).
- [ ] Uninstall from Apps & features; data is kept unless you remove it yourself.

## Mock sharing across two machines (0.1.0 and later; needs two computers on one network)
Machine A and machine B, both on the same Wi-Fi or switch, each with its own Postern account.
- [ ] A: Settings → Mock sharing shows "Listening on this computer only, port 18080". From B, `http://<A>:18080/` does not connect.
- [ ] A: create a mock with public path `gltran/mock/orders`, set Visible to My network, then choose My network in Settings → Mock sharing. Test my address is green for the LAN address.
- [ ] B: open `http://<A>:18080/` in a browser: the listing shows the mock. `curl http://<A>:18080/gltran/mock/orders/<route>` returns the mock response. A's mock log shows B's address.
- [ ] A: add a key labelled `b-team`, tick "require key". From B without the key: 401. With `-H "X-Mock-Key: ..."`: 200 and A's log shows `b-team`.
- [ ] B: add A by address (Settings → Mock sharing → Other Posterns). Mocks → On the network lists A's mock. A request to `mock://gltran/mock/orders/<route>` works and A's log shows B's username.
- [ ] Turn on Announce on A and "Find other Posterns" on B: A appears within about 30 seconds, without typing an address. (macOS and Windows: allow the firewall prompt. Skip on a network that blocks multicast and note it.)
- [ ] A: choose This computer only. B can no longer connect; A's own `http://127.0.0.1:18080/...` still works.
- [ ] A: tick Record device address (MAC): B's next call shows B's hardware address in the mock log (same Wi-Fi/switch only; macOS and Windows are untested).
- [ ] A: set the mock port to one that is in use: Save shows "port in use" and the old port keeps working.
- [ ] A: the chip in the status bar changes with the mode (grey this computer only, blue LAN, red INTERNET); the red bar and the window title appear only in Internet mode; after B calls, the chip shows "· 1 call" and its tooltip names B.
- [ ] A: choose Internet for 1 hour: red bar with the end time; quit and reopen Postern: it comes back in My network. A desktop notification appeared when internet access started (macOS and Windows: check the notification really shows).
- [ ] A: in Settings → Mock sharing, **Detect** fills in the internet address; edit the port and the link updates; every **Copy** button really puts text on the clipboard (paste it somewhere) in the desktop app on Linux, macOS and Windows.
- [ ] A: with Internet on, a keyed mock shows its Internet address; **Copy share note** pastes a message with the addresses and no key.
- [ ] Home: a fresh start opens on Home; the logo returns to it; Settings → Interface → "When Postern starts" works; the mock server switch on Home matches Settings.
- [ ] Off: choose Off; `curl http://<A>:18080/` is refused; the chip says "Mock server: off"; a restart keeps it off; turning it back on works.
- [ ] Updates (installed .deb, Ubuntu): from the *previous* release, check for updates: progress shows in About and the status bar; Postern explains the password prompt first. From 0.1.4 onward the system prompt should read "Postern needs your permission to install an update" (not a long apt-get command); cancelling it shows "nothing was installed".
- [ ] Settings → Usage on A shows B's calls under Incoming; on B the calls to A under Outgoing.

## Record the result
Note the OS version and build number you tested in the release notes ("tested on macOS 15 arm64, Windows 11 23H2").

- [ ] After a release, download the `.deb` and run `dpkg-deb -c Postern-*-linux-amd64.deb | grep -E "postern-update|polkit"`: both the helper and its `.policy` must be listed (the packaging script checks this too).
