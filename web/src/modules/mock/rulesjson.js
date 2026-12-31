// The rules of a mock as JSON: to read, to keep, or to use again for a similar sample. Field names only, never values of the sample.
import { TYPES } from './samplegen.js';
import { RULE_TYPES } from './rules.js';

const NAMES = new Set(TYPES.map(([v]) => v)); const CHECKS = new Set(RULE_TYPES.map(([v]) => v).filter(Boolean));
const LIKE = 'as in the sample';
export const everyText = (e, keep) => (keep ? { values: 'each value once', random: 'random', one: 'always' }[e] || LIKE : e === 'like' ? LIKE : e === 0 ? 'never' : e === 1 ? 'always' : Number.isInteger(e) ? `after ${e}` : 'random');
const readEvery = (v, keep) => { if (v === undefined) return undefined; if (keep) { const k = { [LIKE]: undefined, 'each value once': 'values', random: 'random', always: 'one' }; if (Object.hasOwn(k, v)) return k[v]; throw new Error(`“repeats” of a kept field must be "as in the sample", "each value once", "random" or "always" (got ${JSON.stringify(v)})`); } if (v === LIKE) return 'like'; if (v === 'random' || v === 'by chance') return undefined; if (v === 'never') return 0; if (v === 'always') return 1; const m = /^after (\d{1,6})$/.exec(String(v)); if (m && +m[1] >= 1 && +m[1] <= 100000) return +m[1]; throw new Error(`“repeats” must be "random", "as in the sample", "never", "always" or "after 5" (got ${JSON.stringify(v)})`); };
const groupOf = (f) => (f.id.startsWith('row:') ? 'eachRecord' : 'aroundTheList');

export function rulesToJson(fields, { list, total, size, rules = {}, dates = {}, fixed } = {}) {
  const out = { ...(list ? { list, records: total, perPage: size } : {}), eachRecord: {}, aroundTheList: {} };
  for (const f of fields) {
    const r = rules[f.id] || {}; const o = { becomes: f.type }; const varies = f.turn || (f.type === 'keep' && f.n > 1 && f.rows && new Set(Object.values(f.rows).map(String)).size > 1); if (f.id.startsWith('row:') && (f.type === 'keep' ? varies : f.every !== undefined)) o.repeats = everyText(f.every, f.type === 'keep'); if (f.type === 'keep' && fixed) o.value = fixed(f); if (dates[f.id]) o.dateRule = dates[f.id];
    if (r.type) o.dataType = r.type; if (r.required) o.required = true; if (r.nullable) o.nullOk = true; if (r.min !== null && r.min !== undefined) o.min = r.min; if (r.max !== null && r.max !== undefined) o.max = r.max;
    out[groupOf(f)][f.path || f.key] = o;
  }
  for (const k of ['eachRecord', 'aroundTheList']) if (!Object.keys(out[k]).length) delete out[k];
  return JSON.stringify(out, null, 2);
}
/** Reads the JSON back. Returns { choices, every, rules, dates, records, perPage, unknown: [names that are not in this sample], used } or throws a message a person can act on. */
export function rulesFromJson(text, fields) {
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('This is not valid JSON: ' + e.message, { cause: e }); }
  if (!j || typeof j !== 'object' || Array.isArray(j) || !(j.eachRecord || j.aroundTheList)) throw new Error('The rules need a part called “eachRecord” or “aroundTheList”');
  const res = { choices: {}, every: {}, rules: {}, dates: {}, unknown: [], used: 0 }; const by = new Map(fields.map((f) => [groupOf(f) + '|' + (f.path || f.key), f]));
  for (const g of ['eachRecord', 'aroundTheList']) for (const [name, o] of Object.entries(j[g] || {})) {
    const f = by.get(g + '|' + name); if (!f) { res.unknown.push(name); continue; } if (!o || typeof o !== 'object') throw new Error(`“${name}” must be written in { }`);
    if (o.becomes !== undefined) { if (!NAMES.has(o.becomes)) throw new Error(`“${name}”: ${JSON.stringify(o.becomes)} is not a kind of value. Use one of: ${[...NAMES].join(', ')}`); res.choices[f.id] = o.becomes; }
    let e; try { e = readEvery(o.repeats, (o.becomes ?? f.type) === 'keep'); } catch (x) { throw new Error(`“${name}”: ${x.message}`, { cause: x }); } if (e !== undefined) res.every[f.id] = e;
    if (o.dateRule && typeof o.dateRule === 'object') res.dates[f.id] = o.dateRule;
    if (o.dataType !== undefined && !CHECKS.has(o.dataType)) throw new Error(`“${name}”: dataType must be one of: ${[...CHECKS].join(', ')}`);
    const len = (v, w) => { if (v === undefined || v === null) return null; if (!Number.isInteger(v) || v < 0) throw new Error(`“${name}”: ${w} must be a whole number`); return v; };
    const r = { type: o.dataType || '', required: o.required === true, nullable: o.nullOk === true, min: len(o.min, 'min'), max: len(o.max, 'max') }; if (r.type || r.required || r.nullable || r.min !== null || r.max !== null) res.rules[f.id] = r;
    res.used++;
  }
  for (const [k, w, hi] of [['records', 'records', 100000], ['perPage', 'perPage', 10000]]) if (j[k] !== undefined) { if (!Number.isInteger(j[k]) || j[k] < 1 || j[k] > hi) throw new Error(`“${w}” must be a whole number from 1 to ${hi}`); res[k] = j[k]; }
  return res;
}
