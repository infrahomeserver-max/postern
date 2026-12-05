/* The in-app Guide: help pages (searchable) and short walkthroughs. Plain data, so it is easy to extend.
   A step's `go` names the screen its "Take me there" button opens: a module id, or 'sharing' for Settings → Mock sharing. */

export const TOUR = [
  { icon: 'home', title: 'Welcome to Postern', text: 'One workspace for testing APIs, sending files over SFTP and running mock servers. Everything you save stays on this computer, encrypted.' },
  { icon: 'api', title: 'Requests', text: 'Send REST and SOAP requests, keep them in collections, and use environments for things that change, such as the server address or a token.' },
  { icon: 'mock', title: 'Mocks', text: 'A mock is a stand-in server that answers like the real one. Build it from a sample response, a collection or a WSDL, and share it with your team when you need to.' },
  { icon: 'transfer', title: 'Transfer', text: 'Browse and move files over SFTP. Save servers as sites and Postern remembers each server\'s key, so a changed server is flagged.' },
  { icon: 'help', title: 'Help is always here', text: 'Open Help → Guide (or the Guide button on Home) for help pages, a search box and step-by-step walkthroughs. You can replay this tour from there too.' },
];

export const WALKTHROUGHS = [
  { id: 'first-request', title: 'Send your first request', time: '2 min', steps: [
    { text: 'Open Requests and click New request (Ctrl+T).', go: 'api' },
    { text: 'Choose a method, type the address, for example https://httpbin.org/get, and press Send (Ctrl+Enter).' },
    { text: 'Read the answer: status, time, size, headers and body. Use the tabs under the address for parameters, headers, authentication and a body.' },
    { text: 'Press Ctrl+S to save it into a collection so you can run it again later.' },
  ] },
  { id: 'sample-mock', title: 'Make a mock from a sample response', time: '3 min', steps: [
    { text: 'Open Mocks and choose "From a sample (anonymised)…" at the bottom of the list.', go: 'mock' },
    { text: 'Paste a real JSON or XML response. Names, numbers and text are replaced with realistic fake values, so nothing confidential is kept.' },
    { text: 'Create it. You get a mock with one route and a web address that starts with http://127.0.0.1.' },
    { text: 'Press Copy URL, then call it from Requests or any other tool. The request log at the bottom of the mock shows each call.' },
  ] },
  { id: 'share-lan', title: 'Share a mock with people on your network', time: '4 min', steps: [
    { text: 'Open the mock. Give it a public path (for example orders/demo) and a system name, and tick "Share this mock".', go: 'mock' },
    { text: 'Under "Who can connect" choose Local network. People on the same network can now reach it.', go: 'sharing' },
    { text: 'Settings → Mock sharing shows the address to give them. Press Copy on it.', go: 'sharing' },
    { text: 'Optional: open Keys on the mock and add one key per person, so the log shows who called. They send it as the X-Mock-Key header.' },
    { text: 'When you are finished, switch the mock server to Off (Home or the status bar).', go: 'home' },
  ] },
  { id: 'share-internet', title: 'Share a mock over the internet, safely', time: '6 min', steps: [
    { text: 'Open the mock, tick "Require key", and add a key under Keys. Only mocks that require a key answer from the internet.', go: 'mock' },
    { text: 'Settings → Mock sharing → Internet address: press Detect to fill in your public address (one lookup, only when you press it). You can edit it.', go: 'sharing' },
    { text: 'Choose Internet and pick how long it should stay open. It switches itself off afterwards.', go: 'sharing' },
    { text: 'Postern cannot open your router for you. Forward the mock port (18080 unless you changed it) to this computer in your router settings.' },
    { text: 'Send the person the address and their key. Use "Test my address" to check that the address answers.' },
  ] },
  { id: 'sample-erp', title: 'Try the sample ERP', time: '3 min', steps: [
    { text: 'Open Mocks and choose Workday-Mock ERP.', go: 'mock' },
    { text: 'Press "Add to my workspace". A collection and an environment appear in Requests.' },
    { text: 'In Requests, pick the new environment and send any extractor. Add simulate=500 or latency=2000 to the address to rehearse failures.', go: 'api' },
  ] },
  { id: 'backup', title: 'Back up your work', time: '1 min', steps: [
    { text: 'Open Settings → Backup & restore and download the backup file.', go: 'settings' },
    { text: 'Keep it somewhere safe. It holds collections, environments and site definitions. Saved passwords and keys are not included, so enter them again after a restore.' },
  ] },
];

export const TOPICS = [
  { id: 'start', group: 'Basics', title: 'The workspace', keys: 'home tiles rail menu layout', body: [
    'Postern opens on Home: tiles for every part, a switch for the mock server, quick actions and your recent requests. The Postern logo (or Ctrl+Shift+H) takes you back.',
    'The bar on the left switches between Home, Requests, Transfer, Mocks and Settings. SSH and Database are marked as coming soon.',
    'Settings → Interface lets Postern reopen the page you were on instead of Home.',
  ] },
  { id: 'requests', group: 'Requests', title: 'Sending requests', keys: 'rest send method url headers params body auth bearer basic oauth jwt', body: [
    'Click New request, choose the method, enter the address and press Send (Ctrl+Enter). The answer shows status, time, size, headers and the body, pretty-printed, raw or as a preview.',
    'Under the address: Params and Headers (a checkbox switches each row on or off), Auth (Basic, Bearer, API key, JWT, Digest, AWS, OAuth 1 and 2), Body (JSON, XML, forms, files, GraphQL), Scripts and Tests, and per-request Settings.',
    'The </> button turns the request into cURL, JavaScript or Python.',
  ] },
  { id: 'collections', group: 'Requests', title: 'Collections, environments and variables', keys: 'collection folder environment variable secret run import export postman openapi curl', body: [
    'A collection keeps requests in folders. Right-click it to rename, run or export it. Run collection sends every request in order and gives a pass/fail report.',
    'An environment (for example Dev and Prod) holds values you reuse. Write {{name}} in an address, header or body. Mark a value as secret to hide it. Pick the active environment at the right end of the tab bar.',
    'Built-in values: {{$guid}}, {{$timestamp}}, {{$randomName}}.',
    'Import Postman collections and environments, OpenAPI or Swagger files, and cURL commands (paste them or drop a file). Export collections as Postman v2.1.',
  ] },
  { id: 'soap', group: 'Requests', title: 'SOAP and WSDL', keys: 'soap wsdl xml envelope operation', body: [
    'Use New → Import WSDL with a web address, a file or pasted XML. Postern follows the imports and creates a collection with one ready-to-send request per operation, each with a sample envelope. Fill in the values and press Send.',
  ] },
  { id: 'mocks', group: 'Mocks', title: 'Creating mocks', keys: 'mock route template response status delay collection wsdl sample anonymised', body: [
    'Mocks → New creates an address such as http://127.0.0.1:<port>/mock/<id>. Add routes: a method and a path (use :name for a part that varies and * for anything), a status, headers, a delay and a body.',
    'Fastest ways to start: "From a sample (anonymised)…" turns a real response into safe fake data, "From a collection…" mocks the requests you already have, and "From a WSDL (SOAP)…" mocks a SOAP service.',
    'Bodies can use {{params.id}}, {{query.q}}, {{headers.x-token}}, {{body.name}}, {{soap.operation}}, {{$guid}}, {{$timestamp}}, {{$randomInt}}, {{$randomName}} and {{$randomEmail}}.',
    'Routes are checked from the top and the first match wins. Anything that matches nothing gets the fallback response. The request log under the editor shows every call.',
  ] },
  { id: 'sharing', group: 'Mocks', title: 'Sharing mocks', keys: 'share lan internet off local key public path address network team', body: [
    'Every mock has a local address that works only on this computer. To share, give the mock a public path and a system name and tick "Share this mock". Shared addresses use the mock port (18080 unless you change it) and stay the same between runs.',
    'Who can connect: Off (nothing listens), This computer only, Local network, or Internet. The switch is on Home, in the mock editor, in Settings → Mock sharing and in the status bar. It applies at once.',
    'Keys: add one key per person or team under Keys. They send it as the X-Mock-Key header, and the log then shows who called. Tick "Require key" to refuse callers without one.',
    'Internet is off by default and switches itself off after the time you choose. Only keyed mocks answer from the internet, and you must forward the port on your router yourself.',
    'Inside Postern you can use mock://your/path as an address. It looks on this computer first, then on other Posterns it knows.',
  ] },
  { id: 'sftp', group: 'Transfer', title: 'SFTP transfers', keys: 'sftp ssh key password agent site host upload download', body: [
    'Use Quick connect (host, port, user, secret) or save a site in the Site Manager and double-click it. Sign in with a password, a private key, your SSH agent, or a password plus one-time code.',
    'The first connection pins the server\'s key. If it ever changes, the connection is blocked with a warning. Accept the new key only if you know the server was rebuilt.',
    'The left pane is your computer and the right pane is the server. Drag files across, or double-click a file. Right-click for more actions. Timeouts and parallel transfers are in Settings → Network.',
  ] },
  { id: 'data', group: 'Your data', title: 'Backups, security and updates', keys: 'backup restore encrypt password update security data folder', body: [
    'Everything you save is encrypted on this computer. Postern contacts only the servers you ask it to, plus github.com when you check for updates.',
    'Settings → Backup & restore downloads one file with collections, environments and site definitions. Saved passwords and keys are not included. For a full copy, close Postern and copy the data folder (Settings → About shows where it is).',
    'Settings → About & updates checks for a new version at most once a day if you leave that on. The update is downloaded from GitHub, checked against its SHA-256 and installed with your system\'s package manager.',
  ] },
  { id: 'shortcuts', group: 'Basics', title: 'Keyboard shortcuts', keys: 'keys shortcut hotkey ctrl', body: [
    'Ctrl+T new request, Ctrl+Enter send, Ctrl+S save, Ctrl+Shift+H Home, Ctrl+1 Requests, Ctrl+2 Transfer, Ctrl+3 Mocks, Ctrl+, Settings. On a Mac use Cmd. The full list is in Help → Keyboard shortcuts.',
  ] },
  { id: 'trouble', group: 'Help', title: 'When something does not work', keys: 'problem error fix cannot reach refused timeout update password copy', body: [
    'A shared mock cannot be reached: check the mock server is not Off, the mock is ticked "Share this mock", and the mode is Local network or Internet. Try "Test my address" in Settings → Mock sharing.',
    'Nobody outside can reach it: the router must forward the mock port to this computer, the mock must require a key, and Internet must be on.',
    'An update did not install: the dialog shows the exact command to install the downloaded file yourself, with a Copy command button.',
    'A server\'s key changed in Transfer: it is blocked on purpose. Accept it only if you know the server was rebuilt.',
  ] },
];

const norm = (s) => String(s || '').toLowerCase();
/** Help pages and walkthroughs matching every word typed. */
export function searchGuide(q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return { topics: TOPICS, walks: WALKTHROUGHS };
  const has = (hay) => words.every((w) => hay.includes(w));
  return {
    topics: TOPICS.filter((t) => has(norm([t.title, t.group, t.keys, ...t.body].join(' ')))),
    walks: WALKTHROUGHS.filter((w) => has(norm([w.title, ...w.steps.map((s) => s.text)].join(' ')))),
  };
}
