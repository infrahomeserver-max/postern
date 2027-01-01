# Changelog

## 0.2.53

**Fixed first**
- **An exported collection had no request addresses in other tools.** It has them now. Export again the files you gave to others.
- **Saving, moving or renaming a site turned its keep-alive and retries off** when they were left on "default". Look at *Advanced* of your sites once: an empty field means the default, 0 means off.
- Two right-click menus could be open at the same time.
- In a narrow window the *Copy* menu of a route was cut off.
- A program that called a mock, paused for more than five seconds and called again could get *connection reset*. Connections on the app's own port now stay open for 65 seconds.
- The tests that `scripts/apply-update.sh` runs gave up when the computer was busy. They now wait, and a test file that fails is run once more before the update stops.

**Requests**
- **Back to mock**: the button after *Save*, on a request that calls one of your mocks. It opens the same route.
- *Save* is grey when there is nothing to save and white when there is.
- Requests and folders can be moved to another folder or collection, collections and environments duplicated. ▶ on a request opens and sends it.
- **Find in every text box**: Ctrl+F or *Find* in a body, a SOAP envelope, a script or a mock's answer. Enter and Shift+Enter, or ▼ and ▲, go from match to match. Also in the request log, the WebSocket messages, the transfers and the connection log.

**Mocks**
- **History**: the last 20 versions of each mock, with what was changed, and *Restore*. In the … menu of a mock. Access keys are never part of it.
- *Add route* asks for name, method and path, and says when another route would answer instead.
- A mock can be renamed and duplicated from its menu.
- A SOAP mock made from a WSDL gives that WSDL at its address with `?wsdl`, with its own address in it.
- **Calls per second** of a mock can be raised or unlimited: Settings, Mock sharing. Calls from the internet always stay at 200.

**Transfer**
- **Every panel can be minimized, filled up and dragged**: connection log, both panes, folders, files and transfers.
- **Open with**: the default app or an app you choose on this computer. A file from a server is opened as a copy; when you save it there, Postern asks whether to upload it. In the desktop app only.
- **More columns in the file lists**: right-click the headings for *Accessed*, *Changed*, *Created*, *Owner* and *Permissions*, and click a heading to sort by it.
- **The server's time zone**: the same menu shows the times of server files as on this computer, as on the server, or in UTC. Point at a time to see it on this computer.
- A site can be renamed and duplicated. Its form has the tabs *General* and *Advanced*.

**Files of other tools**
- Importing a collection keeps the sign-in, scripts and variables of the collection and its folders, saved examples and descriptions. What cannot come along is named.
- SOAP test projects (XML) can be imported, and a collection exported as one. A collection can also be exported as OpenAPI 3.
- Site lists (XML): FTP and FTPS sites and folders in folders are read too, and your sites can be exported for other transfer tools, without passwords.

**Look**
- The same icons, arrows, buttons and menus in Transfer, Requests and Mocks; Transfer comes first. Mocks have their own icon.
- One bar for *Response*, *Request log*, *Transfers* and *Connection log*. Round tabs; when they do not fit there are arrows and a list instead of a scrollbar.
- *Share*, *Settings*, *Request log*, *Copy* and *Delete* in Mocks are icons. All buttons with text have a border. In every window the buttons are at the bottom right, *Cancel* first.
- Arrow keys, Home and End work in all menus.
- Each section keeps its own width of the side panel. Softer colour for search matches. Shorter texts on all pages.

## 0.2.52

- **Settings has a search box**: type a word, such as *proxy* or *dark*, and click a result. It opens the page and marks the setting.
- **Longer request log for mocks**: keep the last 100, 250, 500 or 1,000 calls. Settings, Mock sharing, *Request log length*.
- **Find in the request log**: by method, address, status, caller or what was sent.
- **Paging of new mocks**: choose the total and the page size a new mock starts with. Mocks you already have stay as they are.
- Fixed: an opened call in the request log changed to another one when a new call came in.
- Fixed: in a route, *Copy* stands on the same line as the other buttons again.

## 0.2.51

Everything here is off until you switch it on. Your mocks and requests work as before.

- **Mocks that remember**: switch on *Memory* on a JSON route. POST creates a record, GET reads it back, PUT and PATCH change it, DELETE removes it. The records start from the route's own body. *Start over* empties the memory; so does closing Postern.
- **Answers in sequence**: the first call gets one answer, the next call another, for example two times 500 and then the data.
- **Simulated faults**: connection dropped, cut off half way, very slow, never answers, not a valid answer. On the route itself or on one of its examples.
- **HTTPS for mocks**: Settings, Mock sharing. Postern makes a certificate for this computer, or uses yours.
- **In the terminal**: `postern run <collection>` sends a collection and runs its tests, with reports for build servers. `postern mock <file>` answers with exported mocks.
- **Saved cookies**: a cookie a site sets goes along on the next request to that site. Switch it on in Settings, Network, or in the *Cookies* tab of a response.
- **WebSocket requests**: + in the request tabs, then *WebSocket*.
- An exported collection now keeps SOAP details and checks, all sign-in kinds and the settings of a request. Secrets of the added sign-in kinds are left out unless they are a `{{variable}}`.
- A dropped connection and an answer that is not HTTP are explained in words.

## 0.2.50

- Fixed: in Requests, *Environments* and *History* in the left panel did not open when clicked. This broke in 0.2.49.
- `scripts/apply-update.sh`: when a test fails, its name and the reason are shown.

## 0.2.49

- **From a sample, Reset**: one button puts every field back to automatic. It then offers *Undo reset*.
- **Repeats, As in the sample**: values follow the records of your sample and start again after the last one. A sample with 1, 2, 3, 4 gives 1, 2, 3, 4, 1, 2, 3 for seven records. Made-up values follow the same pattern with other values. Also under *Set all to…*, where it replaces *Repeat as in the sample*: that one made a field unique when all its values in the sample were different. Use *Never (unique)* for that.
- **Repeats of kept fields** can be chosen: *As in the sample*, *Each value once*, *Random from the sample*, *Same in all*.
- *By chance* is now called *Random*. Rules saved as JSON with "by chance" still work.
- A line says so when the mock has more records than your sample, and the preview shows where the sample starts again.
- **Requests, each tab keeps its own view**: which inner tab is open (*Params*, *Auth* … above, *Body*, *Headers*, *Tests* … below), *Pretty*, *Raw* or *Table*, line wrap, the filter, and an earlier response you were looking at. Before, the lower part was shared by all requests, so a filter or an earlier response of one request was applied to the next one.
- Fixed: the messages *No tests ran* and *No requests yet* were torn into pieces across the window. An empty *Tests* tab now has a button that opens the place to write one.
- Fixed: with a long sample, two kept fields could start again at different records, so values of different records were mixed.

## 0.2.48

- **Fixed, private data**: when a tag stood twice in a record with something different inside (for example `Fiscal_Period` with an id and again with an end date), the second one was copied into the mock with its real value and was not listed. Both are now listed and replaced. If you made a mock from such a sample, use *Rebuild from a sample* on the route.
- **From a sample, fields**: XML attributes such as `Descriptor` are listed. Names show where a field sits: *Company › WID*, *Ledger_Type › WID*. Search box, and *Set all to…* (keep as is, automatic, repeat as in the sample).
- **Repeats**: for each field, *By chance*, *Never (unique)*, *Same in all* or *After N* records. It holds across pages and calls.
- **Keep as is** gives the sample's own values in the order of its records, instead of the first one every time.
- **Field rules** on a route show what every field becomes and let you change it, for every mock you have. *Table* or *JSON*; the JSON can be pasted for a similar sample.
- **Echo the request** is a switch. Your body stays saved and answers again when you turn it off.
- **Same address**: a warning before a route is added that would never answer, with a free path or *Replace that route's body*. New routes get a free path.
- The window for a sample is wider, and expanding it makes the field list and the answer larger.
- New placeholders: `{{$code AA9}}`, `{{$turn a|b|c}}`, and `~every=N` at the end of any `{{$…}}`.

## 0.2.47

- **Transfer, site form**: opens as a window over the page instead of filling it, also while you are connected. The gear tab that led back to it is gone: use the pencil on a site's row, or right-click a site or its tab.
- **Folders**: every site and mock is in a folder. What had none is shown in *General*; nothing you saved changes. Folders in Transfer now work like those in Mocks: icons, right-click menu, *New site here*, and a question about what happens to the sites when you delete one. The site form has a *Folder* list.
- **Tabs**: Requests, Mocks and Transfer share one tab bar, with a line around each tab and the open one marked in your theme colour. In Transfer, the middle button closes a tab and a right-click has more.
- **Desktop app on Linux and Windows**: the strip with *File*, *Edit*, *View* follows your theme. Settings → Interface → *Window bar* goes back to the system's own one.
- One click on a site selects it, or shows its tab when it is connected; a double-click connects. A connected site has a green icon. Sites and folders can be used with the keyboard.
- Fixed: a cancelled upload counted as cancelled a moment before its half file was removed.
- Two tests that could fail on a slow machine no longer depend on its speed.

## 0.2.46

- **Mocks, record a real API**: + → *Real API, by recording it…* Make your calls once, from Requests or from your own program through the address Postern shows. Every address becomes a route, every different answer an example with the condition that tells it from the others. Works for REST and SOAP.
- **Recording, private data**: passwords, tokens, keys and cookies are left out of the headers, the address and the answers. Names, ids, amounts and dates are swapped for made-up ones unless you untick that; an id in a list still finds its record. Nothing is saved before you have looked through it.
- A red *Recording* sign in the status bar on every screen while a recording runs.
- **Placeholders**: `{{mock.url}}` is the address of the mock itself, for links inside an answer. `{{$open}}` gives two opening braces as plain text.
- **Settings** opens on *About & updates*.


## 0.2.45

- **Transfer, lost connection**: Postern connects again by itself for about five minutes and goes on in the middle of the file, for uploads, downloads and copies on the server, over SFTP and FTP. *Try now* does not wait for the next attempt. If the file changed meanwhile, it starts from the beginning. Servers that ask for a one-time code have to be connected again by you.
- **Transfer, queue**: *Pause* and *Continue* in the middle of a file, *Retry* for one and for all failed, and *Cancel* that stops at once and leaves no half file (it used to finish the file first).
- **Transfer, folders**: one refused file no longer stops the whole folder. The rest goes on, *Show reasons* lists what failed and why, and Retry sends only that. After 25 files in a row with the same error it stops.
- **Compare folders**: what is different, missing on the left or missing on the right between the two open folders, with subfolders if you like. Tick files and copy them to either side. By size, or by content.
- **Speed limit** for everything you transfer, changeable while a file is on its way.
- **Name filter** for folders: leave out `*.tmp` or `node_modules/`, or take only `*.csv`. Both are also in Settings → File transfer.
- Fixed: a single transfer that ran for more than 15 minutes could be cut off by the clean-up of unused connections.


## 0.2.44

- **Security, redirects**: when a server redirects a request to another site, headers that hold secrets (`X-API-Key` and the like, not only `Authorization` and `Cookie`) are no longer sent there. The answer says which ones were held back. With `DEVHUB_BLOCK_PRIVATE=1` every redirect is checked again, so it cannot lead to an address inside the network.
- **Security, local folder in Transfer**: nothing can be written, made or sent through a link that leads out of the allowed folder, and a server cannot place files elsewhere with a file name that is really a path. A folder upload leaves such links out and says how many.
- **Security, shared servers**: before sign-in only small requests are read, and one address can make at most 20 accounts an hour. A mistyped `DEVHUB_MASTER_KEY` now stops the start with an explanation instead of protecting data with a weak key.
- **Transfer**: a refused rename, delete, new folder or rights change says why (for example “Permission denied”) instead of “Internal server error”.
- **Requests**: answers in other character sets are readable (ISO-8859-1, Shift_JIS, UTF-16 and others). A binary answer of any size up to your download limit can be saved, under the name the server gives it.
- **Mocks**: placeholders give only what the call holds, never internals of the program. A route that is not a proper route is refused.
- **Settings and forms**: clicking the text beside a box now works like clicking the box, and screen readers say it. Faint grey text is easier to read.
- **Releases**: both kinds of Mac app are built on one Intel Mac, so a release no longer waits for an Apple silicon machine.
- Every push now also runs a code check, basic accessibility rules and the desktop window tests. Electron 45.8.3; the two build tools with known problems are updated.


## 0.2.43

- **Forgot password**: the sign-in page has a *Forgot password?* link. It takes your recovery code (shown when you make an account; make one for an existing account in Settings → Account & security), a one-time code from the first account, or a one-time code made on the computer itself with `postern --reset-password <username>`. No e-mail, and nothing you saved is lost.
- **Two windows**: changing the same mock, collection or environment in two windows no longer erases anything. Different changes are both kept; if the same thing was changed twice, Postern asks which one to use.
- **No connection**: a change made while the server is away is kept in the open window and saved by itself when the server answers again. A refused change says why.
- **Mocks**: *Undo* for ten seconds after deleting a route, a mock or a folder with its mocks, and after replacing, clearing or formatting a body.
- **Mocks**: *Insert placeholder* puts any placeholder where the cursor is, with an example of what each one gives.
- **Mocks**: a warning on a route that can never answer because one above it takes all its calls.
- **Mocks**: *Shared by others* at the end of the left panel lists the mocks other people share now. Copy the address, copy the mock:// address or open it in Requests with the icons on the right of a row.
- **Mocks**: in a date rule, *The caller sets the range* makes the rule follow the caller's own `from` and `to` (the names can be changed).
- **Requests**: collections and environments keep their place in the list after an edit; the newest is on top.
- **Releases**: Linux, Windows and Intel Mac files no longer wait for the Apple silicon Mac files, which are added when they are ready.


## 0.2.42

- **Mocks**: routes open in tabs, so several can stay open at once. Middle-click or × closes a tab, dragging reorders, right-click closes others or all. Your place in each route is kept, and the tabs are remembered after a restart.
- **Backups**: a backup file no longer contains passwords, keys, tokens or secret variables, unless you choose to include them. Then the whole file is encrypted with a password you type. Settings and global variables are part of a backup now, and restoring a file without secrets keeps the ones saved on this computer. **Files made with older versions can hold tokens in plain text: delete them or keep them private.**
- **Backups**: Postern makes an encrypted copy of everything once a day and keeps the last 7 (Settings → Backup & restore). Each account can go back to its own items in any copy.
- **Data safety**: one damaged item no longer hides the others or stops Postern from starting. It is reported and can be brought back from a copy. A damaged database is replaced by the newest good copy, and a missing or empty key file never leads to a new key while there is data.
- **Transfer**: a file that is replaced stays complete until the new one has arrived in full, on the server and on this computer. A server that stops answering ends the transfer after 90 seconds instead of blocking the queue. Many small files are far quicker.
- **Shared servers**: password guesses sent at the same moment are now counted, a forged address header no longer resets the limit (`DEVHUB_TRUST_PROXY` is the number of proxies in front of Postern, normally 1), and only the owner of a mock can read its request log.
- **Settings**: number boxes keep what you type; a value outside the limits is not used and the limits are shown. Clicking a label ticks its box.
- **Mocks**: up to 10,000 records per call (was 1,000) and answers up to 50 MB (was cut off at 5 MB). An answer that would be larger says so instead of arriving broken.
- **Responses**: the line under a cut-off response says how many records are shown, for example "388 of 500 records shown".
- **Look**: menus and tooltips open in the right place at every zoom level, the Response viewer limit box shows its whole text, and the route line fits a small window.


## 0.2.41

- **Mocks**: right-click (or the ⋯ button) on a route in the left panel gives *Rebuild body from a sample…*, *Duplicate route*, *Rename route* and *Delete route*. Mocks and folders also open their menu on right-click.
- **Mocks**: *Rebuild from a sample…* also sits in the Response body toolbar. It refills only the body (and its paging and field rules); the route's name, path, status and examples stay.
- **Mocks**: one sample dialog everywhere. It always offers *Replace the body of this route*, *Add as a route to <mock>* and *New mock*; where you started only decides which one is preselected.
- **Mocks**: *Echo the request* asks before it replaces a body that holds your template. *Format* and *Choose a file…* are real buttons with icons and line up. The Review step's preview can be made taller.
- **Responses**: the find highlight is always dark text on yellow (the current match is orange), so the text stays readable. Ctrl+F opens find with the selected text, Ctrl+A selects the response instead of the window, and folding no longer triggers while you drag to select.
- **Responses**: new *Response viewer limit* in Settings → Requests & history (512 KB default, 5 MB, 50 MB, No limit). The cut-off line now says how much is shown. The download limit in Settings → Network is renamed *Max download size*.


## 0.2.40
- Mocks menus: the mock's menu now starts with **Add route** and **Add route from a sample…**, then Move to folder (with New folder…), then Export and Delete. Entries no longer start with "A" (Sample response…, Collection…, WSDL (SOAP)…).
- Mocks: the folder icon choices no longer include the eye.

## 0.2.39
- Mocks, + menu: grouped under Create, New mock from… and Look around. Each entry has its own icon.
- Mocks, folder menu: **New mock here…** and **New mock from a sample here…** create the mock inside that folder. Folder icons no longer include the icons of the main screens (Requests, Transfer, Mocks).
- Mocks, deleting a folder now asks: delete the folder and keep its mocks, or delete the folder and its mocks (with a second confirmation).
- Mocks, mock menu: "New folder…" is now "A new folder…" under "Move this mock to", and **Add a route from a sample…** adds to that mock. A sample started from + or a folder always makes a new mock.

## 0.2.38
- Mocks, "Create a mock from a sample": a date field now has a **Date rule** button with a dropdown, "How should dates be chosen?". Each choice has a one-line description: Random day, Fixed day each month, Month start or end (first or last day, first or last working day, or the 2nd, 7th … working day counted from the start or the end), Day set per month, Fiscal periods (for example 13 periods of 28 days) and Mixed dates (month end, month start, weekends and days such as the 15th or 27th). From and To can be edited.
- **Follow the sample's pattern** (checkbox): the rule is read from the dates of your sample, shown in plain words, and kept up to date if the sample changes. Switch it off to set everything yourself. Nothing changes until you tick it.
- "No date repeats", with a warning when fewer dates fit than records you ask for. The extra records can be cut off, start over, or continue past To.
- Mocks: a mock no longer jumps to the top of the list when you switch one of its routes on or off (or edit it). The list is sorted by name.
- The placeholder `{{$date from to}}` takes optional words (`rule=lastwork`, `workday=2`, `day=27`, `days=1:25,2:27`, `period=28`, `mix=eom:40,wknd:10`, `spread=once`, `over=stop`). Without them it works exactly as before, so saved routes are unchanged.

## 0.2.37
- Mocks: the "Create a mock from a sample" box now shows the whole sample (scroll through every line, long lines are cut on screen only), not just the first lines.
- Mocks: new **Format** button next to sample and response text. It pretty-prints JSON or XML, even a one-line 1 MB file.
- Mocks: a new mock never repeats a name. A second "Mock from sample" becomes "Mock from sample 2", and so on.

## 0.2.36
- Mocks reopens the mock and route you had open when you switch back from Requests or Transfer. The overview shows only when nothing is open.
- Transfer: a connection log (connect, listing, transfers, errors) above the panes. Collapse it, copy it or clear it.
- Transfer: a folders-only tree above each file list, with a draggable divider. Click a folder to open it. Drop files on a folder to copy them into it. A toggle hides the tree.

## 0.2.35
- Transfer asks before replacing a file that already exists at the destination (Replace / Skip existing / Cancel). It covers drag and drop, double-click, Copy to other pane and uploads.
- A draggable divider between the two panes, for side by side and top / bottom. Double-click it to reset; arrow keys nudge it.

## 0.2.34
- Transfer: two panes with a layout bar. Local + Server, Server + Server (two views of one server, to move files between its folders), or Server only. Side by side or top / bottom, with Swap. Drag and drop works both ways, and so does double-click (copies to the other pane).
- The desktop app now has the Local pane (your home folder). A server install still needs DEVHUB_LOCAL_ROOT.
- Pane header: Back, Forward, Up, Home, Refresh, show/hide hidden files, Copy path, New folder, New file. Second row: Copy to other pane, Upload, Edit, Rename, Delete, Filter.
- Built-in editor opens CSV and TSV as a spreadsheet grid (add or remove rows and columns). Excel .xlsx opens read-only with sheet tabs. Local files can be edited too.
- Preview opens inside the app (images, video, audio, PDF, text). The new-tab preview is gone.
- The "Always" choices left the right-click menu. Per-file-type actions live in Settings → File transfer.
- Downloads show live progress in the bottom bar and in the Transfers list, with Cancel. Transfers list: server-to-server copies.
- Column headers line up with the rows.
- Requests: the All / REST / SOAP filter stays pinned above the tree, and folders can be collapsed while a filter is on.

## 0.2.33
- Requests, Mocks and Transfer share one side-panel width and one hidden/shown state. Tab labels turn into icons when the panel is narrow.
- Closing a request with unsaved changes asks Save / Discard / Cancel (Save all / Discard all for several). Tab right-click: Close, Close other tabs, Close all tabs. Leaving an edited Transfer site asks too.
- Clicking a mock's name expands or collapses it. Full-page views from the Mocks overview (mock editor, Sample ERP, On the network) have an Overview button.
- Menus use the theme colours. "Soft tone" moved to Settings → Interface. Site form: labelled Site name, Advanced collapsed, "Base folder".

## 0.2.32
- **One side panel for Requests, Mocks and Transfer.** The same top row everywhere: search, Collapse all, **+** (New), ⇅ (Import / Export) and hide. Folders, rows, counts, ⋯ menus and drag and drop look and behave the same.
- **Mocks panel.** The three special rows are gone: the tree shows only your folders, mocks and routes (plus an Overview row). **+** offers New mock, From a sample response, From a collection, From a WSDL, New folder, the sample ERP and Mocks on the network. A mock can now be collapsed even while selected. Search filters mocks and routes. **Import / Export** moves mocks as a JSON file (access keys and sharing are never exported), for everything, one folder or one mock.
- **Sample ERP.** Renamed from the product name it imitated. Adding it again refreshes your copy instead of creating duplicates; the page offers Open Requests and Reset my copy. The collection and WSDL downloads sit under "Use outside Postern". Copies you already have keep working and are updated in place.
- **Requests.** The Environments tab has a clearer icon, and tab labels stay visible in narrower panels.
- **Transfer.** Sites can be put in folders (drag a site onto a folder, rename and delete from the folder's ⋯ menu). Search, Collapse all, and a Quick connect section that folds. Rows show the protocol (SFTP, FTP, FTPS).
- **Response viewer.** Wrap lines on/off, a filter box (JSON path such as `$.data[*].id`, or XPath for XML), a Table view for JSON arrays, and the last 5 responses of a request to compare (kept in memory only).

## 0.2.31
- **Releases.** The macOS Apple-silicon desktop build is back on the `macos-latest` runner (`macos-14` is not available to this account, which made the 0.2.30 release fail). No change to the app.

## 0.2.30
- **Large request bodies.** Pasting or loading a multi-MB body in Requests no longer freezes the page. Above about 200 KB the body is shown as a read-only preview of the first lines, with Replace from file, Clear and Edit anyway, like the mock editor.
- **Releases.** An attempt to move the macOS Apple-silicon build to the `macos-14` runner was not supported by the account, so it is back on `macos-latest` (0.2.31).

## 0.2.29
- **FTP and FTPS in Transfer.** A site can now use SFTP, FTP, FTPS (explicit) or FTPS (implicit). Browsing, upload, download, preview, edit, rename, delete, permissions and folder transfers work the same for all of them. Quick connect has a protocol picker too. For FTPS, the server certificate is pinned on first use like the SSH host key, and "Accept an untrusted certificate" is an opt-in for self-signed servers.
- **New site form.** Protocol, Server and Login are separate cards, with a one-line note about what each protocol protects. Anonymous FTP login is a checkbox.
- **More options (Advanced).** Connect timeout, keep-alive, retries (empty = the defaults from Settings), SSH compression, FTP file-name encoding, notes, and a **jump host** for SFTP (the host key of the jump host is pinned as well). Jump host passwords are encrypted like other secrets and are not exported.

## 0.2.28
- **Mocks side panel.** Mocks now have a panel on the left, like Requests: All mock servers, the sample ERP and On the network are pinned at the top, then your folders, mocks and each mock's routes. The old mock dropdown and the separate routes column are gone. The panel folds, and its width can be dragged.
- **Folders.** New folder, rename, delete and pick an icon for each folder from its ⋯ menu. A mock's ⋯ menu moves it to a folder. Folders are saved with the mocks, so they come along in backups.
- **Drag and drop.** Drag a mock onto a folder (or "No folder"). Drag a route onto another route to reorder it (routes are matched top to bottom), or onto another mock to move it there.
- **Delete route** is now a button in the route editor.

## 0.2.27
- **One place to copy.** The top "Copy URL" button and the cURL line in Settings are gone. Click the Mock URL to copy the base address, and use **Copy** on a route for the full address, a cURL command, the mock:// address or Open in Requests.
- **Clearer mock editor.** Example responses, Response headers, Response body and the request log fold (each remembers whether you left it open). Field rules, Request filters and Echo the request sit in a visible toolbar above the body. The list of placeholders is folded under "Placeholders you can use".
- **Request filters.** The parameter names are offered as you type, and as one-click chips taken from recent calls and from the body's {{query.name}} placeholders. "Add from last call" is gone. The date range help is one line.
- **Large data.** Text over 200 KB (a pasted sample, a response body, a WSDL, field rules) is shown as a short preview instead of a text box, so a several-MB paste or file does not freeze the page. Bodies up to 5 MB are kept. "Edit anyway" opens the full text.
- **SFTP.** A connection reset says what to check instead of "getConnection: read ECONNRESET".

## 0.2.26
- Examples, tests and docs use neutral sample names (acme/mock/orders, codes A1 and B2). No behaviour changes.

## 0.2.25
- **Find in the response.** Press Ctrl+F (or the magnifier) over a response body to search it. The bar shows "3 of 36", Enter and Shift+Enter move between matches, Aa switches case matching, Esc closes. Works in Pretty and Raw, and opens folded blocks that hold a match.
- **Fold blocks in Pretty view.** JSON and XML blocks have an arrow and a clickable guide line for each level. A folded block shows how many lines it hides. "Collapse all" and "Expand all" sit in the toolbar.
- **Mocks opens on an overview.** One card for each mock (name, Running or Off, route count, reach, address with Copy), the four ways to create a mock, and shortcuts to Workday-Mock ERP and On the network. Choose "All mock servers" in the top list to come back to it.

## 0.2.24
- **Request filters:** a new button on every route says what a query parameter does. Only some values are allowed (anything else gets an example of your choice or a 400), the value is put into fields of the answer, or the dates in the answer fall inside a requested range (a start and an end parameter; date or timestamp with milliseconds or microseconds and a time zone; the dates read like the request and like your sample). Nothing is tied to a service: you name the parameters and the fields.
- **Add from last call:** lists the parameters of the latest call in the request log, so long names do not have to be typed.

## 0.2.23
- **Fix:** no more empty line between the records of a repeated block (XML and JSON). The mock removes the line breaks the block itself adds, so mocks made earlier are fixed too, and the template preview matches.
- **Route name:** the old "Description" is now **Name**, the first row of the route editor. The route list shows the name on the first line and the path under it, so long paths are readable. Double-click a route in the list to rename it there.
- **Saved ✓:** next to the mock name; shows "Saving…" while a change goes out and "Not saved" in red if it could not be saved (before, a failed save was silent).
- **Copy on every route:** a Copy menu next to Delay with the full address, a ready cURL command and the `mock://` address, plus **Open in Requests**, which opens a request tab with that address. The top **Copy URL** copies the base address and now says that a route path must be added.
- **Names** (language of fake names) moved from the create dialog to **Settings → Mock sharing → Fake data**.
- **Fix: the close button did nothing, with no message.** A request tab with unsaved changes (the yellow dot) silently cancelled closing the window. Now Postern asks "Close Postern? Keep open / Close without saving".
- **Spacing:** the field table, the field rules table and the opened Advanced section now have padding.

## 0.2.22
- **Update notice inside the app:** the "Update available" popup is gone. When a new version is found, a blue dot appears on **Settings** (with a soft two-note tone, once per version; switch it off in Settings → About & updates) and the new version shows as a card there with **Install update**, **Release notes** and **Skip this version**. The first click on Settings after a new version goes straight to that card.
- **No more separate windows for updates:** "Postern is up to date", "Could not check", "Ready to install" and the failure messages are now shown as text in Settings → About & updates. The system password window is explained there before it appears. If the install fails, the card shows the `sudo apt install` command for the already-verified file with a Copy button.
- The dot stays after a restart until the version is installed or skipped (the version found is remembered, so no network is needed to show it).

## 0.2.21
- **Field rules (optional):** on the "From a sample" screen and on every route (Field rules button) you can say what each field may look like: data type, Required, Null ok, minimum and maximum length. Everything starts as "none"; "Suggest from the sample" fills in what the values suggest, and the "In sample" column shows how often a field appeared. Rules are saved with the route (field names and rules only, never the sample's values).
- **Check a response:** paste a real response and see what does not match the rules: missing, empty, wrong type, too long, too short, and fields without a rule. It runs in the page. **Copy as JSON Schema** hands the rules to other tools (JSON samples).
- **Fake data follows the rules:** lengths, "sometimes empty" (Null ok) and a changed data type shape the generated records. New template filters work in any mock body: `~max=N`, `~min=N` and `~null=N`.
- **Fix:** a field that appears in only some records of the sample (or a list that is empty in one record) is no longer lost; the generated records have every field.

## 0.2.20
- **Fix:** the shell test of the desktop build (it runs in the Release workflow) did not know the new `restartNow` bridge function, so the 0.2.19 release stopped there and was not published. 0.2.20 carries the same change with the test updated. A new unit test compares the bridge in `electron/preload.cjs` with that list, so this cannot be found out at the very end of a release again.
- **Release script:** its stop messages showed a literal `$'\n'` instead of a line break.

## 0.2.19
- **Updates (desktop app):** after an update is installed, Settings > About (and the status bar) now say "Postern X is installed. Restarting in N s…" with a **Restart now** button. The separate "Postern X is installed" window is gone. The app restarts by itself when the countdown ends.

## 0.2.18
- **Release script**: it no longer waits until its time limit for a run that has already finished. After a rerun it now waits for the run to start again, then watches it, and it no longer needs the run's attempt number (older GitHub CLI versions do not offer it).
- **Release script**: "did not start" is only reported while the run has never been seen. A failed GitHub call is retried instead of being taken for "no run".
- **Release script**: jobs that wait for a runner on GitHub's side are said so, and the wait limit is now 60 minutes.

## 0.2.17

- **Fix:** running `scripts/apply-update.sh --release FILE` again after a stop could say "the patch does not apply" even though it was already applied, in a clone with a long history. The check for an already applied patch could be cut short by the shell and read as "not found". It now reads the history first, and a test with a long history covers it.

## 0.2.16

- **Fix:** `scripts/apply-update.sh --test` and `--release` ran the unit tests with a command that Node 22 does not accept for a directory ("Cannot find module …/tests"), so they stopped before pushing. They now run the same test files as `npm test`. The tests for these scripts now run in a clean environment, so they would have caught this, and a new test checks that a failing unit test stops the push.

## 0.2.15

- **Echo the request.** A route whose body is `{{echo}}` answers with the whole request as JSON: method, path, query, headers (including `Authorization`), body and the decoded bearer token. The route editor has an **Echo the request** button that sets it up. Use it to see exactly what another system sent. Mock keys, cookies and proxy credentials show as `••••`.
- **Bearer tokens are decoded.** `{{jwt.claims.sub}}`, `{{jwt.header.alg}}` and the like work in response bodies and headers, and the request log shows a call's token header and claims with *expired* or *not expired*. The signature is not checked, and the log never stores the token itself.- Build tooling: the dev-only `semver` used by the app builder is pinned to 7.8.6, which fixes a published advisory (audit stays at 0).
- Build tooling: the dev-only `semver` used by the app builder is pinned to 7.8.6, which fixes a published advisory (the audit stays at 0).

## 0.2.14

- **Releases can no longer be tagged before CI is green.** New `scripts/release.sh` pushes the release commit, waits for CI on that exact commit (progress is the real count of finished jobs), checks that the tag matches `package.json`, and only then tags. If CI fails or never starts, nothing is tagged.
- `scripts/apply-update.sh` no longer tags at all. Plain apply stops after the push and says how to release; `--release FILE` hands over to the release script. `--release=minor|major|patch|X.Y.Z` (no file) bumps first. A patch file together with a bump keyword is refused, and the patch file name must match the version inside it.
- After the tag the release script watches the Release workflow. `scripts/release.sh --resume` reruns it, at most twice, only when GitHub itself failed (a cancelled job, a lost runner). A failed test or build step is never rerun.
- `--dry-run` runs every check, including the real read-only GitHub queries, and changes nothing.
- Both scripts can be run again after any stop: what is already done is skipped.
## 0.2.13

- **Backup now includes your mocks.** Before, a backup held only requests, environments and Transfer sites. You can now choose what goes in (Requests, Environments, Transfer sites, Mocks), and Restore tells you what the file holds before it changes anything. Mock access keys are never written to a backup and restored mocks start private.
- Settings → Backup & restore explains which files other tools can read (collection and environment exports) and which are Postern-only.
- Checkboxes in Settings are smaller and line up with their text; labels in About & updates line up with the top of their rows; the download progress bar in About was invisible and is now shown.

## 0.2.12

- The Guide's side panel is easier to scan: a header with a progress bar (how many walkthroughs you have finished), grouped lists, a tick next to each finished walkthrough and a small time tag on each one. A walkthrough counts as finished when you press **Done** on its last step.

## 0.2.11

- Sharing is one step instead of two. Choosing **My network** on a mock now raises the server limit to My network for you and shows a notice; choosing **Public** asks first, because it opens the mock to the internet (1 hour, a key is required). Setting a mock back to Private never lowers the limit.
- The limit is changed in one place only, Settings → Mock sharing → **Sharing allowed up to**. In a mock's Share panel it is shown read-only with a **Change in Settings** button.
- Fixed: confirmation dialogs opened from a panel (for example "Allow access from the internet?" or deleting a key) could appear underneath it with their buttons covered.

## 0.2.10

- The names of other applications are removed from the app, the guide, the docs, the release notes and the package keywords. Imports and exports keep working: collection and environment JSON files, site-manager XML files, OpenAPI and cURL are read as before. Collection exports no longer carry another tool's schema marker.
- The sample ERP's downloadable collection and environment now live under `/sample/workday/export/` (the app uses the new address itself).

## 0.2.9

- Terminal output in one style: a timestamped log with a coloured symbol per line, the message, how long each step took, and a live progress line with a real percentage while downloading (the style of `docs/CLI_STYLE.md`). The Linux/macOS installer (`install.sh`) and the Windows installer (`install.ps1`) use it; colours and the live line appear only on a terminal, and piped output stays plain.
- New `scripts/apply-update.sh`: apply a patch, optionally run the tests, push and tag in one command (`scripts/apply-update.sh ~/Downloads/postern-X.Y.Z.patch`). It stops before changing anything if the clone is not on main, has local changes or is not in sync with GitHub.

## 0.2.8

- Updating on Ubuntu where Postern itself runs with "no new privileges" (so `pkexec` fails): the installer is now first started through your user systemd session, which brings back the normal graphical password dialog. The terminal window remains the last resort.
- While waiting for the password, the update screen now says it may appear in a terminal window.

## 0.2.7

- In-app update on systems where the graphical password helper (`pkexec`) cannot run: when Postern falls back to a terminal window for your password, it now notices if the install actually succeeded (the terminal reports its result, and Postern checks the installed version) and no longer shows "The update was not installed" after a successful install.

## 0.2.6

- The README install section is rewritten per system (Ubuntu / Debian, other Linux, macOS, Windows): copy-ready commands for install, update, a specific version, apt, start and uninstall, plus a table of manual downloads.
- **Settings → About → Install elsewhere:** tabs for Linux, macOS and Windows with the install command and a Copy button, to set up another computer. The tab for your own system opens first.

## 0.2.5

Sample to mock now handles Workday-style responses (report-as-a-service and SOAP):

- The repeating record is found even when the sample shows only one (`Report_Entry`, or the item under `Response_Data`).
- Siblings with the same tag but a different `type` attribute (`<wd:ID wd:type="WID">` and `<wd:ID wd:type="Ledger_Account_ID">`) are kept as separate fields instead of only the first.
- Codes and one-word states (USD, 840, POSTED, Closed, Actuals, years, zero balances) stay as they are; WIDs become new GUIDs; names, descriptors, ids and amounts are replaced.
- Request echo blocks (`Request_Criteria`, `Response_Filter`, `Response_Group`) stay as in the sample; `Total_Results`, `Total_Pages`, `Page_Results` and `Page` follow the paging you set.
- Attribute names with a namespace (`wd:type`, `wd:version`) are recognised as structural.

## 0.2.4

- Updates can be **cancelled** while downloading (Settings → About, next to the progress). The partly downloaded file is removed.
- The progress shows megabytes and speed (for example "12 of 89 MB · 2.1 MB/s"), so a slow connection is visible instead of looking stuck at 1%.
- A download that receives no data for 30 seconds stops with a clear message instead of waiting forever.

## 0.2.3

- Sample to mock: ids that are GUIDs or long hex strings (with or without dashes) now become new GUIDs of the same shape instead of leaking through as an "ID pattern". New field type **Unique ID (GUID)**. Number parts of ID patterns keep their width (PER-2025-01 stays two digits). `{{$guid plain}}` gives a GUID without dashes and `{{$int min max width}}` pads with zeros.

## 0.2.2

- Fake names now come from one language at a time, so a first and last name always belong together. Choose **English, Spanish, French, Japanese or Indian** (Japanese names are written in Latin letters), or **Mixed**, which picks one language per name. E-mails are plain ASCII, and cities and phone numbers follow the language too. Old names in templates (`us`, `european`) still work.
- The example hint under Example responses names the new header `X-Mock-Example`.

## 0.2.1

- One-line terminal install for every platform: `install.sh` now also installs on macOS (into /Applications) and on Linux without dpkg (AppImage in your home folder, no sudo), and a new `install.ps1` installs on Windows. All verify the SHA-256 checksum and update when run again. Both scripts are attached to every release.

## 0.2.0

Mock servers, simpler:

- **Create a mock from a sample.** Paste a real JSON or XML response (or press **Mock this response** under any response in Requests). Postern shows every field and what it becomes: full/first/last name, email, phone, company, city, date, amount, whole number, ID pattern, one of the sample values, words, or kept as is. You can change any of them, choose Indian / US / European / mixed names, and see how many were replaced or kept and whether a kept value looks real. Nothing from the sample is stored or sent anywhere.
- **Lists become records.** A repeating list is detected; the mock returns as many records as you ask for (for example 250 in pages of 100), with paging, a "No data" example and the common errors added in the same step. "Same data every call" makes results repeatable. Works for JSON and XML (SOAP).
- New fake-data values for any body: `{{$name}}`, `{{$firstName}}`, `{{$lastName}}`, `{{$email}}`, `{{$company}}`, `{{$city}}`, `{{$phone}}`, `{{$date from to}}`, `{{$amount min max decimals}}`, `{{$int min max}}`, `{{$pick a|b|c}}`; add a region (`{{$name indian}}`). Record templates also get `{{@n:6}}` (padded number) and `{{@comma}}`.
- Wording: scenarios are now **Examples** ("Add example", "Add common errors"); who can reach a mock is **Private / My network / Public**; the header shows **Running**, the sharing level, the **Mock URL** (the shared address when the mock is shared, with a **Local** copy button) and **Share / Settings / Logs** buttons. Paging and SOAP matching moved into **Advanced**. `?mockExample=` and `X-Mock-Example` work like the old `?mockScenario=` (both are accepted).
- Guide texts and walkthroughs updated.

## 0.1.14

- Guide: the list is grouped by area (Getting started, Requests, Mocks, Transfer, Your data, Help) and every group starts with its walkthroughs. New walkthroughs: environments, SFTP connection, checking for updates.
- Walkthrough card stays in one corner instead of following the ring around, with a fixed size so the buttons do not move. It switches sides only when it would cover the highlighted control.
- Walkthroughs are more hands-on: steps marked "Your turn" move on when you press the highlighted button. Texts are shorter.
- "Add to my workspace" in the sample ERP now shows what was added (collections and environment) and an Open Requests button.

## 0.1.13

- Updates: when the system's password window cannot open because Postern was started in a restricted way ("pkexec must be setuid root"), Postern now tries PackageKit and then a terminal window where you type your password, instead of failing. The failure message explains the cause.

## 0.1.12

- The routes list and the request log in the mock editor can be resized by dragging the dividers (double-click resets). Sizes are remembered. The response body box can be dragged taller.
- Calmer selection colour in the scenario list.
- Bigger checkboxes for options in Settings, such as "Remember the sharing level when Postern restarts".

## 0.1.11

- Route scenarios: each route keeps its own answer as the default (Data) and can have more, such as No data (empty tags), 404, 429, 500 and 503. "Add standard failures" adds the common ones. One scenario is Active; the log shows which one answered.
- Pick a scenario per call with `?mockScenario=Name` or `X-Mock-Scenario`, and change status or delay with `?mockStatus=` and `?mockDelay=` (or `X-Mock-Status`, `X-Mock-Delay`).
- A scenario can turn on by itself when the request matches (query, header, JSON field, XML tag or path parameter), which tells an empty 200 report from one with data.
- Paging for JSON, XML and RAAS-style reports: offset and limit or page number, a total, `{{#each records}}`, `{{page.*}}` values, and an Empty result scenario past the last record.
- Edited mocks answer with their new routes immediately.

## 0.1.10

- Mock header is one line: name, sharing state, address with Copy URL, a Sharing panel and a settings menu (Enabled, CORS, cURL, Delete).
- Sharing panel with numbered steps. Each mock now has its own **Visible to**: Only me, My network or Anyone online. The server keeps a ceiling (Nobody, This computer only, My network, Internet).
- Anyone online always requires a key and creates one if there is none.
- Renamed Off to Nobody and Local network to My network.
- The server starts at Nobody on every launch unless you tick "Remember the sharing level when Postern restarts" in Settings.
- Older mocks keep their behaviour (shared became My network; shared with a key became Anyone online).
- Guide walkthroughs open the Sharing panel.

## 0.1.9 - 2026-12-06
- **A guide that points at the real buttons.** The welcome tour and every walkthrough in the Guide now dim the screen, ring the actual button or box a step is about, and explain it in a small card next to it, with a gentle animation (off when "reduce animations" is on). Steps open the right screen for you; "Show me" on any step starts the walkthrough there. Use Esc to leave and the arrow keys to move.
- **A roomier mock screen.** The mock list and the three big "From…" buttons are gone from the side. A picker in the header switches between your mocks, the sample ERP and "On the network", and a New menu offers Blank, From a collection, From a WSDL and From a sample. The editor gets about 260 px more width.
- **A tidier bar.** The Home button is gone (the Postern logo is Home, and is highlighted while you are there). The greyed-out SSH and Database are gone from the bar (Home still says they are coming). The version moved from the status bar to under your profile icon; click it for About and updates.
- **Better tooltips.** Hover help is one dark rounded bubble instead of the browser's plain box.

## 0.1.8 - 2026-12-06
- **The update helper is really in the package now.** The .deb that was published (0.1.4 to 0.1.7) was built by a script that left out the small helper and its polkit policy, so the calmer password window never appeared and updates fell back to the long apt prompt. The packaging script now installs both and fails the build if either is missing.
- **A failed update says why.** The dialog adds the last line the system printed and the exit code, next to the command to install the checked package yourself.
- Updating from 0.1.7 to 0.1.8 still uses the old prompt (the helper arrives with 0.1.8). Updates after that use the new one.

## 0.1.7 - 2026-12-06
- **A Guide inside the app.** Help → Guide (F1), the Guide button in the bar, or Home. Searchable help pages for requests, mocks, sharing, transfers, backups and troubleshooting, plus six short walkthroughs (first request, mock from a sample, share on the network, share over the internet safely, the sample ERP, backup). Each step with a screen to visit has a "Take me there" button.
- **A short welcome tour** opens once on first start (skip it any time; replay it from the Guide or Help → Welcome tour).

## 0.1.6 - 2026-12-05
- **Calmer colours.** The blue used for buttons and highlights is softer, and "Mock server: off" in the status bar is now a quiet grey instead of a red warning. Red is kept for real problems (the mock server cannot start) and for Internet mode.

## 0.1.5 - 2026-12-05
- **The update dialog says what is new.** It lists the main changes of the new version (taken from the release notes) before you choose Install, Release notes or Later.
- **Release pages have real notes.** They now come from this changelog instead of an empty auto-generated list.
- **A failed password step is explained honestly.** The message no longer claims there is "no password prompt"; it says the password was not accepted or the desktop could not show its window, and gives the exact command to install the downloaded, checked package yourself.

## 0.1.4 - 2026-12-05
- **Home page.** Postern now opens on a landing page with tiles for every part (Requests, Transfer, Mocks, Settings), a mock server switch, quick actions and your recent requests. The Postern logo returns to it, and so does View → Home (Ctrl/⌘+Shift+H). Settings → Interface → *When Postern starts* can reopen the page you were on instead.
- **Mock server Off.** A fourth choice next to This computer only / Local network / Internet: Off stops the mock listener and closes its port. It stays off after a restart. Mocks keep working on this computer at their classic address. The status bar chip, Settings, the mock editor and Home all show it.
- **Updates show real progress.** Settings → About & updates and the status bar show downloading (with percentage), checking the download, waiting for your password, and the result. "Checking…" no longer hangs while an update installs. Before the system password prompt appears, Postern says what it is and why.
- **A calmer password prompt.** The .deb now ships a small root-owned helper (`/usr/lib/postern/postern-update`) and a polkit entry, so the system prompt reads "Postern needs your permission to install an update" instead of a long `env … apt-get …` command. The helper re-checks the file (location, owner, no symlinks, SHA-256, package name) and installs a private copy. Older installs keep the previous command until they have updated once.
- **Security alerts fixed.** Build-tool dependencies (tar, glob, minimatch, cross-spawn and others reached only through electron-builder) were updated or pinned to patched versions. `npm audit` now reports 0 vulnerabilities, including development tools. Nothing here is shipped in the app.
- New `PUT /api/public/mode {mode:'off'}`; `PUT /api/public/settings` accepts `listen`.

## 0.1.3 - 2026-12-04
- **Internet address you can copy and share.** Settings → Mock sharing → **Internet address** holds your public address and port. **Detect** looks up your public IP once, on request, through api.ipify.org; the Internet dialog can do it for you the first time (a tick box). Everything stays editable. Each shared mock shows its internet address with a Copy button, and **Copy share note** gives a ready-to-paste message (addresses and how to send the key, never the key).
- **Copy buttons work in the desktop app.** The app shell refused all permissions, including writing to the clipboard, so every Copy button silently did nothing. It now allows only writing text from Postern's own pages; reading the clipboard stays blocked. Every Copy button also falls back to the older method and says honestly when copying was not possible.
- The internet banner is a light tint with a red edge instead of solid red.
- New `POST /api/public/detect-ip` (admin only); `GET /api/public/info` shows `publicHost`, `publicPort`, `publicBase`; `PUT /api/public/settings` accepts `publicHost` and `publicPort`; `PUT /api/public/mode` accepts `detectAddress`.

## 0.1.2 - 2026-12-04
- **You can always see what is reachable:** a status-bar chip (this computer only / LAN / INTERNET, with a live call count), a dot on the Mocks icon, the mode in the window title, a red bar across the window while the internet can reach your mocks, and a marker next to each mock (private, shared, LAN, no key, internet).
- **Internet access is time-limited:** you choose 1 hour (default), 8 hours or "until I switch it off". It switches itself off, and does not survive a restart unless you chose to keep it.
- **Alerts:** a desktop notification when internet access starts or ends (on by default), and an optional notice when a new caller appears. Desktop notifications go through the app shell, text only.
- New `GET /api/public/activity` (counts only; callers' names only for your own mocks, everything for the first account).
- `PUT /public/settings` and `PUT /public/mode` now return the internet end time, and the guide covers the indicator and the time limit.

## 0.1.1 - 2026-12-02
- **One switch for who can connect:** *This computer only*, *Local network*, *Internet* (Settings → Mock sharing, and in the mock editor). It applies at once, needs no Save, and Internet asks for confirmation. This replaces the two separate Share on LAN / Allow internet tick boxes. Each mock now has **Share this mock**.
- The sharing hint in the mock editor no longer shows "Sharing is off" after you turned sharing on.
- Mock editor: two quick edits (for example System, then Share) can no longer overwrite each other; pressing Enter in System saves.
- Optional **Record device address (MAC)** in the mock log, off by default: best effort for callers on the same network segment only, never for the internet, proxies or this computer.
- New guide: `docs/MOCK-SHARING.md` (creating mocks, routes and templates, sharing, keys, `mock://`, usage, troubleshooting, two-computer checklist).

## 0.1.0 - 2026-12-02
Mock servers you can share across a network, with a stable address and a record of who called.
- **Fixed mock port** (default 18080, Settings → Mock sharing). A second listener serves only mocks, so mock addresses no longer change when the app window picks a different port. It listens on this computer only until you turn on **Share on LAN**.
- **Friendly addresses.** Each mock can have a public path such as `acme/mock/orders` (lower-case, up to 6 segments, unique across accounts on the machine) and a system label. Only mocks marked Share on LAN are reachable from other computers; a private mock and an unknown path give the same 404.
- **LAN gate.** Other computers are accepted only from private addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x), optionally narrowed to an allow-list. Public addresses are refused unless you switch on internet access, and then only for mocks that require a key. A reverse proxy is honoured only if you list it as a trusted proxy. A flood from one address is rate-limited.
- **Labelled keys.** A mock can have several keys, one per person or team (Keys button in the mock editor). Keys are compared in constant time, never written to the log, and 20 wrong guesses lock that address out of that mock for a minute. A mock that requires a key but has none now refuses everyone instead of letting everyone in.
- **Who called.** The log shows the key label (verified) or the `X-Mock-Caller` header (self-declared, sanitised) and the address. Requests sent to a `mock://` address add `X-Mock-Caller` with your username.
- **Other Posterns.** Add a machine by address, or switch on the optional announce/discover option (mDNS, off by default). Mocks → On the network lists what others share; `/.well-known/postern` and the listing page at the mock port's root show the same.
- **`mock://` addresses** in the request sender: `mock://acme/mock/orders/journals` finds the mock on this machine first, then on known peers. If two machines share the same path, Postern asks you to be specific: `mock://priya-mac@acme/mock/orders/journals`.
- **Settings → Usage.** Incoming calls per mock and caller, and outgoing calls per host, with request and response sizes, errors and blocked attempts. Only counts are stored (never paths, queries or bodies); 90 days kept; can be switched off or cleared.
- **Settings → Mock sharing** with a "My network" card (machine name, addresses, Test my address), the sharing options and the peer list.
- Security: new automated tests for the listener gate, key handling, caller sanitising, peer answers, path handling and size limits.
- Not in this release: per-user variants of one mock, saved per-caller pins, SFTP traffic in Usage, per-mock hostnames/DNS, and a port-80 shortcut (port 80 is accepted but untested).

## 0.0.4 - 2026-11-29
- Fixed the show/hide eye sitting a few pixels low in the sign-in boxes (the input's bottom margin shifted its centre).
- Help menu trimmed to Keyboard shortcuts, User manual, Check for updates and About. Release notes remain a button in the update dialog; the About box still has Copy details.

## 0.0.3 - 2026-11-29
- The desktop menu bar only appears after you sign in. The sign-in page shows no menu (macOS keeps only its system app menu), and the bar goes away again when you sign out or auto sign-out triggers.

## 0.0.2 - 2026-11-29
- Password boxes have a show/hide eye (sign-in, account, proxy, request auth, SFTP).
- Settings: grouped left navigation (Look and feel, Working, Data, Account, Help); Network is now tabs (Requests, Proxy, Certificates, SFTP, Local server); Security and Account are merged into "Account & security", which also holds Auto sign-out; "About & updates" replaces About. An old saved Settings tab can no longer leave the page blank.
- The profile button moved to the bottom of the left bar (below Settings) and its menu no longer contains the theme switch. The theme is only in Settings → Appearance.
- Menu bar tidied: the Security menu is gone (Auto sign-out moved to Settings, Open data folder to File), no theme item in View, Help trimmed to shortcuts, manual, release notes, report an issue (prefilled), check for updates and About (with a Copy details button).
- In-app updates: Help → Check for updates and Settings → About & updates, plus an optional quiet check once a day. On a .deb install the update is downloaded, checked against its SHA-256, installed with apt through the system password prompt, and Postern restarts.
- "Start from a known system" lists one group per system, A to Z, with the entries inside each group A to Z.

## 0.0.1 - 2026-11-28
- Mock templates: SAP S/4HANA OData v4, Odoo (JSON-RPC), Sage Accounting, Infor M3, Epicor Kinetic and QuickBooks Online. The anonymiser now keeps protocol constants (JSON-RPC version, OData type, program/transaction names) and `Name`/`Value` field labels.
- Optional signed apt repository on GitHub Pages (`install.sh --apt`, `packaging/build-apt-repo.sh`), so `apt upgrade` keeps Postern current.
- Security hardening: GitHub Actions pinned to commit SHAs, least-privilege workflow permissions, installer temp folder readable by apt; dependency updates (electron 45.5.0, undici 8.14.0, vite 8.4.0).

## 0.0.0 - first public pre-release
Early public release: expect rough edges and breaking changes before 0.1.
- REST + SOAP/WSDL API tester (collections, environments, OAuth1/2, mock servers, security and performance checks).
- SFTP client with site manager, transfers and open-with.
- Settings → Network: global defaults for timeout, redirects, SSL, max response size, User-Agent, proxy (none/system/custom, with bypass list and credentials), extra CA and client certificate (mTLS), plus SFTP connect timeout, keep-alive, retries and transfer tuning. Requests can still override.
- Workday-Mock ERP (Mocks → "Workday-Mock ERP"): generated finance data for periods, journals/transactions, trial balances, FX rates and fixed assets over REST, report (RaaS-style) and SOAP endpoints with a WSDL, OAuth token endpoint, optional pagination, filters, failure/latency simulation and a one-click collection/environment import.
- **Desktop app (Electron)** with a hardened window (sandboxed page, no Node, outside network blocked, per-launch token between window and engine, loopback Host check), optional idle auto sign-out, installers for Linux (deb, AppImage), macOS (dmg) and Windows (installer, portable). The earlier browser-window bundles remain as "lite".
- SFTP sign-in with the SSH agent, or password + one-time code (keyboard-interactive / 2FA), besides password and private key.
- API Tester: JWT (HMAC), Digest and AWS Signature v4 auth; OAuth 2 password and refresh-token grants; a short description for each auth type.
- One-line Linux installer attached to every release: `curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash` (verifies the checksum; `--purge` for a clean install).
- Layout: no separate top bar; the logo goes to Requests, the account button (theme, sign out) and Settings sit at the bottom of the left rail; a hidden side panel leaves just a small button instead of a column; the Manage button and gear are gone (environment picker ends with "Manage environments…"); Settings is wider with sections side by side.
- Settings → Network → Local server and mocks: shows the port in use and, in the desktop app, lets you fix it ("Apply and restart"), so mock and sample URLs stay the same.
- The sample ERP is now called **Workday-Mock ERP**.
- Desktop menu bar rebuilt along the lines of common desktop tools: File (new/close tab, Settings, Sign out), View (Requests/Transfer/Mocks, side panel, URL bar, theme, zoom), Security, Help (shortcuts, manual, release notes, report an issue, check for updates, copy diagnostic info, About). Sign out and in-app items are disabled on the sign-in page.
- Installer output: full-width progress bar that moves in 1/8-cell steps, with size, smoothed speed and ETA, coloured steps and checkmarks (plain ASCII when the terminal is not UTF-8, plain lines when piped).
- The desktop app reuses its last local port, and sample-ERP URLs saved with an older port are re-pointed automatically (fixes "Connection refused" after a restart).
- Variable popover "Save in" lists every existing environment plus Globals; the user name is no longer repeated in the status bar.
- Side panels (Requests, Mocks, SFTP): drag the divider to resize, double-click it or use the hide button / Ctrl+B to collapse; the panel follows the active tab (environment tab → Environments, request tab → its place in Collections).
- Ask before sending when an environment is active: Cancel / Send now bar that sends by itself after N seconds (Settings → Requests & history; 0 = wait). Each collection remembers its environment; the picker only appears once an environment exists.
- Hover a `{{variable}}` in the request editor to see, edit or define its value.
- Mock from sample: **Start from a known system** (Workday SOAP + REST, SAP S/4HANA OData, NetSuite, Oracle Fusion Financials, Oracle E-Business Suite ISG REST, Salesforce, Dynamics 365, ServiceNow, Stripe-style list, OAuth token, RFC 7807 error), modelled on the vendors' documented response shapes with fictional values; more realistic generated values (32-hex WIDs, real ISO currency/country codes, plausible prefixed ids, person vs business labels); Copy / Select buttons for the sample and the mock.
- Mock from sample: window can be expanded, search in the preview, side-by-side compare with your sample, XML `type`/`version` attributes and values listed under "Keep" are preserved.
- Interface: arrow cursor on buttons/tabs/rows and clearer hover; key-value rows no longer leave a stray ticked row and every row can be removed; coloured method picker; red status chips for 4xx/5xx; Clear button on responses; draggable tabs; collapse-all in the sidebar; tabbed Settings; themed dropdowns; refreshed light theme; the sample ERP environment is selected automatically.
- Sign-in with local username and password; secrets encrypted at rest (AES-256-GCM).
- Desktop app mode (own window, free local port, stops on close); `.deb` with bundled Node.js (amd64/arm64) and tarball installer.
- Portable bundles with their own Node.js and per-user installers for Linux (x64/arm64), macOS (arm64/x64) and Windows (x64). macOS and Windows are untested pre-release builds and are not code-signed.
- The `.deb` removes an older `/opt/devhub` install automatically; data is kept.
- Release workflow publishes bundles, `.deb` files, source tarball and `SHA256SUMS`.
- Request tab bar: the environment picker and Manage are pinned at the right and tabs scroll; the last tab can now be closed (empty state with New request).
- Settings: left navigation styled like the main rail; new sections Interface (zoom, density, reduced motion), Requests & history (unsaved warning, wrap lines, keep/clear history), Shortcuts and About.
- **Mock from a sample (anonymised)**: paste or choose a real JSON/XML response and get the same structure with fake values. Runs in the browser, nothing is stored or sent; a leak check proves none of the original values remain; field names you list are kept as-is.
- Dev dependency `minimatch` pinned to a patched release (Dependabot alert, build tooling only).
