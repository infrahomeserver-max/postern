// Field rules (0.2.21): inferring, generating with them, checking a response, JSON Schema, and the template filters they rely on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, build, fillTemplate } from '../web/src/modules/mock/samplegen.js';
import { inferType, inferRules, suggest, schemaOf, checkResponse, toJsonSchema, hasRule } from '../web/src/modules/mock/rules.js';
import { dynamic, seeded } from '../server/fakedata.js';

const J = (o) => JSON.stringify(o);
const sampleJson = J({ Report_Entry: [
  { Company: '1000', Account: '11000 Cash', Amt: '12.50', Memo: '', Ok: true, Day: '2026-11-03', Id: '007' },
  { Company: '1000', Account: '21000 Payables', Amt: '3.10', Memo: 'hi', Ok: false, Day: '2026-11-04', Id: '008', Extra: 'z' }] });
const setup = (text, rulesFn, opts = {}) => { const an = analyse(text); const r0 = build(an, {}, {}); const rows = inferRules(r0.fields, r0.list, an.kind); const rules = rulesFn ? rulesFn(rows) : null; const res = build(an, {}, { ...opts, rules }); return { an, rows, rules, res, list: r0.list }; };
const byKey = (rows, k) => rows.find((r) => r.key === k);

test('inferType: numbers, booleans, dates, IDs with leading zeros stay text, empty is text', () => {
  const t = (values, orig) => inferType({ values, orig });
  assert.equal(t(['1', '20', '-3']), 'integer'); assert.equal(t(['1.5', '2']), 'decimal'); assert.equal(t(['true', 'false'], [true, false]), 'boolean');
  assert.equal(t(['2026-01-02']), 'date'); assert.equal(t(['2026-01-02T10:00:00Z']), 'datetime'); assert.equal(t(['007', '008']), 'text'); assert.equal(t(['', 'null']), 'text'); assert.equal(t(['a', '1']), 'text');
});

test('inferRules: whole-response paths, how often a field was seen, and what the sample suggests', () => {
  const { rows } = setup(sampleJson);
  assert.equal(byKey(rows, 'Company').path, 'Report_Entry[].Company'); assert.equal(byKey(rows, 'Company').type, 'integer'); assert.equal(byKey(rows, 'Amt').type, 'decimal');
  assert.equal(byKey(rows, 'Ok').type, 'boolean'); assert.equal(byKey(rows, 'Day').type, 'date'); assert.equal(byKey(rows, 'Id').type, 'text');
  assert.deepEqual([byKey(rows, 'Extra').seen, byKey(rows, 'Extra').rows], [1, 2]); assert.equal(byKey(rows, 'Memo').empties, 1);
  const s = suggest(rows); assert.equal(s[byKey(rows, 'Company').id].required, true); assert.equal(s[byKey(rows, 'Extra').id].required, false, 'seen in one of two records');
  assert.equal(s[byKey(rows, 'Memo').id].nullable, true); assert.equal(s[byKey(rows, 'Company').id].nullable, false);
});

test('nothing is saved while no rule is set (default none), and a set rule is kept', () => {
  const { rows, list, an } = setup(sampleJson);
  assert.equal(schemaOf(rows, {}, list, an.kind), null); assert.equal(schemaOf(rows, { [rows[0].id]: { type: '', required: false, nullable: false, min: null, max: null } }, list, an.kind), null);
  const sc = schemaOf(rows, { [rows[0].id]: { required: true } }, list, an.kind); assert.equal(sc.fields.length, 1); assert.equal(sc.fields[0].required, true);
  assert.ok(hasRule({ max: 3 })); assert.ok(!hasRule({ max: '' }));
});

test('fields that are only in some records are still in the generated records (one record that has everything)', () => {
  const { res } = setup(sampleJson); const body = fillTemplate(res.body); const rec = JSON.parse(body).Report_Entry[0];
  assert.ok('Extra' in rec, 'Extra came from record 2 only'); assert.ok('Memo' in rec);
  const x = setup('<R><E><A>1</A></E><E><A>2</A><B>x</B></E></R>'); assert.match(x.res.body, /<B>/, 'XML: a child that is only in the second record is kept');
  const same = setup(J({ items: [{ a: 1, b: 'x' }] })); assert.ok(fillTemplate(same.res.body).includes('"b"'));
});

test('rules shape the generated template: length, sometimes empty, data type; the body stays valid JSON', () => {
  const { res } = setup(sampleJson, (rows) => ({ [byKey(rows, 'Account').id]: { min: 6, max: 10 }, [byKey(rows, 'Memo').id]: { nullable: true }, [byKey(rows, 'Id').id]: { type: 'integer' } }));
  assert.match(res.body, /"Account": "\{\{\$[a-z]+[^}]*~min=6 ~max=10\}\}"/i); assert.match(res.body, /"Memo": "\{\{\$[^}]*~null=20\}\}"/);
  assert.match(res.body, /"Id": "\{\{\$int [^}]*\}\}"/, 'a changed data type changes what is generated');
  assert.doesNotThrow(() => JSON.parse(fillTemplate(res.body)));
  const none = setup(sampleJson, () => ({})); assert.ok(!/~(min|max|null)=/.test(none.res.body), 'no rules, no filters');
  const bool = setup(sampleJson, (rows) => ({ [byKey(rows, 'Id').id]: { type: 'boolean' } })); assert.match(bool.res.body, /"Id": \{\{\$pick true\|false\}\}/);
});

test('token filters: ~max cuts, ~min pads, ~null returns nothing; plain tokens are untouched', () => {
  const r = seeded('t');
  for (let i = 0; i < 20; i++) { assert.ok(dynamic('$name ~max=5', r).length <= 5); assert.ok(dynamic('$pick ab|cd ~min=9', r).length >= 9); }
  assert.equal(dynamic('$pick a|b ~null=100', r), null); assert.ok(['a', 'b'].includes(dynamic('$pick a|b', r)));
  assert.equal(dynamic('$pick a|b ~null=0', r) !== null, true); assert.equal(dynamic('$pick a|b|c', r).includes('~'), false, 'a pick list with | is not a filter');
});

test('checkResponse: missing, empty, wrong type, length, extra; nullable allows empty; nothing set means nothing checked', () => {
  const { rows, list, an } = setup(sampleJson);
  const R = (o) => ({ ...{ type: '', required: false, nullable: false, min: null, max: null }, ...o });
  const rules = { [byKey(rows, 'Company').id]: R({ required: true, type: 'integer', max: 3 }), [byKey(rows, 'Amt').id]: R({ type: 'decimal' }), [byKey(rows, 'Memo').id]: R({ required: true, nullable: true }), [byKey(rows, 'Account').id]: R({ min: 4 }), [byKey(rows, 'Day').id]: R({ type: 'date', required: true, nullable: false }) };
  const sc = schemaOf(rows, rules, list, an.kind);
  const bad = checkResponse(sc, J({ Report_Entry: [{ Company: '10000', Amt: 'abc', Memo: null, Account: 'ab', Day: '', Zed: 1 }, { Amt: '1.5', Account: 'abcde', Day: '2026-02-30' }] }));
  const has = (key, problem) => bad.problems.some((p) => p.key === key && p.problem === problem);
  assert.ok(has('Company', 'too long')); assert.ok(has('Company', 'missing')); assert.ok(has('Amt', 'wrong type')); assert.ok(has('Account', 'too short')); assert.ok(has('Day', 'empty')); assert.ok(has('Day', 'wrong type'), '2026-02-30 is not a date');
  assert.ok(has('Memo', 'missing'), 'record 2 has no Memo'); assert.ok(!bad.problems.some((p) => p.key === 'Memo' && p.problem === 'empty'), 'null is fine where null is ok');
  assert.deepEqual(bad.extra, ['Report_Entry[].Zed']); assert.equal(bad.records, 2); assert.equal(bad.ok, false);
  const good = checkResponse(sc, J({ Report_Entry: [{ Company: '100', Amt: '2', Memo: '', Account: 'abcd', Day: '2026-02-03' }] })); assert.equal(good.ok, true, J(good.problems));
  const open = checkResponse(schemaOf(rows, { [byKey(rows, 'Company').id]: R({ required: true }) }, list, an.kind), J({ Report_Entry: [{ Company: 'anything at all, very long ' }, { Company: 'x' }] })); assert.equal(open.ok, true, 'no type, no length: nothing else is checked');
  assert.match(checkResponse(sc, '{bad').error, /not valid JSON/); assert.match(checkResponse(sc, '').error, /Paste a response/);
});

test('checkResponse works on XML lists and single documents', () => {
  const x = setup('<R><E><Id>1</Id><Name>Ann</Name></E><E><Id>2</Id><Name>Bo</Name></E></R>');
  const sc = schemaOf(x.rows, { [byKey(x.rows, 'Id').id]: { required: true, type: 'integer' }, [byKey(x.rows, 'Name').id]: { max: 3 } }, x.list, x.an.kind);
  const r = checkResponse(sc, '<R><E><Id>1</Id><Name>Annabel</Name></E><E><Name>Bo</Name></E></R>');
  assert.ok(r.problems.some((p) => p.key === 'Name' && p.problem === 'too long')); assert.ok(r.problems.some((p) => p.key === 'Id' && p.problem === 'missing'));
  assert.equal(checkResponse(sc, '<R><E><Id>1</Id><Name>Ann</Name></E></R>').ok, true);
  const one = setup(J({ id: 7, nested: { a: 'x' } })); const s1 = schemaOf(one.rows, { [byKey(one.rows, 'a').id]: { required: true } }, one.list, one.an.kind);
  assert.equal(checkResponse(s1, J({ id: 1, nested: { a: 'y' } })).ok, true); assert.equal(checkResponse(s1, J({ id: 1, nested: {} })).ok, false);
});

test('toJsonSchema: nested paths, arrays, required, nullable, lengths, quoted numbers; XML is refused', () => {
  const { rows, list, an } = setup(sampleJson);
  const R = (o) => ({ type: '', required: false, nullable: false, min: null, max: null, ...o });
  const sc = schemaOf(rows, { [byKey(rows, 'Company').id]: R({ type: 'integer', required: true }), [byKey(rows, 'Account').id]: R({ type: 'text', min: 2, max: 9 }), [byKey(rows, 'Memo').id]: R({ type: 'text', nullable: true }), [byKey(rows, 'Ok').id]: R({ type: 'boolean' }), [byKey(rows, 'Day').id]: R({ type: 'date' }) }, list, an.kind);
  const js = toJsonSchema(sc); const items = js.properties.Report_Entry.items;
  assert.equal(js.properties.Report_Entry.type, 'array'); assert.deepEqual(items.required, ['Company']);
  assert.deepEqual(items.properties.Company, { type: 'string', pattern: '^-?\\d+$' }, 'a number that the sample wrote as text stays text');
  assert.deepEqual(items.properties.Account, { type: 'string', minLength: 2, maxLength: 9 }); assert.deepEqual(items.properties.Memo.type, ['string', 'null']);
  assert.equal(items.properties.Ok.type, 'boolean'); assert.deepEqual(items.properties.Day, { type: 'string', format: 'date' });
  const nested = setup(J({ a: { b: [{ c: 1 }] }, n: 5 })); const ns = toJsonSchema(schemaOf(nested.rows, { [byKey(nested.rows, 'c').id]: R({ type: 'integer', required: true }), [byKey(nested.rows, 'n').id]: R({ type: 'integer' }) }, nested.list, nested.an.kind));
  assert.equal(ns.properties.a.properties.b.items.properties.c.type, 'integer'); assert.equal(ns.properties.n.type, 'integer');
  assert.ok(toJsonSchema({ kind: 'xml', fields: [{ path: '/a', type: 'text' }] }).error); assert.equal(toJsonSchema(null), null);
});
