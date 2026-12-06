/* The in-app Guide: help pages (searchable) and short walkthroughs. Plain data, so it is easy to extend.
   A step's `go` names the screen its "Take me there" button opens: a module id, or 'sharing' for Settings → Mock sharing. */

export const TOUR = [
  { title: 'Welcome to Postern', text: 'One workspace for testing APIs, sending files over SFTP and running mock servers. Everything you save stays on this computer, encrypted. This 1-minute tour points at the real buttons.' },
  { target: 'home', title: 'The Postern logo is Home', text: 'Click it any time to come back to the start page: your parts, the mock server switch and recent requests.' },
  { go: 'api', target: 'nav-api', title: 'Requests', text: 'Send REST and SOAP requests here, keep them in collections, and use environments for things that change, such as the server address or a token.' },
  { go: 'mock', target: 'nav-mock', title: 'Mocks', text: 'A mock is a stand-in server that answers like the real one. You can share it with your team when you need to.' },
  { target: 'mock-new', title: 'Make a mock', text: 'New offers a blank mock, one made from a collection, a WSDL, or a sample response with the private data replaced by fake values.' },
  { target: 'mock-picker', title: 'Switch between mocks', text: 'This menu lists your mocks, the sample ERP and the mocks other people share on your network.' },
  { go: 'sftp', target: 'nav-sftp', title: 'Transfer', text: 'Browse and move files over SFTP. Save servers as sites; Postern remembers each server\'s key, so a changed server is flagged.' },
  { target: 'nav-guide', title: 'Help is always here', text: 'The Guide has searchable help pages and walkthroughs that point at the real buttons, like this tour. You can replay this tour from there.' },
  { go: 'home', target: 'home-mock', title: 'The mock server switch', text: 'The most that Postern will share: Nobody, This computer only, My network or Internet. It starts at Nobody every time, so nothing is shared until you choose.' },
];

/* Each step: go = screen to open first ('sharing' = Settings → Mock sharing), target = name(s) of the element to point at (a|b = first one found). */
export const WALKTHROUGHS = [
  { id: 'first-request', title: 'Send your first request', time: '2 min', steps: [
    { go: 'api', target: 'req-new|req-url', title: 'Open a request', text: 'Open Requests and click New request (Ctrl+T).' },
    { target: 'req-url', title: 'Type the address', text: 'Choose a method and type the address, for example https://httpbin.org/get.' },
    { target: 'req-send', title: 'Send it', text: 'Press Send (Ctrl+Enter). The answer shows status, time, size, headers and body. The tabs under the address hold parameters, headers, authentication and a body.' },
    { target: 'req-save', title: 'Keep it', text: 'Press Save (Ctrl+S) to put it in a collection so you can run it again later.' },
  ] },
  { id: 'sample-mock', title: 'Make a mock from a sample response', time: '3 min', steps: [
    { go: 'mock', target: 'mock-new', title: 'Open the New menu', text: 'Press New and choose "From a sample (anonymised)…".' },
    { title: 'Paste a real response', text: 'Paste a real JSON or XML response. Names, numbers and text are replaced with realistic fake values, so nothing confidential is kept. Press "Generate preview", check it, then create the mock.' },
    { target: 'mock-copy', title: 'Copy its address', text: 'The new mock has an address starting with http://127.0.0.1. Press Copy URL and call it from Requests or any other tool.' },
    { target: 'mock-log', title: 'Watch the calls', text: 'The request log shows each call as it arrives.' },
  ] },
  { id: 'share-lan', title: 'Share a mock with people on your network', time: '4 min', steps: [
    { go: 'mock', target: 'mock-sharing|mock-new', title: 'Open Sharing', text: 'Open a mock (use New if you have none) and press Sharing. Its steps are numbered in the order you set them up.' },
    { open: 'mock-sharing', target: 'mock-reach', title: 'Visible to: My network', text: 'Choose My network. Only this mock becomes reachable by people on your network. Your other mocks stay Only me.' },
    { open: 'mock-sharing', target: 'mock-path', title: 'Give it a public path', text: 'Type a public path, for example orders/demo, and a system name. The path is what others add to your address.' },
    { open: 'mock-sharing', target: 'mock-mode', title: 'Allow sharing on the server', text: 'Pick My network here. This is the most Postern will share for all mocks; each mock still decides for itself.' },
    { go: 'sharing', target: 'net-address|net-test', title: 'The address to give them', text: 'Settings → Mock sharing shows your addresses with Copy buttons. "Test my address" checks that they answer.' },
    { go: 'mock', open: 'mock-sharing', target: 'mock-keys', title: 'Optional: add keys', text: 'In Sharing step 3, add one key per person, so the log shows who called. They send it as the X-Mock-Key header.' },
    { go: 'home', target: 'home-mock', title: 'Set it back to Nobody afterwards', text: 'When you are finished, set the mock server to Nobody here, in Sharing or in the status bar. Postern also starts at Nobody every time unless you ask it to remember.' },
  ] },
  { id: 'try-failures', title: 'Test failures, empty reports and paging', time: '4 min', steps: [
    { go: 'mock', target: 'mock-scenarios|mock-new', title: 'Scenarios', text: 'Open a mock and select a route (use New if you have none). The route\'s own answer is Data. Scenarios are the other answers the real system can give. The dot marks the Active one.' },
    { target: 'mock-scenarios', title: 'Add the usual failures', text: 'Press "Add standard failures" for 404, 429, 500 and 503. Select one to change its status, headers or body.' },
    { target: 'mock-scenarios', title: 'An empty report with status 200', text: 'Press "Add No data". It copies your response with the records taken out, so only the empty wrapper tags remain, like a report with no rows.' },
    { target: 'mock-scenarios', title: 'Switch on by itself', text: 'In a scenario, Add condition, for example XML tag Worker_ID is 0. Matching requests then get that scenario; all others get the Active one.' },
    { target: 'mock-scenarios', title: 'Or choose per call', text: 'Add ?mockScenario=Server error to any request, or the header X-Mock-Scenario. ?mockStatus=503 and ?mockDelay=2000 change one call without editing anything.' },
    { target: 'mock-paging', title: 'Paging', text: 'Tick Paging, set the total records and page size, and put one record inside {{#each records}} … {{/each}}. The preview lists each page. The last page is short, and past it the scenario marked Empty result answers.' },
    { target: 'mock-log', title: 'See which one answered', text: 'The log shows the scenario that answered each call.' },
  ] },
  { id: 'share-internet', title: 'Share a mock over the internet, safely', time: '6 min', steps: [
    { go: 'mock', open: 'mock-sharing', target: 'mock-reach|mock-new', title: 'Visible to: Anyone online', text: 'Choose Anyone online. A key becomes required automatically, and only mocks set like this answer callers from the internet.' },
    { open: 'mock-sharing', target: 'mock-keys', title: 'Add a key per person', text: 'Add a key for each person you will send the address to.' },
    { go: 'sharing', target: 'net-detect|net-address', title: 'Find your public address', text: 'Press Detect to fill in your public address. This is the only time Postern looks it up, and only when you press it. You can edit it.' },
    { go: 'mock', open: 'mock-sharing', target: 'mock-mode', title: 'Allow Internet', text: 'Pick Internet and choose how long it stays open. It switches itself off afterwards.' },
    { title: 'Open your router', text: 'Postern cannot open your router for you. In your router settings, forward the mock port (18080 unless you changed it) to this computer.' },
    { go: 'sharing', target: 'net-test', title: 'Test the address', text: 'Press "Test my address". Then send the person the address and their key.' },
  ] },
  { id: 'sample-erp', title: 'Try the sample ERP', time: '3 min', steps: [
    { go: 'mock', target: 'mock-picker', title: 'Open the sample', text: 'Open this menu and choose Workday-Mock ERP.' },
    { title: 'Add it to your workspace', text: 'Press "Add to my workspace". A collection and an environment appear in Requests.' },
    { go: 'api', target: 'nav-api', title: 'Use it in Requests', text: 'Pick the new environment and send any extractor. Add simulate=500 or latency=2000 to the address to rehearse failures.' },
  ] },
  { id: 'backup', title: 'Back up your work', time: '1 min', steps: [
    { go: 'settings', target: 'set-backup', title: 'Open Backup & restore', text: 'Download the backup file here.' },
    { title: 'Keep it safe', text: 'It holds collections, environments and site definitions. Saved passwords and keys are not included, so enter them again after a restore.' },
  ] },
];

export const TOPICS = [
  { id: 'start', group: 'Basics', title: 'The workspace', keys: 'home tiles rail menu layout', body: [
    'Postern opens on Home: tiles for every part, a switch for the mock server, quick actions and your recent requests. The Postern logo (or Ctrl+Shift+H) takes you back to Home.',
    'The bar on the left switches between Requests, Transfer, Mocks, the Guide and Settings. The version number under your profile icon opens About and updates. SSH and a Database client are planned.',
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
    'Mocks → New → Blank mock creates an address such as http://127.0.0.1:<port>/mock/<id>. Add routes: a method and a path (use :name for a part that varies and * for anything), a status, headers, a delay and a body.',
    'Fastest ways to start, all in the New menu: "From a sample (anonymised)…" turns a real response into safe fake data, "From a collection…" mocks the requests you already have, and "From a WSDL (SOAP)…" mocks a SOAP service.',
    'Bodies can use {{params.id}}, {{query.q}}, {{headers.x-token}}, {{body.name}}, {{soap.operation}}, {{$guid}}, {{$timestamp}}, {{$randomInt}}, {{$randomName}} and {{$randomEmail}}.',
    'Routes are checked from the top and the first match wins. Anything that matches nothing gets the fallback response. The request log under the editor shows every call.',
  ] },
  { id: 'scenarios', group: 'Mocks', title: 'Scenarios, empty results and paging', keys: 'scenario failure 404 429 500 empty no data tags workday raas paging pagination offset limit page status delay condition', body: [
    'A route\'s own answer is its default, called Data. Add scenarios for the other things the real system does: an empty report (200 with no records), 404, 429, 500 or 503. "Add standard failures" adds the common ones. The scenario marked Active answers every call.',
    'To choose per call without editing anything, add ?mockScenario=Name or the header X-Mock-Scenario. ?mockStatus=503 and ?mockDelay=2000 change the status or delay of any call.',
    'A scenario can switch on by itself when the request matches, for example when the XML tag Worker_ID equals 0, or a query value is missing. A 200 with only empty tags and a 200 with data are told apart by what the response body holds; the log shows which scenario answered.',
    'Paging: tick Paging on a route, set the total records and page size, and wrap one record in {{#each records}} … {{/each}}. Callers send offset and limit (or page and pageSize). The last page is short, and calls past the end get the scenario marked Empty result.',
  ] },
  { id: 'sharing', group: 'Mocks', title: 'Sharing mocks', keys: 'share lan internet off local key public path address network team', body: [
    'Every mock has a local address that works only on this computer. To share, open the Sharing panel of the mock, choose who it is Visible to and give it a public path and a system name. Shared addresses use the mock port (18080 unless you change it) and stay the same between runs.',
    'Sharing has two parts. Each mock has Visible to (Only me, My network or Anyone online). The server has an upper limit: Nobody, This computer only, My network or Internet. A mock is reachable only when both allow it. The limit starts at Nobody every time unless you tick "Remember the sharing level" in Settings → Mock sharing.',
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
    'A shared mock cannot be reached: check the server limit is not Nobody, the mock is Visible to My network or Anyone online, and the limit is My network or Internet. Try "Test my address" in Settings → Mock sharing.',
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
