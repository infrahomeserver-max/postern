// What the Insert menu of a response body offers. `show` is an example of what a call gives; without it the example is made fresh by the same code the mock server uses.
import { dynamic } from '../../../../server/fakedata.js';
const day = (n) => { const d = new Date(Date.UTC(new Date().getUTCFullYear(), n < 0 ? 0 : 11, n < 0 ? 1 : 31)); return d.toISOString().slice(0, 10); };
const A = day(-1), B = day(1);
export const PLACEHOLDERS = [
  ['From the request', [
    ['Part of the path', '{{params.id}}', '/users/42 → 42'],
    ['Query parameter', '{{query.status}}', '?status=open → open'],
    ['Header', '{{headers.x-request-id}}', 'the X-Request-Id that was sent'],
    ['Field of a JSON body', '{{body.user.name}}', '{"user":{"name":"Mia"}} → Mia'],
    ['Tag of an XML body', '{{xml.Worker_ID}}', '<Worker_ID>7</Worker_ID> → 7'],
    ['SOAP operation', '{{soap.operation}}', 'GetWorker'],
    ['Claim of the bearer token', '{{jwt.claims.sub}}', 'the “sub” of the token, not checked'],
    ['Method and path', '{{method}} {{path}}', 'GET /users/42'],
    ['Address of this mock', '{{mock.url}}', 'for links in the answer that lead back to the mock'],
    ['The whole request', '{{echo}}', 'all of it as JSON; use it alone'],
  ]],
  ['People and companies', [
    ['Full name', '{{$name}}'], ['Name from one region', '{{$name indian}}'], ['First name', '{{$firstName}}'], ['Last name', '{{$lastName}}'],
    ['E-mail', '{{$email}}'], ['Phone', '{{$phone}}'], ['City', '{{$city}}'], ['Company', '{{$company}}'],
  ]],
  ['Numbers and ids', [
    ['Whole number from 1 to 100', '{{$int 1 100}}'], ['Number with leading zeros', '{{$int 1 99999 5}}'], ['Amount with 2 decimals', '{{$amount 10 5000 2}}'],
    ['Unique id', '{{$guid}}'], ['Unique id without dashes', '{{$guid plain}}'], ['One of a list', '{{$pick open|closed|on hold}}'],
  ]],
  ['Dates', [
    ['Day in a range', `{{$date ${A} ${B}}}`], ['Day in the range the caller asks for', `{{$date ${A} ${B} from=from to=to}}`, '?from=2026-03-01&to=2026-03-31 → a day in March'],
    ['Last working day of a month', `{{$date ${A} ${B} rule=lastwork}}`], ['15th of a month', `{{$date ${A} ${B} day=15}}`],
    ['Now, as date and time', '{{$isoTimestamp}}'], ['Now, in seconds', '{{$timestamp}}'],
  ]],
  ['Lists (needs Paging on, under Advanced)', [
    ['Repeat for each record', '{{#each records}}\n{ "id": {{@n}} }{{@comma}}\n{{/each}}', 'one block for each record'],
    ['Record number', '{{@n}}', '1, 2, 3 …'], ['Record number with zeros', '{{@n:5}}', '00001, 00002 …'], ['Comma, not after the last', '{{@comma}}', 'inside the repeated part'],
    ['Total records', '{{page.total}}', '500'], ['Records in this answer', '{{page.count}}', '100'], ['Are there more?', '{{page.hasMore}}', 'true'], ['Next offset', '{{page.nextOffset}}', '100'],
  ]],
].map(([group, items]) => ({ group, items: items.map(([label, token, show]) => ({ label, token, show })) }));
export const exampleOf = (p) => p.show || p.token.replace(/\{\{\s*(\$[^{}]+?)\s*\}\}/g, (_, k) => dynamic(k));
export const findPlaceholders = (q) => { const w = q.trim().toLowerCase(); return PLACEHOLDERS.map((g) => ({ ...g, items: g.items.filter((p) => !w || (p.label + ' ' + p.token + ' ' + g.group).toLowerCase().includes(w)) })).filter((g) => g.items.length); };
