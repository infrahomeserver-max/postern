import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const r = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
test('shared side panel width and state', () => { const s = r('web/src/ui.jsx'); assert.match(s, /dh\.sideW\.shared/); assert.match(s, /postern:side/); });
test('three-way unsaved dialog', () => { assert.match(r('web/src/dialogs.jsx'), /kind: 'choose'/); const a = r('web/src/modules/api/index.jsx'); assert.match(a, /Discard all/); assert.match(a, /Close other tabs/); });
test('full-page mock views have an Overview button', () => { for (const f of ['index', 'Samples', 'Sharing']) assert.match(r(`web/src/modules/mock/${f}.jsx`), /page-close/); });
test('transfer site form labels', () => { const s = r('web/src/modules/sftp/SiteDialog.jsx'); assert.match(s, /Base folder/); assert.doesNotMatch(s, /Start folder/); assert.match(s, /\['advanced', 'Advanced'\]/); assert.match(s, /Site name/); });
test('soft tone lives in Interface settings', () => { const s = r('web/src/modules/Settings.jsx'); assert.ok(s.indexOf('dh.updTone') > s.indexOf('function Interface') || s.indexOf('setTone') > s.indexOf('function Interface')); });
