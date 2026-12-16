# Mock servers: create, share and test

This guide covers everything about mock servers in Postern 0.1.x: how to create one, how to share it with other computers, how people call it, and how to see who did. It uses one running example: a mock called **Orders** that returns journal data for a Workday test.

- [1. The idea in one minute](#1-the-idea-in-one-minute)
- [2. Create a mock](#2-create-a-mock)
- [3. Routes: what the mock answers](#3-routes-what-the-mock-answers)
- [4. Test it on your own computer](#4-test-it-on-your-own-computer)
- [5. Share it: the four network modes](#5-share-it-the-four-network-modes)
- [6. Public path: an address that never changes](#6-public-path-an-address-that-never-changes)
- [7. Keys and who is calling](#7-keys-and-who-is-calling)
- [8. Calling a shared mock](#8-calling-a-shared-mock)
- [9. Finding mocks on other Posterns](#9-finding-mocks-on-other-posterns)
- [10. Usage and the request log](#10-usage-and-the-request-log)
- [11. Optional: device (MAC) address](#11-optional-device-mac-address)
- [12. Internet access, safely](#12-internet-access-safely)
- [13. Settings reference](#13-settings-reference)
- [14. Troubleshooting](#14-troubleshooting)
- [15. Limits and security notes](#15-limits-and-security-notes)
- [16. Two-computer test checklist](#16-two-computer-test-checklist)

---

## 1. The idea in one minute

A **mock server** is a fake API that answers the way you tell it to. Postern runs it for you, so a test script, another application or a colleague can call it instead of the real system.

Every mock has two kinds of address:

| Address | Looks like | Who can use it | Stable? |
|---|---|---|---|
| **Classic** | `http://127.0.0.1:<app port>/mock/<id>` | This computer only | No. The app port can change between launches. |
| **Shared (public path)** | `http://<computer>:18080/gltran/mock/orders` | This computer, and others if you allow it | Yes. Port 18080 and the path stay the same. |

The shared address is served by a separate **mock listener** on a fixed port (default **18080**). It serves mocks only. It never exposes the Postern app, your requests, or your data.

Who can reach the listener is controlled by one switch with four positions: **Nobody**, **This computer only**, **My network**, **Internet**. You can flip it at any time, and it applies at once.

---

## Visible to, per mock, and the server limit

Each mock has its own **Visible to**: **Private**, **My network** or **Public**. Open it from **Share** in the mock's header (the steps are numbered in the order you set them up: Visible to, public path and system, keys, then the server limit, which is shown there and changed in Settings → Mock sharing as **Sharing allowed up to**).

The server has one **limit** (Settings → Mock sharing → **Sharing allowed up to**): Nobody, This computer only, My network or Internet. A mock is reachable only when both agree. Choosing **My network** on a mock raises the limit to My network for you and says so; choosing **Public** asks first, because it opens the mock to the internet (1 hour, a key is required). Setting a mock back to Private never lowers the limit. For example, a Workday mock set to My network and a NetSuite mock left at Only me: switch the limit to My network and only Workday is shared. Anyone online needs the Internet limit and always requires a key (Postern creates one when you choose it).

Every start begins at **Nobody**. To keep the limit between restarts, tick **Remember the sharing level when Postern restarts** in Settings → Mock sharing (Internet still switches itself off after the time you chose). Mocks made before this version keep their behaviour: shared became My network, and shared with a required key became Anyone online.

## 2. Create a mock

Open **Mocks** in the left bar. The list shows your mocks, **Workday-Mock ERP** (a built-in sample) and **On the network** (mocks shared by other computers).

### Way 1: a blank mock (most common)

1. Click **New** (or **Blank mock** when the page is empty).
2. Type a name, for example `Orders`, and press Enter.
3. The editor opens with no routes. Go to [section 3](#3-routes-what-the-mock-answers) to add some.

### Way 2: from a collection

Use this when you already have requests in the **Requests** area.

1. At the bottom of the mock list click **From a collection…**.
2. Pick the collection. Postern creates one route per request, with the request's method and path. If a request has saved example responses (up to three), each becomes its own route with that status, headers and body; otherwise you get a placeholder response. SOAP requests become routes matched by operation and SOAPAction.
3. Edit each route's response body to the data you want returned.

### Way 3: from a WSDL (SOAP)

1. Click **From a WSDL (SOAP)…**.
2. Paste the WSDL address or the WSDL text.
3. Postern creates one route per SOAP operation, with a sample response, and matches calls by operation name and SOAPAction. The mock is named after the service with "(SOAP mock)" added.

### Way 4: from a real sample, anonymised

Use this when you have a real response from a system and want a safe copy of it.

1. Click **From a sample (anonymised)…**.
2. Paste a JSON or XML response. Everything happens inside the app.
3. Postern keeps the structure and replaces the values with fake ones. It checks the result for leaked originals and will not create the mock until the leak check is clean.
4. Choose the method and path for the route, then **Create mock**. You can also **Add route to this mock** to add the sample to an existing mock.

### Way 5: the built-in Workday-Mock ERP

Select **Workday-Mock ERP** to get generated finance data (periods, journals, trial balances, FX rates, fixed assets) over REST, reports and SOAP, with optional pagination and simulated failures. Add it to your workspace to use it.

### Editing a mock afterwards

- **Name**: the box at the top left.
- **Enabled**: untick to switch the mock off. It then answers 404 everywhere.
- **CORS**: tick to let browser applications call it from another origin.
- **Require key**: tick to refuse callers who do not send a valid key. See [section 7](#7-keys-and-who-is-calling).
- **Delete**: removes the mock, its keys and its public path.

---

## 3. Routes: what the mock answers

A mock is a list of **routes**. Each route says: "when a request like this arrives, answer like that."

Click **Add route** in the left column of the editor. A new route appears as `GET /new` with a small sample body. **Each click adds one more route**, so if you see two or three routes, you clicked more than once or you added them yourself. Hover over a route row and click the bin icon (**Delete route**) to remove the extras.

Fields of a route:

| Field | What it does |
|---|---|
| **Method** | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, or `ANY` (matches every method). |
| **Path** | What follows the mock's address. `/journals` matches exactly that path. `/journals/:id` matches `/journals/42` and gives you `{{params.id}}`. `/files/*` matches anything below `/files/`. |
| **Status** | The HTTP status to return, such as 200, 201, 404 or 500. |
| **Delay ms** | Waits this long before answering. Use it to test timeouts. |
| **Description** | A note for yourself. |
| **SOAP match** | Optional. An operation name and/or SOAPAction, for SOAP mocks. |
| **Response headers** | Headers sent back, such as `Content-Type: application/json`. |
| **Response body** | The text returned. It can contain templates (below). |

**Order matters.** Routes are checked from top to bottom and the first match wins. Put specific routes above general ones. Requests that match no route get the **fallback response** (404 with a message that names the method and path).

### Templates in the response body

Anything inside `{{ … }}` is replaced when the request arrives:

| Template | Replaced by |
|---|---|
| `{{params.id}}` | A path parameter, from a route path like `/journals/:id` |
| `{{query.q}}` | A query-string value, from `?q=abc` |
| `{{headers.x-token}}` | A request header |
| `{{body.name}}` | A field of a JSON request body (`{{body.user.name}}` for nested fields) |
| `{{xml.tagName}}` | The text of an element in an XML or SOAP request |
| `{{soap.operation}}` | The SOAP operation name |
| `{{jwt.claims.sub}}`, `{{jwt.header.alg}}` | A field of the bearer token in the `Authorization` header, decoded. The signature is **not** checked. |
| `{{echo}}` | The whole request as JSON: method, path, query, headers (including `Authorization`), body and the decoded token. Use it alone as the body. Keys, cookies and proxy credentials show as `••••`. |
| `{{$guid}}` | A new random UUID |
| `{{$timestamp}}` / `{{$isoTimestamp}}` | Seconds since 1970 / an ISO date and time |
| `{{$randomInt}}` | A random whole number from 0 to 999 |
| `{{$randomName}}` / `{{$randomEmail}}` | A random first name / email address |

Example: a route `GET /journals/:id` with this body:

```json
{
  "id": "{{params.id}}",
  "status": "posted",
  "requestedBy": "{{headers.x-mock-caller}}",
  "at": "{{$isoTimestamp}}"
}
```

Calling `/journals/42` returns `"id": "42"` and the current time.

---

## 4. Test it on your own computer

Before sharing anything, check that the mock answers.

1. In the Orders mock, add a route: `GET`, path `/journals`, status `200`, body `{"ok":true}`.
2. Use the classic address shown next to **Base URL** (use **Copy URL** or **cURL** for a ready command):

   ```bash
   curl http://127.0.0.1:<app port>/mock/<id>/journals
   ```

3. The **Request log** at the bottom of the editor shows the call live (the last 100 are kept).

You can also test from Postern itself: in **Requests**, paste the same address and press Send.

---

## 5. Share it: the four network modes

Open **Settings → Mock sharing**. The first row, **Sharing allowed up to**, has four buttons. The same switch also appears in the mock editor, under the Public path row, so you can change it where you work. It applies immediately; there is nothing to Save.

| Mode | Who can reach your mocks | Use it when |
|---|---|---|
| **Nobody** | Nobody. The mock server is stopped and nothing listens on the mock port | You are not using shared addresses and want the port closed. |
| **This computer only** (default) | Only programs on this computer | You are building or testing alone. |
| **My network** | Computers on your Wi-Fi or office network (private addresses such as 192.168.x.x, 10.x.x.x, 172.16-31.x.x) | A colleague or another machine must call your mocks. |
| **Internet** | Also public addresses, but only for mocks that **require a key** | Rare. A partner or cloud system must reach you. Read [section 12](#12-internet-access-safely) first. |

**Nobody** stops the mock server completely: the port is closed and shared addresses do not answer. Mocks still work on this computer at their classic address (the **Base URL** shown in each mock), because that one is served by the app itself. Off is remembered after a restart, so the server stays off until you turn it on again; use it when you only need mocks now and then. Turning it back on (any other position) starts it again; if another program has taken the port, Postern says so and stays off. **Home** has the same switch.

Switching to **This computer only** closes the network side at once. Nothing is reachable from outside until you switch again. This is the default on a fresh install, and Postern remembers your last choice after a restart.

Choosing **Internet** asks how long you want it on, because it is the riskier choice:

- **1 hour** (the default), **8 hours**, or **until I switch it off**.
- It then **switches itself off** and the mode goes back to My network.
- It does **not survive a restart**, unless you chose "until I switch it off". After a normal restart Postern comes back in My network.
- Cancel keeps the current mode. Asking again while it is on does not extend the time.

### How you can tell what is on

You do not have to open Settings to know who can reach your mocks:

| Where | What it shows |
|---|---|
| **Status bar chip** (bottom right, every screen) | grey **Mocks: this computer only**, blue **LAN · 2 shared**, red **INTERNET · 1 exposed**, or red **Mock port not running**. When other computers call, it adds the count, such as **· 3 calls**. Hover for the port, the last caller and when internet access ends. Click to open Settings → Mock sharing. |
| **Red bar** across the top | Shown the whole time internet access is on, with the end time and a Manage button. |
| **Dot on the Mocks icon** | Blue for the local network, red for the internet. |
| **Window title** | Ends with "· LAN" or "· INTERNET" when sharing is on. |
| **Marker next to each mock** | `private`, `shared · off` (marked shared but the mode is This computer only), `no path` (shared without a public path), `LAN`, `LAN · no key` (in Internet mode a mock without a key stays local), or `internet`. |

Counts cover the last 5 minutes and only calls from **other** computers. Calls from this computer are not counted. Each account sees counts and caller names for its own mocks only; the first account also sees refused attempts.

**Alerts** (Settings → Mock sharing, per computer): a desktop notification when internet access starts or ends, on by default, and an optional "new caller" notice for a caller you have not seen since you opened Postern.

Sharing has two levels, and both must be on:

1. **The mode** (above) decides who may reach this computer's mock port.
2. **Visible to** (a tick in each mock's editor) decides which mocks are visible to others. A mock that is not shared answers others exactly as if it did not exist.

### Steps to share Orders with a colleague

1. In the mock editor set **Public path** `gltran/mock/orders`, press Enter, and tick **Visible to**.
2. Set **Sharing allowed up to** to **My network**.
3. Open Settings → Mock sharing → **Test my address**. Each address of this computer shows a tick or a cross.
4. Give your colleague the **Base address** from the same page, for example `http://ub.local:18080`, plus the public path:

   ```
   http://ub.local:18080/gltran/mock/orders/journals
   ```

   Use the numeric address (`http://192.168.4.162:18080/...`) if the `.local` name does not resolve on their machine.

If a colleague cannot connect, see [Troubleshooting](#14-troubleshooting). The most common cause is the firewall.

---

## 6. Public path: an address that never changes

The **Public path** is the friendly part of the address, such as `gltran/mock/orders`. Rules:

- Letters, numbers, dot, dash and underscore, separated by `/`.
- Up to 6 parts and 120 characters. Stored in lower case: `GlTran/Mock/Orders` becomes `gltran/mock/orders`, and callers may use any case.
- Unique on the whole computer, across all accounts. If a path is taken you get a clear message and the other mock keeps it.
- The first part cannot be `mock`, `api`, `assets`, `sample`, `sandbox`, `.well-known`, `favicon.ico` or `robots.txt`. A good convention is `<system>/<project>/<mock>`.
- Type it and press **Enter** (or click out of the box) to save.

The optional **System** label (for example `Workday`) is shown in the listings so people can tell which system a mock imitates.

Once a path is set and the mock is shared, the editor shows the full address with **Copy** and **mock://** buttons.

---

## 7. Keys and who is calling

Without keys, anyone who can reach the mock can call it. Keys let you:

- **require** a secret before answering, and
- **know who called**: each key has a label, and the label shows in the log and in Usage.

### Add keys

1. In the mock editor click **Keys (n)**.
2. Type a label, such as `carol` or `qa-team`, and click **Add key**. A key is generated and shown in the list. Copy it with the button next to it.
3. Tick **Require key** at the top of the editor. From now on a call without a valid key gets `401`.
4. Make one key per person or team. Delete a key to stop that caller at once.

### Send a key

```bash
curl -H "X-Mock-Key: <key>" http://ub.local:18080/gltran/mock/orders/journals
# or, if headers are awkward:
curl "http://ub.local:18080/gltran/mock/orders/journals?mockKey=<key>"
```

The key is masked (`••••`) in the log and never stored in Usage.

### Who counts as the caller

| How the call arrived | Caller shown | Trust level |
|---|---|---|
| With a valid key | The key's label | **Verified**: only the key holder could do this |
| With an `X-Mock-Caller: dave` header and no key | `dave` | **Self-declared**: anyone can type any name |
| Neither | The caller's network address | The address Postern saw |

Names are cleaned: control characters are refused, and only letters, numbers, spaces and `. @ : + -` up to 40 characters are accepted. Postern itself sends `X-Mock-Caller: <your username>` on every `mock://` request.

If **Require key** is on but no keys exist, the mock refuses everyone. This is deliberate: it can never be open by accident.

### Guessing protection

After 20 wrong keys from one address for one mock within a minute, that address gets `429 Too Many Requests` for that mock for the rest of the minute. Other mocks and other addresses are not affected.

---

## 8. Calling a shared mock

### curl

```bash
curl http://192.168.4.162:18080/gltran/mock/orders/journals
```

### From a program (JavaScript example)

```js
const r = await fetch('http://ub.local:18080/gltran/mock/orders/journals', {
  headers: { 'X-Mock-Key': process.env.ORDERS_KEY, 'X-Mock-Caller': 'nightly-build' },
});
console.log(r.status, await r.json());
```

Point the application under test at `http://<computer>:18080/gltran/mock/orders` as its base URL. The base URL stays the same on every machine and every day.

### From Postern: `mock://`

In **Requests**, type the URL as:

```
mock://gltran/mock/orders/journals
```

Postern looks for that public path on **this computer first**, then on the other Posterns it knows about, and sends the request for you. Your username travels as the caller. If the same path exists on two other machines Postern stops and asks you to choose:

```
mock://priya-mac@gltran/mock/orders/journals
```

The part before `@` is the computer's name, as shown in **Mocks → On the network**.

### Handy checks

```bash
# What is this computer sharing?
curl http://ub.local:18080/.well-known/postern
# A readable list for browsers:
#   http://ub.local:18080/
```

The listing never shows keys or internal ids, and hides mocks that are not shared or are switched off.

---

## 9. Finding mocks on other Posterns

There is no central server. Each Postern shares only its own mocks, and you can see other machines in two ways.

### Add a machine by address (works everywhere)

1. Settings → Mock sharing → **Other Posterns**.
2. Type the address, for example `http://192.168.4.20:18080`, and click **Check**. It shows whether the machine answered and how many mocks it shares.
3. Click **Add**. Postern re-checks every minute, and the list shows a green, red or grey dot.

### Find machines automatically (optional)

Turn on, in the same settings page (mode must be **My network** or higher):

- **Announce on the network**: other Posterns can find this machine.
- **Find other Posterns automatically**: lists machines that announce themselves.

Automatic discovery uses mDNS. Many guest Wi-Fi networks and some office switches block it. If nothing appears, add machines by address instead. Discovery only accepts private addresses.

### See what others share

**Mocks → On the network** lists the mocks of every known machine, grouped by owner, with **Copy** and **mock://** buttons. **Refresh** re-reads them now.

---

## 10. Usage and the request log

### Request log (per mock)

At the bottom of each mock editor: time, method, path, status, who called (key label, declared name or address), duration and, if enabled, the device address. Click a row for headers and body. If the call carried a bearer token that is a JWT, the row also shows its header and claims, with *not expired* or *expired* beside them. The token itself is never stored, and the `Authorization` header stays hidden (`••••`); Postern only reads the token and does not check its signature. The last 100 calls are kept in memory and cleared when Postern quits.

### Settings → Usage (counts over time)

Pick **Today / 7 days / 30 days / 90 days** and **Incoming / Outgoing**.

- **Incoming**: calls to your mocks, per mock and per caller, with data returned and errors. A note appears when calls were refused by the network rules (for example an address outside **Allowed networks**).
- **Outgoing**: calls Postern made from **Requests**, per host, with bytes sent and received and errors.

Only counts and sizes are stored: never paths, query strings, headers or bodies. Sizes are body bytes, not exact network traffic. Data is kept for 90 days. **Keep usage data** turns recording off, and **Clear usage** wipes it. Each account sees only its own numbers.

---

## 11. Optional: device (MAC) address

**Settings → Mock sharing → Record device address (MAC)** adds the hardware address of the calling computer to the request log. It is **off by default**.

What it can and cannot do:

- It works only for callers on **the same network segment** that connect straight to this computer. Postern reads the address from the system's neighbour (ARP) table.
- It never works for the internet, for callers behind a router or a reverse proxy, or for calls from this computer itself. Those entries simply have no device address.
- Many phones and some laptops use a changing, private address per network, so the value can differ between networks and over time.
- Anyone can change their own device address. Treat it as a **hint to recognise a machine**, never as proof of who called. Use keys for identity.
- A device address identifies a piece of hardware, so switch this on only where that is acceptable for the people using the network.

Linux is tested. macOS and Windows use the system's `arp` command and have not been tested on real machines yet.

---

## 12. Internet access, safely

**Internet** mode lets public addresses reach mocks that **require a key**. Mocks without a key never answer public addresses. Postern does not set up your router for you.

Before you use it:

1. Keep it off unless you really need it. It switches itself off after the time you choose (1 hour by default) and does not survive a restart unless you ask it to. Switch back to **My network** yourself when you are done.
2. Give every internet-facing mock a **key per partner** and tick **Require key**. Use **Allowed networks** (one address range per line) to limit which addresses may connect.
3. **Use HTTPS.** The mock listener speaks plain HTTP, so keys would travel readable. Put a reverse proxy with a certificate in front of it and forward the router port to the proxy, not to Postern. Example with Caddy:

   ```
   mocks.example.com {
       reverse_proxy 127.0.0.1:18080
   }
   ```

   Then list the proxy's address under **Trusted proxies** (for a proxy on the same computer: `127.0.0.1`), so Postern reads the real caller address from `X-Forwarded-For` instead of the proxy's. Never list addresses you do not control: a trusted proxy decides what caller address Postern believes.
4. Forward only the mock port. Never the app port.
5. Watch **Settings → Usage** for blocked attempts and unexpected callers.

### The address to share

Postern shows the internet address next to the LAN one, so you can copy it and send it to someone:

- **Settings → Mock sharing → Internet address** holds the public address and port. **Detect** asks one public lookup service (`api.ipify.org`) for the address the internet sees and fills the box in. It only happens when you click Detect, or when you tick "Look up my public IP address once" in the dialog that appears when you switch to Internet and nothing is set yet. Nothing is looked up otherwise, and a lookup that fails never blocks anything.
- You can always type your own: a fixed IP, or a name from a dynamic-DNS service. Do not put `http://` or the port in the address box. The **port** box is the port your router forwards to this computer's mock port; leave it empty when both are the same. Port 80 is left out of the address.
- The address you enter is only shown to you. Postern never publishes it in the mock listing.
- With Internet on, each shared mock with a public path shows **Internet address** in its editor, with a **Copy** button. **Copy share note** puts a short message on the clipboard: the mock's name, its internet and LAN addresses, how to send the key (`X-Mock-Key`) and the `mock://` form. The key itself is never included: send it separately.
- A detected address is the one your **router or provider** has right now. If your provider shares one address between many customers (carrier-grade NAT, often an address starting `100.64`–`100.127` on the router's own status page), or the address changes, a port forward cannot work from outside: use a tunnel, or a dynamic-DNS name. If the address changes often, re-run Detect.

---

## 13. Settings reference

**Settings → Mock sharing**

| Setting | Meaning |
|---|---|
| **Sharing allowed up to** | Nobody / This computer only / My network / Internet. Applies at once. |
| **Status** | Whether the listener runs and on which port. "Not running: port in use" means another program has the port. |
| **Mock port** | Default 18080. Allowed: 80 or 1024-65535, and not the app's own port. Applies on **Save**. If the new port cannot be used, the old one keeps running. |
| **Internet address** | Public address and port to show when you share a link (see [section 12](#12-internet-access-safely)). **Detect** fills it in on request; you can edit it. Saved when you leave the box. |
| **Allowed networks** | One address range per line (for example `192.168.1.0/24`). Empty means any private network in My network mode. Very wide ranges such as `0.0.0.0/0` are refused. |
| **Announce on the network** | Let other Posterns find this machine (mDNS). Off by default. |
| **Find other Posterns automatically** | List machines that announce themselves. Off by default. |
| **Record device address (MAC)** | See [section 11](#11-optional-device-mac-address). Off by default. |
| **Alerts** | Desktop notification when internet access starts or ends (on by default), and an optional notice for a new caller. These are stored on this computer only. |
| **Trusted proxies** | Addresses of reverse proxies in front of Postern. Empty means none. |
| **Other Posterns** | Machines added by address. |

Only the **first account created on a computer** can change these machine-wide settings. Other accounts can still create, share and test their own mocks, and see the settings read-only.

You can set the default port for a launch with the environment variable `POSTERN_MOCK_PORT`. The settings page overrides it once saved.

---

## 14. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Status says **Not running: That port is already in use** | Another program, or a second Postern, holds the port. Find it with `ss -ltnp \| grep 18080` (Linux) and stop it, or choose another **Mock port** and Save. Run only one Postern per computer. |
| `{"error":"Not found"}` from the shared address | The mock is not shared, the Public path is empty or mistyped, the mock is disabled, or no route matched. Check `/.well-known/postern`: your mock must be listed. Routes that match nothing return the fallback instead. |
| `curl: (7) Failed to connect` from another computer | The mode is **This computer only**, or a firewall blocks the port. Switch to **My network**. On Ubuntu: `sudo ufw allow 18080/tcp`. Windows asks the first time. On macOS check System Settings → Network → Firewall. |
| `403 Not allowed from this address` | The caller is outside **Allowed networks**, or has a public address while the mode is not **Internet**. |
| `401` | The mock requires a key and none, or a wrong one, was sent. Use `X-Mock-Key`. |
| The chip says **Mock port not running** | The listener could not start, usually because the port is in use. Hover the chip, or open Settings → Mock sharing, for the reason. |
| Internet access turned itself off | That is the time limit. Choose a longer time, or "until I switch it off", when you turn it on. |
| `429` | Too many wrong keys from that address (wait a minute), or more than 300 requests per second from one address. |
| `413` | The request body is larger than 1 MB. |
| `http://name.local:18080` does not work on the other machine | `.local` names need mDNS on their system. Use the numeric address instead. |
| Mocks Postern found by discovery disappear | Multicast may be blocked. Add the machine by address. |
| Two routes appear in a new mock | Each **Add route** click adds one route. Remove the extra. |
| A friendly address answers on this computer but not from others | The path works for this computer even if the mock is not shared, as the classic address does. Others need **Visible to** and the right mode. |

---

## 15. Limits and security notes

- The mock listener serves mocks only. It has no access to requests, collections, accounts, files or settings, and it refuses paths that try to climb out of a mock, oversized headers and oversized bodies.
- Unshared and unknown paths return the same answer, so outsiders cannot learn what exists.
- Keys are compared in constant time, are not written to logs or Usage, and a lockout slows guessing.
- Caller names from headers are self-declared. Only a key label is verified.
- Responses are sent with `Content-Security-Policy: sandbox` and `nosniff`, so a mock cannot run scripts in a browser that opens it.
- Limits: 1 MB request body; the last 100 calls kept per mock; up to 20 keys per mock; 300 requests per second per address on the listener and 200 per second per mock; at most 6 parts in a public path; at most 30 manual peers.
- Not included in 0.1.x: different answers per user for the same mock, saved per-caller choices, SFTP traffic in Usage, a built-in DNS server, per-mock host names, and a stop/start switch for the listener (the mode **This computer only** is the closed state).
- Port 80 is accepted but needs extra rights on most systems and has not been tested.

---

## 16. Two-computer test checklist

Use this to confirm sharing works on your network. Computer **A** shares, computer **B** calls.

1. **A:** create the `Orders` mock with `GET /journals` returning `{"ok":true}`. Set public path `gltran/mock/orders` and tick **Visible to**.
2. **A:** from A itself, `curl http://127.0.0.1:18080/gltran/mock/orders/journals` returns `{"ok":true}`.
3. **B:** `curl http://<A>:18080/gltran/mock/orders/journals` fails to connect. This is correct: A is in **This computer only**.
4. **A:** choose **My network**. Settings → **Test my address** shows ticks.
5. **B:** the same curl now returns `{"ok":true}`. Open `http://<A>:18080/` in a browser to see the listing.
6. **A:** the request log shows B's address. Settings → Usage → Incoming counts the call.
7. **A:** add a key `b-team` and tick **Require key**. **B:** the curl without a key returns `401`; with `-H "X-Mock-Key: <key>"` returns `{"ok":true}`, and A's log shows `b-team`.
8. **B (Postern):** add `http://<A>:18080` under Other Posterns, then send a request to `mock://gltran/mock/orders/journals`. A's log shows B's username. B's Usage → Outgoing counts the call.
9. **A:** choose **This computer only**. **B**'s curl fails again at once.
10. Optional: turn on **Announce** on A and **Find other Posterns automatically** on B (both in My network mode). A appears under B's Mocks → On the network within about a minute, if the network allows multicast.
