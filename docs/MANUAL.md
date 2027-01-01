# Postern user manual

Version 0.0.3. This guide covers the desktop app; the lite edition is identical apart from the window.

## Contents
1. [First start and accounts](#1-first-start-and-accounts)
2. [The workspace](#2-the-workspace)
3. [API Tester](#3-api-tester)
4. [SOAP / WSDL](#4-soap--wsdl)
5. [Mock Servers and the sample ERP](#5-mock-servers-and-the-sample-workday-style-erp)
6. [SFTP Client](#6-sftp-client)
7. [Settings](#7-settings)
8. [Security, privacy and backups](#8-security-privacy-and-backups)
9. [Keyboard shortcuts and menus](#9-keyboard-shortcuts-and-menus)
10. [Troubleshooting](#10-troubleshooting)

## 1. First start and accounts
On first launch choose **Create account** and enter a username and password (at least 8 characters; a long passphrase is best). There is no email or phone number: accounts live only on this computer.

- Several people can have separate accounts on the same install; each account's data is isolated and encrypted with its own key.
- **Passwords cannot be recovered.** Keep a backup of the data folder (section 8).
- **Recovery code:** shown once when you make the account. Keep it somewhere other than this computer. Settings → Account & security makes a new one (for an account made before 0.2.43, make one now).
- **Forgot password:** choose *Forgot password?* on the sign-in page and type your username, a code and a new password. The code is your recovery code, a one-time code from the first account on this server (Settings → Account & security → *One-time code…*, valid for 15 minutes), or one you make on the computer itself: `postern --reset-password <username>` for an installed Postern, `npm run reset-password -- <username>` in a source folder, with the same data folder settings as the server. Your data is encrypted with the key file and not with the password, so nothing is lost. All open sessions of the account end.
- Change your password in **Settings → Account**. Sign out from the menu (File → Sign out now, Ctrl/Cmd+L).

## 2. The workspace
Postern has a built-in **Guide** (Help → Guide, F1 in the desktop app, the Guide button in the bar, or on Home): searchable help pages, short walkthroughs with "Show me" buttons, and the welcome tour, which opens once on first start and can be replayed from the Guide. The tour and the walkthroughs dim the screen and ring the real button each step is about.

Postern opens on **Home**: tiles for every part, a switch for the mock server, quick actions and your recent requests. The Postern logo (and Ctrl/⌘+Shift+H) takes you back to it (it is highlighted while you are there); Settings → Interface → *When Postern starts* can reopen the page you were on instead. The bar on the left switches between **Requests** (API tester), **Transfer** (SFTP), **Mocks** and **Settings**. Each opens as its own area with its own tabs; the bottom bar shows the version and connection state.

## 3. API Tester
**Sending a request.** Click **+ → REST request**, choose the method, enter the URL, press **Send** (Ctrl/Cmd+Enter). The response shows status, time, size, headers, body (pretty-printed, raw, or preview) and test results.

**Request tabs**
- *Params / Headers:* key-value tables with an on/off checkbox per row.
- *Auth:* each type shows a short description in the tab.
  - **Basic**, **Bearer token**, **API key** (header or query).
  - **JWT bearer (HMAC):** builds an HS256/384/512 token from your secret and JSON payload on every send, optionally adding `iat` and `exp`.
  - **Digest:** Postern sends the request, reads the server's 401 challenge and retries with the hashed answer.
  - **AWS Signature v4:** signs with access key, secret key, optional session token, region and service.
  - **OAuth 1.0** (HMAC-SHA1, SHA256 or PLAINTEXT, signed on the engine).
  - **OAuth 2.0:** client-credentials, password and refresh-token grants, with credentials in the body or as a Basic header. Browser-based grants (authorization code, implicit) are not supported yet.
  Not available yet: Hawk, NTLM, Akamai EdgeGrid and other less common schemes.
- *Body:* raw (JSON, XML, HTML, text), form URL-encoded, form-data with files, GraphQL, or a binary file.
- *Scripts / Tests:* a pre-request script and script tests (`pm.test`, `pm.expect`, `pm.response`, `pm.environment`). Scripts run in an isolated sandbox with no network or storage access.
- *Settings:* per-request timeout, redirects, SSL verification, proxy. "Default" follows **Settings → Network**.

**Tabs** can be dragged to reorder them, closed with the ✕ or a middle-click, and scroll when there are many. Closing the last tab shows an empty screen with a **New request** button. The **environment menu and Manage** sit at the right end of the tab bar: pick the active environment there, or click **Manage** to edit its variables in a tab. In the left panel, the up/down arrows next to the search box collapse every folder at once. Key-value tables (params, headers, form) have a placeholder row at the end; untick a row to disable it or use ✕ to remove it. Response status colours: 2xx green, 3xx blue, 4xx red, 5xx solid red; the response bar has **Save as example** and **Clear**.

**Collections** group requests in folders. Right-click a collection to rename, run, or export it. **Run collection** executes the requests in order for a chosen number of iterations with an optional delay and shows a pass/fail report.

**Environments and variables.** Create environments (e.g. Dev, Prod) under the Environments tab and use `{{name}}` in URLs, headers and bodies. Mark values as secret to mask them. Dynamic values: `{{$guid}}`, `{{$timestamp}}`, `{{$randomName}}`. Scripts can set variables with `pm.environment.set`.

**History** lists recently sent requests; click one to reopen it.

**Code generation** (the `</>` button) produces cURL, JavaScript fetch or Python for the current request.

**Keep a value from one answer for the next request.** Example: sign in once, then use the token everywhere.

1. *Environments → New environment*, name it `Dev`. Add `baseUrl`, `user`, `password` and an empty `token`. Click the lock on `password` and `token`.
2. Choose *Dev* at the top right.
3. In the *Login* request (`{{baseUrl}}/login`), open *Tests*:
   ```js
   pm.test('login works', () => pm.response.to.have.status(200));
   const body = pm.response.json();
   pm.environment.set('token', body.access_token);
   ```
4. In the other requests: *Auth → Bearer token*, and `{{token}}`.
5. Send *Login*, then the others. *Tests* runs after the answer, *Pre-request* before sending.

For another server, duplicate the environment, change the values and switch at the top right.

**Import / Export.** Import (⇅ above the list, paste or drop a file): v2.x collection and environment files, SOAP test projects (XML), WSDL, OpenAPI 3 / Swagger and cURL. A collection's own sign-in and scripts are put on each request inside; its variables become an environment with the same name. Test suites of a SOAP project and files that a request sends do not come along; Postern says so. Export (… on a collection): collection file (v2.1), OpenAPI 3, or a SOAP test project. Passwords are written only when they are a `{{variable}}`.

**Move, duplicate, run.** The … button and a right-click on a row open the same menu. ▶ opens a request and sends it, or runs a whole collection.

**Back to mock.** When a request calls one of your mocks, the button with the arrow and the ghost after *Save* opens that route in Mocks.

## 4. SOAP / WSDL
**+ → Import WSDL**, then give a URL, choose a file or paste XML. Postern follows `wsdl:import` and `xsd:import`, and creates a collection with one ready-to-send request per operation with a sample envelope. Fill in the values, set SOAP version/action if needed, and Send. Authentication options (Basic, Bearer, WS-Security UsernameToken) are in the Auth tab. SOAP faults are shown clearly.

## 5. Mock Servers and the sample Workday-style ERP
In the **Mocks** screen a picker in the header switches between your mocks, the sample ERP and *On the network*, and the **New** menu offers Blank, From a collection, From a WSDL and From a sample. **New → Blank mock** creates a public URL `http://127.0.0.1:<port>/mock/<random-id>`. Add routes (method + path with `:params` and `*`), set status, headers, delay and a body template (`{{params.id}}`, `{{query.q}}`, `{{body.x}}`, `{{$guid}}`). Mocks answer without sign-in, so they can be called from other tools on the same machine.

**Workday-Mock ERP** is a fake finance system with deterministic synthetic data (4 companies, accounts, periods FY2024–26, journals, trial balances, FX rates, fixed assets). It is served over REST, report-as-a-service (JSON/CSV/XML) and SOAP with a WSDL.
1. Open Mock Servers → **Workday-Mock ERP**.
2. Click **Add to my workspace**. A collection (REST + SOAP) and an environment (base URL, client id/secret) appear in API Tester.
3. Send the OAuth token request if you want a Bearer token (Basic auth also works), then any extractor. Use `limit` / `offset` / `page` for **optional pagination**, `rows` to change volume, and `simulate=401|403|404|429|500|503|timeout` and `latency` to rehearse error handling.

Never put real data into the sample; it is for testing extractors and integrations.

**From a sample (anonymised).** To mock a system whose data is confidential, use **Mocks → From a sample (anonymised)…**: paste or choose a real JSON or XML/SOAP response, optionally list field names to keep as-is (harmless codes such as `status`), and choose how many list items to keep (default 3). You get the same structure with fake values: names, e-mails, ids, amounts, dates, phone numbers and URLs are replaced, formats are kept, and the same real value always maps to the same fake one so references between records still line up. Everything runs inside the app: the sample is not stored or sent anywhere. A leak check searches the result for every original value and blocks creation if any survived. Field and tag names are kept as structure; rename them if a name itself is confidential. You can add the result as a route to the open mock or create a new mock. In the preview, search with the box on top, **Expand** the window, and use **Compare with sample** to see your sample and the mock side by side (changed lines are highlighted). *Max items per list* cuts long lists; *Keep* takes field names or exact values (for example `USD, WID`); the route's number is the HTTP status the mock returns (200 = OK). XML attributes such as `type` and `version` are always kept. **Start from a known system** fills the box with a realistic response for Workday, SAP S/4HANA, NetSuite, Oracle Fusion, Oracle E-Business Suite, Salesforce, Dynamics 365, ServiceNow and more (values are fictional; tick "use values exactly as shown" or untick for fresh ones). The preview has **Copy** and **Select** buttons for both the sample and the mock.

**What each field becomes.** The review lists every field of the sample with the place it sits in (*Company › WID*), its attributes too. For each one choose what it becomes and how often it comes back: *Random*, *As in the sample*, *Never (unique)*, *Same in all*, or *After N* different records. *As in the sample* follows the records of your sample and starts again after the last one: a sample with 1, 2, 3, 4 gives 1, 2, 3, 4, 1, 2, 3 for seven records. Made-up values follow the same pattern with other values. *Set all to…* changes every field at once, or only the ones the search box shows; *Reset* puts every field back to automatic. *Keep as is* gives the real values of the sample, so keep only what may be shown. Its repeats are *As in the sample*, *Each value once* (1, 1, 2, 3 becomes 1, 2, 3, 1, 2, 3; offered when the sample has a value twice), *Random from the sample*, or *Same in all*. Of a long sample the first 200 records are used, fewer when the values are long; the window then says how many. *JSON* shows the same rules as text: change it, copy it, or paste the rules of a similar sample. It holds names, never values.

After the mock is made, **Field rules** above the response body shows the same list, read from the body itself, so it also works for bodies you typed. Every change can be undone. *Checks for real responses* is the second tab.

**Echo.** *Echo the request* is a switch for testing: while it is on, the route answers with the request it got, and the list on the left says *echo*. Your own body is kept.

**Two routes with one address.** Only the upper one answers. Postern warns before it adds such a route, and in the route itself.

**From a real API (recording).** **Mocks → + → Real API, by recording it…** Type the part of the address that all your calls share, for example `https://api.example.com/v1`, and press *Start recording*. Then make your calls: from **Requests** as always (every call to that address is recorded), or from your own program by using the address on the page (`http://127.0.0.1:<port>/mock/rec/<random>`) instead of the real one; Postern passes each call on and hands the real answer back. The calls reach the real system, so a call that creates or deletes something really does that. A red *Recording* sign stays in the status bar on every screen.

*Stop and review* shows one route for each address. `/orders/17` and `/orders/18` become `/orders/:orderId` with an example each, chosen by the id; other differences in the query or the JSON/XML body become conditions of the examples in the same way. When the very same call got different answers, the later ones are kept as examples you choose by hand. *Swap real values for made-up ones* is on at first: the same value changes the same way everywhere, so an id from a list still finds its record. Links to the real API inside the answers can point at the mock instead (`{{mock.url}}`). Save as a new mock, or add to one you have (a route for the same address is replaced).

Passwords, tokens, keys and cookies are left out while recording: from the headers, the address and the answers (fields such as `access_token` or `password` hold `mock-access_token` instead). Other personal data in the answers is only replaced by the swap, so look through the routes before you share the mock. A recording is kept in memory only: it is gone when Postern closes, stops by itself after an hour without calls, and holds up to 1,000 different calls and 20 MB (5 MB for one answer). Pictures and other files are not kept. Programs that sign the address of a call (AWS signatures, OAuth 1) must be recorded through Requests.

**How mocks run.** A mock is a set of routes stored in your database and answered by the same running app; nothing extra runs and an idle mock uses no resources. Mocks work only while Postern is open (desktop: they stop when the app closes). Their URLs need no sign-in and are protected only by the random id in the URL (optionally add a key with *Require key*), so do not share a mock URL you would not share publicly.

**Editing a route.** *Insert placeholder* above the body lists every placeholder with an example and puts it where the cursor is. After you delete a route or mock, or replace a body, *Undo* is offered for ten seconds. Routes are tried from top to bottom: a triangle marks a route that never answers because one above it takes all its calls. `{{$date 2026-01-01 2026-12-31 rule=lastwork from=start to=end}}` uses the caller's `?start=…&end=…` as the range when they are sent; a range of more than ten years keeps to the dates in the placeholder.

**Two windows and lost connections.** Everything is saved by itself. If another window changed the same mock, collection or environment, both changes are kept, and Postern asks only when the same thing was changed twice. While the server does not answer, the open window keeps your changes and saves them later; do not close it before it says *Saved*.

### Sharing mocks on your network (0.1.0)
Mocks have two kinds of address. The classic one, `http://127.0.0.1:<app port>/mock/<id>`, only works on this computer and changes when the app port does. The shared one uses the **mock port** (Settings → Mock sharing, default 18080), which stays put.

1. **Pick a public path and system** in the mock editor (for example `acme/mock/orders`, system `Workday`) and tick **Share this mock**.
2. **Choose who can connect** with the four buttons under Settings → Mock sharing (also shown in the mock editor and on Home): *Off* (the mock server stops and the port closes), *This computer only*, *Local network* or *Internet*. They apply at once. Optionally list the networks you allow (one per line, such as `192.168.1.0/24`) and Save. In *Local network* mode other computers can call `http://<this-machine>:18080/acme/mock/orders/...`. **Test my address** checks each address of this computer. If other computers cannot connect, the firewall is the usual cause (Ubuntu: `sudo ufw allow 18080/tcp`; Windows asks the first time; macOS under System Settings → Network → Firewall).
3. **Keys.** Open *Keys* on the mock to add one key per person or team; send it as the `X-Mock-Key` header (or `?mockKey=`). The log then shows the label of whoever called. Without keys a caller can say who they are with the `X-Mock-Caller` header, but that is only a label.
4. **From Postern:** use `mock://acme/mock/orders/journals` as the URL. Postern looks on this machine first, then on the other Posterns it knows. If two machines have the same path, use `mock://priya-mac@acme/mock/orders/journals`.
5. **Finding others.** Settings → Mock sharing → *Other Posterns*: add an address such as `http://192.168.1.20:18080`, or turn on *Announce* and *Find other Posterns automatically* (needs multicast; many Wi-Fi guest networks block it). Mocks → *On the network* lists everything they share, and the root of the mock port shows a listing page for browsers.
6. **Internet access** is off by default and is a different level of risk: when on, only mocks that require a key answer public addresses, and you still have to forward the port on your router yourself. Put a reverse proxy with HTTPS in front if you do this and list it under *Trusted proxies*.
7. **Sharing over the internet.** Settings → Mock sharing → *Internet address* holds the address and port people outside use. *Detect* fills in your public IP when you click it (one lookup through api.ipify.org); you can edit it. With Internet on, a keyed mock shows its internet address with a Copy button, and *Copy share note* copies a message you can send (the key is never included). Your router must forward the port: see the guide, section 12.
8. **Usage** (Settings → Usage) shows incoming calls per mock and caller, and the calls Postern itself made per host, with sizes. Only counts are kept.

Only the first account created on a machine can change these machine-wide settings. The status bar chip, the red bar and the mock markers show what is reachable at any time, and internet access switches itself off after the time you choose. The full guide, including how to create a mock, is in [MOCK-SHARING.md](MOCK-SHARING.md).

## 6. SFTP Client
**Connect.** Use *Quick connect* (host, port, user, secret) or save a **Site** with + (double-click a site to connect, one click shows its tab when it is connected). The pencil on a row, or a right-click, opens the site form.

**Folders.** Every site is in a folder; one without a folder of its own is in *General*. Drag a site onto a folder, or right-click it → *Move to*. A right-click on a folder has *New site here*, rename, icon and delete (it asks whether the sites move to General or go too). Mocks work the same way.

**Signing in.** Authentication types:
- **Password**
- **Private key** (paste the key; add a passphrase if it has one)
- **SSH agent:** uses keys loaded in your running agent (`ssh-agent`, Pageant, or the Windows OpenSSH agent). Postern stores no secret. Start the agent and `ssh-add` your key first.
- **Password + verification code (keyboard-interactive):** for servers that ask for a one-time code. Postern asks for the code on each connection unless you untick *Ask for a one-time code*.

**Host keys.** The server's key is pinned on the first connection (a *Host key pinned* badge appears on the site). If it later changes, the connection is blocked with a warning; accept the new key only if you know the server was rebuilt.

**Transfers.** Pick a layout in the bar above the panes: Local + Server, Server + Server (two views of one server) or Server only, side by side or top / bottom. Drag files between panes, or double-click a file to copy it to the other pane. The desktop app shows your home folder as Local; a server install needs `DEVHUB_LOCAL_ROOT`. CSV/TSV open in a spreadsheet editor, Excel files open read-only. Per-file-type double-click actions are in Settings → File transfer.

**Import:** the upload icon in the Site Manager imports the site list of other transfer tools (XML: SFTP, FTP and FTPS, with their folders) or a Postern JSON file. A site that signs in with a key file needs the file loaded again. *Export* writes either kind, without passwords and keys.

**Panels.** The arrow on a bar minimizes the panel, the corner icon (or a double-click on the bar) fills the page with it, and the edge between two panels can be dragged. This works for the connection log, both panes, *Folders*, *Files* and *Transfers*, and is remembered.

**Columns and time zone.** Right-click the headings of a file list. *Modified* is the last change of the content, *Accessed* the last time it was read (many systems update this rarely), *Changed* the last change of content, name, rights or owner, *Created* is known for this computer only. *Show times in* switches the server's files between this computer's zone, the server's own zone and UTC; the local pane always shows this computer's time, or UTC. SFTP itself reports neither *Changed* nor the time zone, so Postern runs a small read-only command (`find` or `stat`, and `date`) over the same connection, and only when you choose one of them. A server that allows file transfer only refuses it, and Postern says so. FTP servers report neither.

**Open with** (desktop app). Right-click a file: the default app, apps that open this kind of file, or *Choose an app…*. A file from a server is opened as a private copy; each time you save it there, Postern asks whether to upload it, and warns when the file on the server was changed meanwhile. The copies are removed when you disconnect or close Postern. Programs and scripts are never started; choose an editor for them. Up to 200 MB. Settings → Interface → *File transfer* can make this the double-click action.

**The queue.** *Pause* stops in the middle of a file and *Continue* goes on from there. When the connection is lost, Postern connects again by itself for about five minutes and goes on where it stopped (*Try now* skips the wait); after that the transfer is marked as failed and *Retry* goes on later, up to three hours after it failed. A server that asks for a one-time code has to be connected again by you. In a folder, a refused file does not stop the rest: *Show reasons* lists what failed, and *Retry* sends only that. *Cancel* and *Clear finished* remove half files. If Postern is closed, the queue is gone.

**Compare** shows what is different between the two open folders. Files of the same size count as the same, unless *Compare the content too* is on (it reads both sides). Tick files and copy them to either side. Nothing is ever deleted by it.

**Filter and speed limit** are in the bar above the panes and in Settings → File transfer. The filter counts for what is inside a folder (`*.tmp`, `node_modules/`, or only `*.csv`); a single file you pick always goes. The limit is for all transfers of your account together.

**Tuning** (timeouts, retries, parallel transfers, chunk size) is in **Settings → Network**.

## 7. Settings
*Interface → Window bar* (desktop app on Linux and Windows) chooses who draws the strip with the menu: Postern in your theme colours, or the system. Choose *System* if the window buttons are missing or in the wrong place.

Settings opens on *About & updates*. Links that lead to one section, such as the sharing sign in the status bar, open that section.

A menu on the left, grouped under Look and feel, Working, Data, Account and Help, switches sections:
- **Appearance:** light/dark, theme colour, selection tint, text contrast, button style.
- **Interface:** zoom (80–150 %), comfortable or compact density, reduced animations.
- **Requests & history:** warn before closing a tab with unsaved changes, wrap long lines in responses, keep or clear request history. (Timeouts and proxy are under Network.)
- **Network** (five tabs): **Requests** (timeout, follow redirects, verify SSL, maximum response size, User-Agent; individual requests can override), **Proxy** (none / system / custom with credentials and a bypass list), **Certificates** (extra CA certificate in PEM; client certificate and key for mutual TLS), **SFTP** (connect timeout, keep-alive, retries, transfer tuning) and **Local server** (fixed port, desktop app).
- **File types:** the default action for each file type in SFTP (transfer, edit, preview, ask).
- **Backup & restore:** Postern copies everything once a day into the `backups` folder of its data folder (encrypted, the last 7 are kept) and each account can go back to its own items. You can also download one JSON file with your requests, environments, transfer sites, mocks and settings. Passwords, keys and tokens are left out, or, if you include them, the whole file is encrypted with a password (scrypt and AES-256-GCM).
- **Account & security:** shows who is signed in, changes your password (current + new, at least 8 characters; every password box has an eye button to show what you typed), sets **Auto sign-out** (desktop app) and summarises how your data is protected.
- **Shortcuts**, and **About & updates**: version, **Check for updates**, an option to check automatically when Postern starts (at most once a day, only contacts github.com), and where your data is stored.

The light/dark theme is set here, under Appearance (it is not in the account menu or the menu bar).

Interface and request preferences are stored per browser/profile, not in your account. In the desktop app **Settings → Account & security → Auto sign-out** signs you out after 5, 15, 30 or 60 idle minutes, and always when the screen locks or the computer sleeps (when enabled). **File → Open data folder** reveals your data.

## 8. Security, privacy and backups
- Everything is stored locally and encrypted at rest. Nothing is sent anywhere by Postern itself; it only contacts the servers you ask it to.
- The app window can talk only to its own local engine, which accepts only the window. See [SECURITY.md](../SECURITY.md).
- **Backups:** quit Postern, copy the entire data folder (see [INSTALL.md](INSTALL.md)), keeping `master.key` with the database. To restore, quit Postern and copy the folder back. Use **Settings → Backup & restore** for a portable JSON copy of collections, environments and site definitions (without secrets).
- Enable full-disk encryption on laptops; the key file is protected by file permissions only.
- Treat imported collections and scripts from others as untrusted.

## 9. Keyboard shortcuts and menus
| Action | Shortcut |
|---|---|
| Send request | Ctrl/Cmd+Enter |
| Save request to a collection | Ctrl/Cmd+S |
| New request tab | Ctrl/Cmd+T |
| Close a tab | middle-click, or ✕ |
| Sign out now | Ctrl/Cmd+L |
| Reload | Ctrl/Cmd+R |
| Zoom in / out / reset | Ctrl/Cmd + `+` / `-` / `0` |
| Full screen | F11 (Ctrl+Cmd+F on macOS) |

The menu bar is only shown while you are signed in. Menus: **File** (new tab, close tab, Settings, open data folder, sign out, quit), **Edit**, **View** (modules, side panel, URL bar, zoom, full screen, reload), **Window**, **Help** (shortcuts, manual, check for updates, About with a Copy details button). Release notes are offered in the update dialog.

**Updating from the app:** Help → Check for updates (or Settings → About & updates) tells you when a newer version exists. On Ubuntu/Debian installs from the `.deb`, **Install update** downloads the package from GitHub, checks it against the published SHA-256, asks for your password through the system prompt and installs it with apt, then restarts Postern; your data is kept. On other installs the button opens the download page.

**While an update installs** the progress is shown inside Postern (Settings → About & updates and the status bar): downloading with a percentage, checking the download, then waiting for your password. Before the system asks for it, Postern explains what the prompt is. The prompt is from your system, not from Postern; it asks for the administrator password so the package manager can install the update, and Postern never sees it. From version 0.1.4 on, the package ships a small helper and a system policy, so the prompt reads "Postern needs your permission to install an update"; the first update *to* 0.1.4 still shows the older, longer text, because the helper is only installed with it.

## 10. Troubleshooting
- **Request fails with a certificate error:** add the CA in Settings → Network, or turn off *Verify SSL* for that request only.
- **Calls to an internal host fail:** set the proxy mode or bypass list; see [INTERNAL-NETWORK.md](INTERNAL-NETWORK.md).
- **SFTP "No SSH agent found":** start `ssh-agent`, run `ssh-add`, then restart Postern from the same terminal session so it sees `SSH_AUTH_SOCK`.
- **SFTP "authentication failed" with a code:** codes expire quickly; enter a fresh one.
- **App will not start:** see the troubleshooting list in [INSTALL.md](INSTALL.md) and read `postern.log`.

## 11. Mocks over several calls

### Memory

Open a route that answers with JSON and switch on *Memory, Remember records*. The route then takes these calls, whatever its own method is:

| Call | What happens |
|---|---|
| `GET /customers` | The list, inside the same wrapper as your body, with your paging. `?city=Pune` keeps the records with that value |
| `POST /customers` | Creates a record. Answers 201 with the record, its new id, and its address in `Location` |
| `GET /customers/7` | One record, or 404 |
| `PUT /customers/7` | Replaces it |
| `PATCH /customers/7` | Changes only the fields that are sent |
| `DELETE /customers/7` | Removes it, answers 204 |

- It starts with the records of the route's body (made up once), or with nothing.
- The id field is found by itself: `id`, or the first field that ends in id. You can also type its name. New ids look like the ones already there: 13 after 12, `C-0013` after `C-0012`, a GUID beside GUIDs.
- A route for an exact address, such as `/customers/export`, keeps answering beside it. Examples with a condition, and examples a caller asks for by name, come first.
- Up to 5,000 records or 20 MB for each route. The memory is empty again after *Start over*, after closing Postern, and after changing the body, the paging or the memory settings.
- Not for XML routes. Request filters do not change what is remembered.

### Answers in sequence

*Example responses, Answer in sequence*: choose which answer comes for how many calls, and what happens after the last step. A call that names an example (`?mockExample=`) or meets a condition does not count. Browsers repeat a dropped call once by themselves, so one click can use up two steps.

### Simulated faults

*Fault* beside *Delay*, for the route or for one of its examples. *Add faults* makes four examples at once.

| Fault | What the caller sees |
|---|---|
| Connection dropped | The connection closes, no answer |
| Cut off half way | Half of the answer, then the connection closes |
| Very slow | The answer comes in small pieces over 10 seconds |
| Never answers | Nothing. The connection closes after 2 minutes |
| Not a valid answer | Something that is not HTTP |

### HTTPS

*Settings, Mock sharing, HTTPS*. The same mocks then also answer at `https://localhost:18443/…`, for the same callers as over http, and only while the mock server is on. Postern makes a certificate for this computer's names and addresses. Its own requests trust it; other programs must be told once, for example `curl --cacert postern-mocks.crt …`. *Make a new one* after your network address changed. *Use my own* takes a certificate and key in PEM form. The private key stays in the data folder.

### The WSDL of a SOAP mock

A mock made from a WSDL gives it back at the mock's address with `?wsdl`, with the mock's own address in it, so a client can be pointed straight at the mock. Not when the WSDL loads other files.

### History

… on a mock, *History…*: the last 20 versions, when each was replaced and what was changed after it. A version is kept for each round of editing (two minutes without a change end a round) and whenever routes are deleted. *Restore* brings one back; the version it replaces is kept too. The address, access keys and sharing stay as they are now. Deleting a mock deletes its history.

### Request log length, and paging of new mocks

*Settings, Mock sharing, Mocks*. The log keeps the last 100 calls of each mock, or 250, 500 or 1,000. All mocks together keep at most 30,000; the mock that was called longest ago loses its log first. *Find in the log* looks at the method, address, status, caller and body. *Total records* and *Records per page in a new mock* are what a mock from a sample, or a route where you switch on paging, starts with.

## 12. In the terminal

Export a collection (right-click, Export) and, if you use one, its environment. Then:

```
postern run my.collection.json --env test.environment.json
postern run my.collection.json --var token=abc --folder Orders --junit report.xml
```

It sends every request in order, runs its scripts, tests and SOAP checks, and ends with 0 when all passed, 1 when something failed and 2 when it could not start. A request without tests fails when its status is 400 or more. `postern help` lists all options.

```
postern mock postern-mocks.json --port 18080
```

answers with exported mocks until Ctrl+C.

- It never opens your Postern data and works while Postern is open.
- Scripts run shut in, without files, network or other programs.
- An exported file holds basic, bearer, API key and OAuth 1 values as typed. Secrets of the other sign-in kinds are left out. Use `{{variables}}` and give the values with `--var`.
- On Windows the installed app may not print into the terminal window. Use `--json` or `--junit` there.
- As root on Linux, add `--no-sandbox` before `run`.

## 13. Saved cookies

Off by default. Switch on *Keep cookies between requests* in Settings, Network, or in the *Cookies* tab of a response. A cookie then goes along to the site that set it, also through redirects, and to no other. A cookie you type in *Headers* wins over a saved one. One request can differ: its *Settings, Keep cookies*. *Saved cookies* lists them by site, shows a value when you click it, and deletes them. They are stored encrypted and are not in a backup.

## 14. WebSocket

`+` in the request tabs, *WebSocket*. Enter a `ws://` or `wss://` address, press *Connect*, write a message, press *Send message* (Ctrl+Enter). Below you see what was sent and received; click a message to open it. Params, headers, basic, bearer, API key and OAuth 2.0 sign-in work as in other requests, subprotocols are under *Settings*. The connection stays open when you go to another tab. It ends when you close the tab, and two minutes after Postern's page is gone.
