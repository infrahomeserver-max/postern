/* The in-app Guide: help pages (searchable) and short walkthroughs. Plain data, so it is easy to extend.
   A step's `go` names the screen its "Take me there" button opens: a module id, or 'sharing' for Settings → Mock sharing. */

export const TOUR = [
  { title: 'Welcome to Postern', text: 'One workspace for testing APIs, sending files over SFTP and running mock servers. Everything you save stays on this computer, encrypted. This 1-minute tour points at the real buttons.' },
  { target: 'home', title: 'The Postern logo is Home', text: 'Click it any time to come back to the start page: your parts, the mock server switch and recent requests.' },
  { go: 'api', target: 'nav-api', title: 'Requests', text: 'Send REST and SOAP requests here, keep them in collections, and use environments for things that change, such as the server address or a token.' },
  { go: 'mock', target: 'nav-mock', title: 'Mocks', text: 'A mock is a stand-in server that answers like the real one. You can share it with your team when you need to.' },
  { target: 'mock-new', title: 'Make a mock', text: 'The + button offers a blank mock, one made from a collection, a WSDL, a recording of the real API, or a sample response with the private data replaced by fake values.' },
  { target: 'mock-picker', title: 'Your mocks', text: 'This panel lists your folders, mocks and their routes, Drag a mock into a folder, or a route onto another mock.' },
  { go: 'sftp', target: 'nav-sftp', title: 'Transfer', text: 'Browse and move files over SFTP. Save servers as sites; Postern remembers each server\'s key, so a changed server is flagged.' },
  { target: 'nav-guide', title: 'Help is always here', text: 'The Guide has searchable help pages and walkthroughs that point at the real buttons, like this tour. You can replay this tour from there.' },
  { go: 'home', target: 'home-mock', title: 'The mock server switch', text: 'The most that Postern will share: Nobody, This computer only, My network or Internet. It starts at Nobody every time, so nothing is shared until you choose.' },
];

/* Each step: go = screen to open first ('sharing' = Settings → Mock sharing), target = name(s) of the element to point at (a|b = first one found). */
export const GROUPS = ['Getting started', 'Requests', 'Mocks', 'Transfer', 'Your data', 'Help'];
/* A step with click: true waits for you to press the ringed button (Next also works). Text stays short: the screen does the teaching. */
export const WALKTHROUGHS = [
  { id: 'first-request', group: 'Requests', title: 'Send your first request', time: '2 min', steps: [
    { go: 'api', target: 'req-new|req-url', click: true, title: 'Open a request', text: 'Click New request (or click the address box of the one that is open).' },
    { target: 'req-url', title: 'Type the address', text: 'Choose a method and type an address, for example https://httpbin.org/get.' },
    { target: 'req-send', click: true, title: 'Send it', text: 'Click Send. The answer shows status, time, size, headers and body.' },
    { target: 'req-save', title: 'Keep it', text: 'Save puts it in a collection so you can run it again.' },
  ] },
  { id: 'envs', group: 'Requests', title: 'Use an environment for the server address', time: '1 min', steps: [
    { go: 'api', target: 'req-env|req-new', title: 'Pick an environment', text: 'An environment holds values that change, such as the server address or a token. Choose one here.' },
    { target: 'req-url', title: 'Use its values', text: 'Write {{baseUrl}} (any variable name) in the address. Postern fills it in when you send.' },
  ] },
  { id: 'sample-mock', group: 'Mocks', title: 'Make a mock from a sample response', time: '3 min', steps: [
    { go: 'mock', target: 'mock-new', click: true, title: 'Open the New menu', text: 'Click +, then choose "From a sample response…".' },
    { title: 'Paste a real response', text: 'Paste a JSON or XML response and press "Review fields". Each field shows what it becomes (name, email, amount, date…). Change any type, pick how many records you want, then create the mock. A list becomes as many records as you ask for. You can also press "Mock this response" under any response in Requests.' },
    { target: 'mock-copy', click: true, title: 'Copy its address', text: 'Click the copy icon of a route: the full address, a cURL command, a mock:// address, or open it straight in Requests.' },
    { target: 'mock-log', title: 'Watch the calls', text: 'Each call shows up in the request log as it arrives.' },
  ] },
  { id: 'record-mock', group: 'Mocks', title: 'Make a mock by recording a real API', time: '3 min', steps: [
    { go: 'mock', target: 'mock-new', click: true, title: 'Open the New menu', text: 'Click +, then choose "Real API, by recording it…".' },
    { target: 'rec-url|mock-new', title: 'Type the address', text: 'The part that all your calls share, for example https://api.example.com/v1. Then press Start recording.' },
    { title: 'Make your calls', text: 'Send them from Requests as always, or let your own program use the address shown on the page. They reach the real system. A red "Recording" sign stays in the status bar.' },
    { target: 'rec-stop|mock-new', click: true, title: 'Stop and review', text: 'Each address becomes one route. Untick what you do not need and open a row to see its answers.' },
    { target: 'rec-save|mock-new', title: 'Save', text: 'Names, ids and amounts are swapped for made-up ones unless you untick that. Save as a new mock or add to one you have.' },
  ] },
  { id: 'try-failures', group: 'Mocks', title: 'Test failures, empty reports and paging', time: '4 min', steps: [
    { go: 'mock', target: 'mock-scenarios|mock-new', title: 'Examples', text: 'Select a route. Its own answer is "Data". Examples are the other answers the real system can give.' },
    { target: 'mock-add-failures', click: true, title: 'Add the usual failures', text: 'Click "Add common errors": 404, 429, 500 and 503.' },
    { target: 'mock-add-nodata', click: true, title: 'An empty report', text: 'Click Add "No data": your response with the records removed, a 200 with only empty tags.' },
    { target: 'mock-scenarios', title: 'Switch on by itself', text: 'In an example, Add condition, for example XML tag Worker_ID is 0. Matching requests get that example.' },
    { target: 'mock-scenarios', title: 'Or choose per call', text: 'Add ?mockExample=Server error to a request. ?mockStatus=503 and ?mockDelay=2000 work too.' },
    { target: 'mock-paging', title: 'Paging', text: 'Tick Paging, set total and page size, and wrap one record in {{#each records}} … {{/each}}. The preview lists each page.' },
    { target: 'mock-log', title: 'See which one answered', text: 'The log names the example used for each call.' },
  ] },
  { id: 'share-lan', group: 'Mocks', title: 'Share a mock with people on your network', time: '4 min', steps: [
    { go: 'mock', target: 'mock-sharing|mock-new', click: true, title: 'Open Share', text: 'Select a mock and click Share (the globe). Its steps are numbered in the order you set them up.' },
    { open: 'mock-sharing', target: 'mock-reach', title: 'Visible to: My network', text: 'Click My network. Only this mock becomes reachable.' },
    { open: 'mock-sharing', target: 'mock-path', title: 'Give it a public path', text: 'Type a path such as orders/demo. Others add it to your address.' },
    { open: 'mock-sharing', target: 'mock-mode', title: 'The server limit', text: 'Postern raised this to My network when you chose it above. It is the most the server shares for all mocks; change it in Settings → Mock sharing.' },
    { go: 'sharing', target: 'net-address|net-test', title: 'The address to give them', text: 'Copy the address here. "Test my address" checks that it answers.' },
    { go: 'home', target: 'home-mock', title: 'Switch it back afterwards', text: 'When you are done, set the server to Nobody. Postern also starts at Nobody every time.' },
  ] },
  { id: 'share-internet', group: 'Mocks', title: 'Share a mock over the internet, safely', time: '6 min', steps: [
    { go: 'mock', target: 'mock-sharing|mock-new', click: true, title: 'Open Share', text: 'Select the mock and click Share (the globe).' },
    { open: 'mock-sharing', target: 'mock-reach', title: 'Visible to: Public', text: 'Click Public. A key is required and created for you.' },
    { open: 'mock-sharing', target: 'mock-keys', title: 'A key per person', text: 'Add one key for each person you will send the address to.' },
    { go: 'sharing', target: 'net-detect|net-address', title: 'Find your public address', text: 'Click Detect. This is the only time Postern looks it up.' },
    { go: 'mock', open: 'mock-sharing', target: 'mock-mode', title: 'Allow Internet', text: 'Pick Internet and how long it stays open. It switches itself off afterwards.' },
    { title: 'Open your router', text: 'Postern cannot do this. In your router, forward the mock port (18080 unless changed) to this computer.' },
    { go: 'sharing', target: 'net-test', title: 'Test the address', text: 'Click "Test my address", then send the person the address and their key.' },
  ] },
  { id: 'sample-erp', group: 'Mocks', title: 'Try the sample ERP', time: '3 min', steps: [
    { go: 'mock', target: 'mock-new', click: true, title: 'Open the sample', text: 'Click +, then choose “Sample ERP (dummy data)…”.' },
    { target: 'sample-add', click: true, title: 'Add it to your workspace', text: 'Click "Add to my workspace". Two collections and an environment are added to Requests.' },
    { go: 'api', target: 'req-env|nav-api', title: 'It is ready in Requests', text: 'The environment is already selected. Run "Get token", then any extractor. Add simulate=500 or latency=2000 to the address to rehearse failures.' },
  ] },
  { id: 'sftp-connect', group: 'Transfer', title: 'Connect to an SFTP server', time: '2 min', steps: [
    { go: 'sftp', target: 'sftp-quick|nav-sftp', title: 'Quick connect', text: 'Type the host, user name and password.' },
    { target: 'sftp-quick', title: 'Keep it as a site', text: 'Tick "Save as site" to reuse it. The password is stored encrypted, and Postern flags a server whose key changes.' },
  ] },
  { id: 'backup', group: 'Your data', title: 'Back up your work', time: '1 min', steps: [
    { go: 'settings', target: 'set-backup', click: true, title: 'Open Backup & restore', text: 'Click it. Copies are made every day; download a backup file to keep one somewhere else.' },
    { title: 'Keep it safe', text: 'It holds collections, environments and site definitions. Saved passwords and keys are not included.' },
  ] },
  { id: 'check-updates', group: 'Help', title: 'Check for updates', time: '1 min', steps: [
    { go: 'settings', target: 'set-about', click: true, title: 'Open About & updates', text: 'Click it to see your version.' },
    { title: 'Check for updates', text: 'Press "Check for updates". A newer version is downloaded and checked before you are asked to install it.' },
  ] },
];

export const TOPICS = [
  { id: 'start', group: 'Getting started', title: 'The workspace', keys: 'home tiles rail menu layout', body: [
    'Postern opens on Home: tiles for every part, a switch for the mock server, quick actions and your recent requests. The Postern logo (or Ctrl+Shift+H) takes you back to Home.',
    'The bar on the left switches between Requests, Transfer, Mocks, the Guide and Settings. The version number under your profile icon opens About and updates. SSH and a Database client are planned.',
    'Settings → Interface lets Postern reopen the page you were on instead of Home.',
  ] },
  { id: 'requests', group: 'Requests', title: 'Sending requests', keys: 'rest send method url headers params body auth bearer basic oauth jwt', body: [
    'Click New request, choose the method, enter the address and press Send (Ctrl+Enter). The answer shows status, time, size, headers and the body, pretty-printed, raw or as a preview.',
    'Under the address: Params and Headers (a checkbox switches each row on or off), Auth (Basic, Bearer, API key, JWT, Digest, AWS, OAuth 1 and 2), Body (JSON, XML, forms, files, GraphQL), Scripts and Tests, and per-request Settings.',
    'The </> button turns the request into cURL, JavaScript or Python.',
  ] },
  { id: 'collections', group: 'Requests', title: 'Collections, environments and variables', keys: 'collection folder environment variable secret run import export openapi curl', body: [
    'A collection keeps requests in folders. Right-click it to rename, run or export it. Run collection sends every request in order and gives a pass/fail report.',
    'An environment (for example Dev and Prod) holds values you reuse. Write {{name}} in an address, header or body. Mark a value as secret to hide it. Pick the active environment at the right end of the tab bar.',
    'Built-in values: {{$guid}}, {{$timestamp}}, {{$randomName}}.',
    'Import collection and environment files, OpenAPI or Swagger files, and cURL commands (paste them or drop a file). Export collections as v2.1 JSON.',
  ] },
  { id: 'soap', group: 'Requests', title: 'SOAP and WSDL', keys: 'soap wsdl xml envelope operation', body: [
    'Use New → Import WSDL with a web address, a file or pasted XML. Postern follows the imports and creates a collection with one ready-to-send request per operation, each with a sample envelope. Fill in the values and press Send.',
  ] },
  { id: 'mocks', group: 'Mocks', title: 'Creating mocks', keys: 'mock route template response status delay collection wsdl sample anonymised', body: [
    'Mocks → New → Blank mock creates an address such as http://127.0.0.1:<port>/mock/<id>. Add routes: a method and a path (use :name for a part that varies and * for anything), a status, headers, a delay and a body.',
    'Fastest ways to start, all in the New menu: "From a sample (anonymised)…" turns a real response into safe fake data, "From a collection…" mocks the requests you already have, and "From a WSDL (SOAP)…" mocks a SOAP service.',
    'Bodies can use {{params.id}}, {{query.q}}, {{headers.x-token}}, {{body.name}}, {{soap.operation}}, {{$guid}}, {{$timestamp}}, {{$randomInt}}, {{$randomName}} and {{$randomEmail}}.',
    'Routes are checked from the top and the first match wins. Anything that matches nothing gets the fallback response. The request log under the editor shows every call.',
  ] },
  { id: 'scenarios', group: 'Mocks', title: 'Examples, empty results and paging', keys: 'example scenario failure 404 429 500 empty no data tags workday raas paging pagination offset limit page status delay condition', body: [
    'A route\'s own answer is its default, called Data. Add examples for the other things the real system does: an empty report (200 with no records), 404, 429, 500 or 503. "Add common errors" adds the common ones. The scenario marked Active answers every call.',
    'To choose per call without editing anything, add ?mockExample=Name or the header X-Mock-Example. ?mockStatus=503 and ?mockDelay=2000 change the status or delay of any call.',
    'An example can switch on by itself when the request matches, for example when the XML tag Worker_ID equals 0, or a query value is missing. A 200 with only empty tags and a 200 with data are told apart by what the response body holds; the log shows which scenario answered.',
    'Paging: tick Paging on a route, set the total records and page size, and wrap one record in {{#each records}} … {{/each}}. Callers send offset and limit (or page and pageSize). The last page is short, and calls past the end get the scenario marked Empty result.',
  ] },
  { id: 'sharing', group: 'Mocks', title: 'Sharing mocks', keys: 'share lan internet off local key public path address network team', body: [
    'Every mock has a local address that works only on this computer. To share, open Share on the mock, choose who it is Visible to and give it a public path and a system name. Shared addresses use the mock port (18080 unless you change it) and stay the same between runs.',
    'Sharing has two parts. Each mock has Visible to (Private, My network or Public). The server has an upper limit, "Sharing allowed up to" in Settings → Mock sharing: Nobody, This computer only, My network or Internet. A mock is reachable only when both allow it. Choosing My network on a mock raises the limit for you; Public asks first. Lowering a mock never changes the limit. The limit starts at Nobody every time unless you tick "Remember the sharing level" in Settings → Mock sharing.',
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
    'Settings → Backup & restore keeps an encrypted copy of everything once a day on this computer, and downloads a backup file to keep elsewhere. Passwords and tokens are left out of the file unless you include them; then the whole file is locked with a password you choose.',
    'Settings → About & updates checks for a new version at most once a day if you leave that on. The update is downloaded from GitHub, checked against its SHA-256 and installed with your system\'s package manager.',
  ] },
  { id: 'shortcuts', group: 'Getting started', title: 'Keyboard shortcuts', keys: 'keys shortcut hotkey ctrl', body: [
    'Ctrl+T new request, Ctrl+Enter send, Ctrl+S save, Ctrl+Shift+H Home, Ctrl+1 Requests, Ctrl+2 Transfer, Ctrl+3 Mocks, Ctrl+, Settings. On a Mac use Cmd. The full list is in Help → Keyboard shortcuts.',
  ] },
  { id: 'trouble', group: 'Help', title: 'When something does not work', keys: 'problem error fix cannot reach refused timeout update password copy', body: [
    'A shared mock cannot be reached: check the server limit is not Nobody, the mock is Visible to My network or Public, and the limit is My network or Internet. Try "Test my address" in Settings → Mock sharing.',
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
