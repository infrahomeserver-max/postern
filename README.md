# Postern

A self-hosted desktop workspace that combines a Postman-style **API tester** (REST and SOAP/WSDL) with a FileZilla-style **SFTP client**. It runs on your own machine, keeps your data local and encrypted, and sends no telemetry.

> **Status: early release (0.2).** Expect rough edges while it is young. Formerly called DevHub, so some internal names (`DEVHUB_*` variables, the optional service name) keep the old prefix.

## Highlights

- **API tester:** all HTTP methods (each with its own colour), draggable tabs, collections, environments and `{{variables}}`, auth: Basic, Bearer, API key, JWT (HMAC), Digest, AWS Signature v4, OAuth 1.0 and OAuth 2 (client credentials, password, refresh token), pre-request scripts and `pm.test` tests in a sandbox, collection runner, history, code generation, and import/export of Postman, OpenAPI/Swagger and cURL.
- **SOAP / WSDL:** import a WSDL from a URL, file or paste and get a ready-to-send request for every operation.
- **Share mocks across a network (0.1.0):** a fixed mock port, friendly paths like `gltran/mock/orders`, per-person keys, caller identity, `mock://` addresses between Posterns and a usage page (incoming and outgoing). Guide: [docs/MOCK-SHARING.md](docs/MOCK-SHARING.md).
- **Mock servers:** public per-mock URLs with templated responses, built from a collection, a WSDL, or **an anonymised real sample** (paste a JSON/XML response and get the same structure with fake values, checked for leaks, entirely in the app), plus a built-in **Workday-Mock ERP** (periods, journals, trial balances, FX, fixed assets over REST, reports and SOAP, with optional pagination and simulated errors).
- **SFTP:** site manager, dual-pane local ⇄ remote transfers, queue, resume, remote edit, FileZilla site import, host-key pinning. Sign in with a password, private key, **SSH agent**, or **password + one-time code (2FA)**.
- **Settings:** theme and colours, interface zoom and density, request and history options, network (timeouts, redirects, SSL, proxy, extra CA and client certificates), file-type actions, backup and restore.
- **Private by design:** per-user accounts with isolated data, everything encrypted at rest (AES-256-GCM), no cloud, no telemetry.

## Install

Pick your system and copy the command (every code block has a copy button on the right). Each script downloads the latest release, checks its SHA-256 against `SHA256SUMS`, installs it, and replaces any older copy. Your data is kept.

<table>
<tr><th>Your system</th><th>One-line install</th><th>Or download by hand</th></tr>
<tr><td><b>Ubuntu / Debian</b></td><td>see <a href="#ubuntu--debian">below</a></td><td><a href="https://github.com/infrahomeserver-max/postern/releases/latest">Releases</a>: <code>Postern-&lt;ver&gt;-linux-amd64.deb</code> / <code>-arm64.deb</code></td></tr>
<tr><td><b>Other Linux</b></td><td>see <a href="#other-linux">below</a></td><td><code>Postern-&lt;ver&gt;-linux-x86_64.AppImage</code> / <code>-arm64.AppImage</code></td></tr>
<tr><td><b>macOS</b></td><td>see <a href="#macos">below</a></td><td><code>Postern-&lt;ver&gt;-macos-arm64.dmg</code> (Apple silicon) / <code>-x64.dmg</code> (Intel)</td></tr>
<tr><td><b>Windows 10 / 11</b></td><td>see <a href="#windows">below</a></td><td><code>Postern-Setup-&lt;ver&gt;-windows-x64.exe</code></td></tr>
</table>

### Ubuntu / Debian

```bash
# install or update
curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash
```
```bash
# install and keep it current with "sudo apt update && sudo apt upgrade"
curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash -s -- --apt
```
```bash
# a specific version
curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash -s -- v0.2.5
```
```bash
# start it, and uninstall (your data stays)
postern
sudo apt remove postern
```

### Other Linux

```bash
# install or update (uses the AppImage)
curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash
```

### macOS

```bash
# install or update (puts Postern in /Applications)
curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash
```

Uninstall: drag **Postern** from Applications to the Trash.

### Windows

PowerShell, no administrator needed:

```powershell
# install or update
irm https://github.com/infrahomeserver-max/postern/releases/latest/download/install.ps1 | iex
```
```powershell
# a specific version
& ([scriptblock]::Create((irm https://github.com/infrahomeserver-max/postern/releases/latest/download/install.ps1))) -Tag v0.2.5
```

Uninstall: Settings → Apps → Installed apps → Postern → Uninstall.

### Good to know

- Start from scratch (also deletes your Postern data): add `--purge` on Linux and macOS (`... | bash -s -- --purge`), or `-Purge` on Windows with the second form above.
- Postern can also update itself: **Settings → About & updates → Check for updates** (Debian/Ubuntu `.deb` installs).
- The macOS and Windows builds are **not code-signed**, so the first launch shows a warning (Windows: More info → Run anyway; macOS: see [docs/INSTALL.md](docs/INSTALL.md)). Only the Linux builds have been tested by the maintainers.
- If a command ends with `404`, the release is still being built; wait a few minutes. If the download is very slow, see Troubleshooting in [docs/INSTALL.md](docs/INSTALL.md).
- A smaller "lite" edition that opens in a browser-style window is also published (`postern-lite_….deb`, `postern-<ver>-<os>-<arch>` bundles). Full steps, clean reinstall and uninstalling for every format: **[docs/INSTALL.md](docs/INSTALL.md)**.

## Using it

Start Postern, create a local account (username + password; no email or phone number), and start from **Home**, or open **Requests** (API tester), **Transfer** (SFTP), **Mocks** or **Settings** from the left bar. **Mocks → Workday-Mock ERP → Add to my workspace** is a one-click way to try everything. The complete guide is **[docs/MANUAL.md](docs/MANUAL.md)**.

## Your data

Stored on your computer only: Linux `~/.local/share/postern`, macOS `~/Library/Application Support/Postern`, Windows `%APPDATA%\Postern`. **Back up the whole folder, especially `master.key`**: without it, saved passwords and collections cannot be decrypted, and nobody can recover them for you. Use **Export** in each module for portable backups.

## Security

The desktop app runs its page in a sandboxed window with no Node access, blocks every connection except to its own local engine, protects that engine with a random per-launch token, and offers auto sign-out. Details, limits and how to report a problem: **[SECURITY.md](SECURITY.md)**.

## Run from source

Needs Node.js 22 or newer.

```bash
npm ci
npm run build            # web UI
npm run desktop          # Electron desktop app (needs the dev dependencies)
npm start                # or: the server only, at http://127.0.0.1:3000
npm test                 # unit and integration tests (signing vectors, anonymiser, workday data, auth)
```

Server mode variables (`PORT`, `HOST`, `DEVHUB_DATA`, `DEVHUB_ALLOW_REGISTER=0`, `DEVHUB_BLOCK_PRIVATE=1`, `DEVHUB_MASTER_KEY`, …) and running Postern for a team on an internal network are described in [docs/INTERNAL-NETWORK.md](docs/INTERNAL-NETWORK.md).

Building installers: `npm run dist` (Electron, current OS) or push a `vX.Y.Z` tag to let the Release workflow build every platform; see [packaging/PUBLISHING.md](packaging/PUBLISHING.md).

## Not included yet

SSH terminal, database client, WebSocket/gRPC clients, team sharing / cloud sync, sign-in two-factor for Postern itself, and some auth schemes (Hawk, NTLM, Akamai, browser-based OAuth authorization code).

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md). Licensed under the terms in [LICENSE](LICENSE).
