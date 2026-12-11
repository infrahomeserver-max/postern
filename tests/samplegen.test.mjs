import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, build, classify, fieldsOf, previewValue, compareShapes, fillTemplate } from '../web/src/modules/mock/samplegen.js';

const XML = `<?xml version='1.0' encoding='UTF-8'?>
<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Body>
<wd:Report_Data xmlns:wd="urn:com.workday.report/Journal_Lines">
  <wd:Report_Entry><wd:Journal_Number>JE-2025-004871</wd:Journal_Number><wd:Worker>Rina Das (10482)</wd:Worker><wd:Email>rina.das@acme.in</wd:Email><wd:Amount>184250.75</wd:Amount><wd:Currency>INR</wd:Currency><wd:Status>Posted</wd:Status><wd:Posting_Date>2025-03-14</wd:Posting_Date></wd:Report_Entry>
  <wd:Report_Entry><wd:Journal_Number>JE-2025-004872</wd:Journal_Number><wd:Worker>Amit Sharma (10483)</wd:Worker><wd:Email>amit@acme.in</wd:Email><wd:Amount>1200.00</wd:Amount><wd:Currency>INR</wd:Currency><wd:Status>Posted</wd:Status><wd:Posting_Date>2025-03-20</wd:Posting_Date></wd:Report_Entry>
  <wd:Report_Entry><wd:Journal_Number>JE-2025-004873</wd:Journal_Number><wd:Worker>Meera Iyer (10484)</wd:Worker><wd:Email>meera@acme.in</wd:Email><wd:Amount>77.10</wd:Amount><wd:Currency>INR</wd:Currency><wd:Status>Posted</wd:Status><wd:Posting_Date>2025-03-02</wd:Posting_Date></wd:Report_Entry>
</wd:Report_Data></env:Body></env:Envelope>`;
const JSONS = JSON.stringify({ total: 3, data: [
  { journalNumber: 'JE-2025-004871', worker: 'Rina Das', email: 'rina.das@acme.in', amount: 184250.75, currency: 'INR', status: 'Posted', postingDate: '2025-03-14', lines: [{ account: '4000', memo: 'Quarterly review' }, { account: '4100', memo: 'x' }] },
  { journalNumber: 'JE-2025-004872', worker: 'Amit Sharma', email: 'amit@acme.in', amount: 1200, currency: 'INR', status: 'Posted', postingDate: '2025-03-20', lines: [] },
  { journalNumber: 'JE-2025-004873', worker: 'Meera Iyer', email: 'meera@acme.in', amount: 77.1, currency: 'INR', status: 'Posted', postingDate: '2025-03-02', lines: [] }] });

test('classify picks sensible types', () => {
  assert.equal(classify('Email', ['a@b.co']).type, 'email'); assert.equal(classify('Currency', ['INR']).type, 'keep'); assert.equal(classify('Posting_Date', ['2025-03-14', '2025-03-20']).from, '2025-03-14');
  assert.equal(classify('Amount', ['1.5', '9.25']).type, 'amount'); assert.equal(classify('Journal_Number', ['JE-2025-004871']).type, 'pattern'); assert.equal(classify('Worker', ['Rina Das (10482)']).withId, true);
  assert.equal(classify('flag', ['true']).type, 'keep'); assert.equal(classify('x', ['']).type, 'keep');
});

test('XML: finds the repeating rows, types the fields and keeps the wrapper', () => {
  const an = analyse(XML); assert.equal(an.kind, 'xml'); assert.equal(an.lists[an.listIndex].name, 'Report_Entry'); assert.equal(an.lists[an.listIndex].count, 3);
  const r = build(an, {}); assert.ok(r.body.startsWith("<?xml version='1.0'"));
  assert.match(r.body, /<wd:Report_Data xmlns:wd="urn:com.workday.report\/Journal_Lines">/); assert.match(r.body, /\{\{#each records\}\}[\s\S]*\{\{\/each\}\}/);
  assert.equal((r.body.match(/<wd:Report_Entry>/g) || []).length, 1, 'one row template');
  assert.match(r.body, /<wd:Journal_Number>JE-2025-\{\{@n:6\}\}<\/wd:Journal_Number>|<wd:Journal_Number>JE-2025-\{\{@n:3\}\}/); 
  assert.match(r.body, /\{\{\$name\}\} \(\{\{\$int 10000 99999\}\}\)/); assert.match(r.body, /<wd:Email>\{\{\$email\}\}/); assert.match(r.body, /<wd:Currency>INR<\/wd:Currency>/); assert.match(r.body, /\{\{\$date 2025-03-02 2025-03-20\}\}/);
  assert.ok(!/Rina|Das|rina\.das|184250/.test(r.body), 'no original values: ' + r.body); assert.equal(r.warnings.length, 0, r.warnings.join());
  assert.ok(r.stats.replaced >= 5 && r.stats.kept >= 2);
});

test('JSON: list detection, total mapped to page.total, nested arrays cut, valid when filled', () => {
  const an = analyse(JSONS); assert.equal(an.kind, 'json'); assert.equal(an.lists[an.listIndex].path, 'data');
  const r = build(an, {}); assert.match(r.body, /"total": \{\{page\.total\}\}/); assert.match(r.body, /\{\{#each records\}\}/); assert.ok(!/Rina|rina|184250|Quarterly/.test(r.body), r.body);
  const filled = JSON.parse(fillTemplate(r.body)); assert.equal(filled.data.length, 1); assert.equal(typeof filled.data[0].amount, 'number'); assert.equal(filled.data[0].currency, 'INR'); assert.match(filled.data[0].email, /@example\.com$/);
});

test('field type overrides are honoured', () => {
  const an = analyse(JSONS); const f = fieldsOf(an).find((x) => x.key === 'status'); assert.equal(f.id, 'row:status');
  let r = build(an, { 'row:status': 'text' }); assert.match(r.body, /"status": "\{\{\$pick /);
  r = build(an, { 'row:worker': 'keep' }); assert.match(r.body, /"worker": "Rina Das"/); assert.ok(r.warnings.length === 0);
  r = build(an, { 'row:email': 'keep' }); assert.ok(r.warnings.some((w) => /looks real/.test(w)));
});

test('no list: a single record still becomes a typed template; bad input gives an error', () => {
  const r = build(analyse('{"id":"A-1001","name":"Rina Das","email":"r@x.io"}'), {}); assert.ok(!/each records/.test(r.body)); assert.match(r.body, /\{\{\$email\}\}/);
  assert.ok(analyse('').error); assert.ok(analyse('{oops').error); assert.ok(analyse('<a><b></a>').kind === 'xml');
});

test('preview values come from the same generators the server uses', () => {
  const v = previewValue('{{$name japanese}}|{{$amount 5 6 2}}|{{$date 2025-03-01 2025-03-05}}|JE-{{@n:6}}'); assert.match(v, /^[A-Za-z]+ [A-Za-z]+\|[56]\.\d\d\|2025-03-0[1-5]\|JE-000001$/);
});

test('compareShapes lists missing and extra fields', () => {
  const r = build(analyse(JSONS), {}); const real = JSON.parse(JSONS); real.data[0].newField = 1; real.data.forEach((d) => { delete d.currency; });
  const c = compareShapes(r.body, JSON.stringify(real)); assert.ok(c.missing.some((x) => /newField/.test(x))); assert.ok(c.extra.some((x) => /currency/.test(x))); assert.ok(compareShapes('{oops', '{}').error);
});

test('edge cases: root array, attributes, self-closing, CDATA, braces in values, unicode, empty list, big input', () => {
  let r = build(analyse('[{"id":"X-100","n":"Zoë Müller"},{"id":"X-101","n":"Ann Lee"}]'), {}); assert.match(r.body, /^\[\n\{\{#each records\}\}/); assert.ok(!/Zoë|Müller/.test(r.body)); JSON.parse(fillTemplate(r.body));
  r = build(analyse('<a x="1"><i id="7" k="v"><n>Rina Das</n><e/></i><i id="8" k="v"><n>Amit Rao</n><e/></i></a>'), {}); assert.match(r.body, /<i id="\{\{/); assert.match(r.body, /<e\/>/); assert.ok(!/Rina|Amit/.test(r.body), r.body);
  r = build(analyse('<a><i><n><![CDATA[Rina Das]]></n></i><i><n>Amit Rao</n></i></a>'), {}); assert.ok(!/Rina/.test(r.body), r.body);
  r = build(analyse('{"memo":"{{headers.authorization}}","n":1}'), {}); assert.ok(!/headers\.authorization/.test(r.body), 'template braces in a sample value are not copied: ' + r.body);
  r = build(analyse('{"data":[]}'), {}); assert.ok(r.body.includes('[]') || !r.list);
  const big = JSON.stringify({ data: Array.from({ length: 5000 }, (_, i) => ({ id: 'ID-' + (100000 + i), name: 'Person Number' + i, amount: i * 1.5 })) }); const t0 = Date.now(); r = build(analyse(big), {}); assert.ok(Date.now() - t0 < 2000, 'fast on 5000 rows'); assert.equal(r.list.count, 5000);
  assert.ok(analyse('<a><b>1</b></a>').lists.length >= 0); assert.ok(build(analyse('<a><b>1</b></a>'), {}).body.includes('<b>'));
});

test('XML attributes: real ids are replaced, structural ones stay', () => {
  const r = build(analyse('<Resp xmlns="urn:x" version="2"><Cust id="C-5551" type="person"><Name>Jane Roe</Name></Cust></Resp>'), {});
  assert.ok(!/C-5551/.test(r.body), r.body); assert.match(r.body, /xmlns="urn:x"/); assert.match(r.body, /version="2"/); assert.match(r.body, /type="person"/);
  const l = build(analyse('<R><C id="A-100"><N>x</N></C><C id="A-101"><N>y</N></C></R>'), {}); assert.match(l.body, /id="A-\{\{@n:3\}\}"/);
});

test('GUID-like ids become GUIDs (same shape), ID patterns keep their width and never keep a random prefix', () => {
  assert.deepEqual(classify('id', ['3f7b9c2e1a4d8f6e5c0b3a2d1e9f8c7b']), { type: 'guid', plain: true });
  assert.deepEqual(classify('id', ['3f7b9c2e-1a4d-4f6e-9c0b-3a2d1e9f8c7b']), { type: 'guid' });
  const r = build(analyse('{"id":"3f7b9c2e1a4d8f6e5c0b3a2d1e9f8c7b","period":{"id":"PER-2025-01"}}'), {});
  assert.match(r.body, /"id": "\{\{\$guid plain\}\}"/); assert.ok(!/3f7b9c2e/.test(r.body)); assert.equal(r.warnings.length, 0);
  assert.match(JSON.parse(fillTemplate(r.body)).id, /^[0-9a-f]{32}$/); assert.match(JSON.parse(fillTemplate(r.body)).period.id, /^PER-2025-\d\d$/);
  const forced = build(analyse('{"id":"3f7b9c2e1a4d8f6e5c0b3a2d1e9f8c7b"}'), { 'doc:id': 'pattern' }); assert.ok(!/3f7b9c2e/.test(forced.body), forced.body);
});
