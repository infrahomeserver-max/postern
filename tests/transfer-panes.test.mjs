import test from 'node:test'; import assert from 'node:assert/strict'; import zlib from 'node:zlib'; import { readFileSync } from 'node:fs';
import { parseCsv, toCsv, detectDelim, colName } from '../web/src/modules/sftp/csv.js';
import { readXlsx } from '../server/sheet.js';
const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('csv round-trips quotes, delimiters and newlines', () => {
  const rows = [['name', 'note'], ['a,b', 'say "hi"'], ['multi\nline', ''], [' lead', 'x']];
  assert.deepEqual(parseCsv(toCsv(rows, ','), ','), rows);
  assert.deepEqual(parseCsv('a\tb\r\n1\t2\r\n', '\t'), [['a', 'b'], ['1', '2']]);
  assert.equal(detectDelim('x.tsv', 'a,b'), '\t'); assert.equal(detectDelim('x.csv', 'a\tb'), ','); assert.equal(colName(0), 'A'); assert.equal(colName(27), 'AB');
  assert.equal(parseCsv('\uFEFFa,b\n', ',')[0][0], 'a');
});

function zip(files) { // minimal stored+deflated zip writer for the test
  const parts = [], cd = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), def = zlib.deflateRawSync(data), nm = Buffer.from(name), crc = zlib.crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(def.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(def.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nm, def); cd.push(ch, nm); off += 30 + nm.length + def.length;
  }
  const cdb = Buffer.concat(cd), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cdb.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdb, end]);
}
test('xlsx reader: sheets, shared strings, numbers, entities, sparse cells', () => {
  const x = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Stock" sheetId="1" r:id="rId1"/><sheet name="B &amp; C" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>sku</t></si><si><t>x &amp; y</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>42</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="inlineStr"><is><t>inline</t></is></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="b"><v>1</v></c></row></sheetData></worksheet>',
  });
  const r = readXlsx(x);
  assert.deepEqual(r.sheets.map(s => s.name), ['Stock', 'B & C']);
  assert.deepEqual(r.sheets[0].rows, [['sku', '', '42'], [], ['x & y', 'inline']]);
  assert.deepEqual(r.sheets[1].rows, [['TRUE']]);
  assert.throws(() => readXlsx(Buffer.from('not a zip file at all, just text')), /valid/);
});

test('transfer UI: panes, copy job, in-app preview, no new-tab preview', () => {
  const s = src('web/src/modules/sftp/Session.jsx'), v = src('web/src/modules/sftp/Viewer.jsx'), sv = src('server/sftp.js');
  assert.match(s, /mode-rr/); assert.match(s, /dir-v/); assert.match(s, /dir: 'copy'/); assert.match(s, /downloadBrowser/); assert.match(s, /sbar-prog/);
  assert.doesNotMatch(s, /window\.open/); assert.doesNotMatch(src('web/src/modules/sftp/prefs.js'), /new tab/);
  assert.match(v, /createObjectURL/); assert.match(sv, /dir === 'copy'/); assert.match(sv, /Cannot copy a folder into itself/);
  assert.match(src('electron/main.cjs'), /DEVHUB_LOCAL_ROOT: os\.homedir\(\)/);
  assert.doesNotMatch(s, /Always:/); assert.match(src('web/src/modules/Settings.jsx'), /'File transfer'/);
});

test('requests sidebar: type filter does not force folders open and sits outside the scroll area', () => {
  const s = src('web/src/modules/api/Sidebar.jsx');
  assert.doesNotMatch(s, /q \|\| f !== 'all' \|\| open/); assert.match(s, /side-filter/);
});

test('overwrite prompt and pane divider', () => {
  const s = src('web/src/modules/sftp/Session.jsx');
  assert.match(s, /guardOverwrite/); assert.match(s, /Replace existing files\?/); assert.match(s, /uploadMany/); assert.match(s, /tx-gutter/);
});

test('connection log, folder tree and Mocks keeps its page', () => {
  const s = src('web/src/modules/sftp/Session.jsx'), t = src('web/src/modules/sftp/FolderTree.jsx'), pn = src('web/src/modules/sftp/Pane.jsx');
  assert.match(s, /Connection log/); assert.match(s, /Directory listing successful/); assert.match(s, /File transfer successful/); assert.match(s, /onDropToDir/);
  assert.match(t, /application\/x-devhub/); assert.match(pn, /FolderTree/); assert.match(pn, /tree-toggle/);
  assert.doesNotMatch(src('web/src/modules/mock/index.jsx'), /wasActive/);
});
