// Fake-data helpers shared by the mock server (templates like {{$name indian}}) and the sample preview in the browser.
// Pure: no Node-only imports, so the same code runs in both and the preview shows exactly what a call will return.
const W = (x) => x.split(' ');
// Each region has first names, last names, cities and a phone format that belong together, so a call never returns a mixed-up
// name like "Ingrid Shetty". Names are written in Latin letters (Japanese in romaji, family name last) so they fit any system.
export const POOL = {
  english: { first: W('Oliver Harry George Jack Noah Charlie Thomas William James Henry Daniel Samuel Joshua Benjamin Ethan Lucas Michael David Matthew Andrew Emma Olivia Charlotte Amelia Sophie Grace Emily Hannah Lucy Isabella Chloe Megan Rebecca Laura Sarah Katherine Rachel Natalie'), last: W('Smith Johnson Williams Brown Taylor Davies Wilson Evans Thomas Roberts Walker Wright Robinson Thompson White Hughes Edwards Green Hall Wood Harris Lewis Clarke Jackson Turner Hill Cooper Ward Morris Moore Bailey Murphy Bell Cook Parker Collins Morgan Cox Reed Foster'), cities: W('London Manchester Boston Chicago Seattle Denver Austin Portland Bristol Leeds Dublin Toronto Sydney Melbourne Auckland Edinburgh'), phone: () => '' },
  spanish: { first: W('Mateo Santiago Alejandro Daniel Pablo Diego Javier Sergio Carlos Miguel Andrés Rafael Adrián Álvaro Hugo Martín Lucía Sofía Valentina Camila Paula Carmen Elena Marta Isabel Claudia Laura Andrea Natalia Beatriz Inés Rocío Pilar Teresa'), last: W('García Rodríguez Martínez López González Hernández Pérez Sánchez Ramírez Torres Flores Rivera Gómez Díaz Cruz Morales Ortiz Gutiérrez Chávez Ramos Vargas Castillo Jiménez Moreno Romero Navarro Domínguez Herrera Medina Aguilar Vega Castro Mendoza Ruiz'), cities: W('Madrid Barcelona Valencia Sevilla Bilbao Málaga Zaragoza Granada Toledo México Bogotá Lima Santiago Quito Montevideo'), phone: (r) => `+34 6${d(r, 2)} ${d(r, 3)} ${d(r, 3)}` },
  french: { first: W('Louis Gabriel Arthur Hugo Jules Lucas Adam Raphaël Nathan Léo Thomas Antoine Maxime Julien Nicolas Pierre Camille Emma Louise Jade Alice Chloé Léa Manon Inès Clémence Juliette Margaux Élodie Sophie Océane Marion Anaïs'), last: W('Martin Bernard Dubois Thomas Robert Richard Petit Durand Leroy Moreau Simon Laurent Lefebvre Michel Garcia David Bertrand Roux Vincent Fournier Morel Girard André Lefèvre Mercier Dupont Lambert Bonnet François Martinez Rousseau Blanc Guérin'), cities: W('Paris Lyon Marseille Toulouse Nice Nantes Bordeaux Lille Rennes Strasbourg Montpellier Grenoble Genève Bruxelles Montréal'), phone: (r) => `+33 6 ${d(r, 2)} ${d(r, 2)} ${d(r, 2)} ${d(r, 2)}` },
  japanese: { first: W('Haruto Yuto Sota Yuki Hayato Ren Kaito Riku Takumi Daiki Kenji Hiroshi Takeshi Kazuki Shota Yusuke Sakura Yui Hina Aoi Mio Rin Akari Mei Haruka Misaki Ayaka Nanami Kaori Emi Yumi Naoko Tomoko Eri'), last: W('Sato Suzuki Takahashi Tanaka Watanabe Ito Yamamoto Nakamura Kobayashi Kato Yoshida Yamada Sasaki Yamaguchi Matsumoto Inoue Kimura Hayashi Shimizu Yamazaki Mori Abe Ikeda Hashimoto Ishikawa Ogawa Fujita Okada Goto Hasegawa'), cities: W('Tokyo Osaka Kyoto Yokohama Nagoya Sapporo Fukuoka Kobe Sendai Hiroshima Nara Kanazawa Niigata Okayama Kumamoto'), phone: (r) => `+81 90-${d(r, 4)}-${d(r, 4)}` },
  indian: { first: W('Aarav Vivaan Aditya Arjun Krishna Ishaan Rohan Rahul Karan Nikhil Siddharth Varun Amit Sanjay Rajesh Vikram Deepak Naveen Pranav Tarun Ananya Diya Priya Neha Kavya Meera Riya Sneha Pooja Anjali Divya Shreya Aditi Nisha Swati Lakshmi'), last: W('Sharma Verma Gupta Singh Kumar Patel Shah Mehta Reddy Rao Nair Iyer Menon Pillai Das Banerjee Chatterjee Mukherjee Joshi Kulkarni Deshmukh Patil Kapoor Malhotra Khanna Bose Sen Naidu Agarwal Chopra'), cities: W('Mumbai Delhi Bengaluru Chennai Kolkata Hyderabad Pune Ahmedabad Jaipur Kochi Lucknow Chandigarh Indore Nagpur Surat'), phone: (r) => `+91 9${d(r, 4)} ${d(r, 5)}` },
};
function d(r, n) { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(r() * 10); return s; }
// "mixed" picks one region per name, and "european" one of Spanish / French; first and last name always come from the same one.
const GROUPS = { mixed: ['english', 'spanish', 'french', 'japanese', 'indian'], european: ['spanish', 'french'] };
const ALIAS = { us: 'english', uk: 'english', en: 'english', es: 'spanish', fr: 'french', ja: 'japanese', jp: 'japanese', in: 'indian' };
export const REGION_NAMES = ['english', 'spanish', 'french', 'japanese', 'indian'];
export const regionOf = (arg) => { const k = String(arg || '').toLowerCase(); return POOL[k] ? k : ALIAS[k] || GROUPS[k] && k || 'mixed'; };
const concrete = (region, rnd) => (GROUPS[region] ? GROUPS[region][Math.floor(rnd() * GROUPS[region].length)] : region);
const ascii = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
export const COMPANIES = W('Acme Globex Initech Umbrella Hooli Stark Wayne Soylent Northwind Contoso Fabrikam Tailspin Wingtip Litware Adventure Blue-Yonder Coho Proseware Lucerne Margie Relecloud Trey Woodgrove Alpine Bellows Cascade Delta Evergreen Fusion Granite Harbor Ironwood Juniper Keystone Lakeview Meridian Nimbus Orbit Pinnacle Quantum Riverbend Summit Titan Unity Vertex Westgate Zenith');
const COMPANY_SUFFIX = ['Ltd', 'Inc', 'LLC', 'GmbH', 'Corporation', 'Systems', 'Logistics', 'Industries', 'Partners', 'Holdings'];
/** Deterministic random numbers: the same seed gives the same sequence (mulberry32 over an FNV-1a hash of the seed text). */
export function seeded(seedText) {
  let h = 2166136261; for (const ch of String(seedText)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const cryptoRand = () => { const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return a[0] / 4294967296; };
const pickFrom = (rnd, list) => list[Math.floor(rnd() * list.length)];
const numArg = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const pad2 = (n) => String(n).padStart(2, '0');
const dayToIso = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
const isoToDay = (x, d) => { const t = Date.parse(String(x || '') + 'T00:00:00Z'); return Number.isFinite(t) ? t : d; };

/* ---- dates with a rule: {{$date 2026-01-01 2027-12-31 rule=lastwork spread=once over=stop}} ----
   Options (all optional; with none, a plain {{$date from to}} is a uniform random day exactly as before):
     rule=lastwork|firstwork|lastday|firstday  one day per month by rule      workday=2 (or -2)  the 2nd working day (or 2nd from the end)      day=27           the same day every month (short months use their last day)
     days=1:25,2:27,3:30                       a day for each month number     days=2026-01:25  or for one named month
     period=28                                 the last day of each period of N days counted from the first date
     mix=eom:40,som:10,wknd:10,d15:10,any:30   a share for each kind of day (eom/som = month end/start, wknd, dNN = day NN, any)
     spread=any|once                           once = no date repeats until every date was used
     over=loop|stop|extend                     what happens after that: start over / stop making records / go on past the last date */
export const DATE_STOP = '\uE001';
const DAY = 86400000;
const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const dow = (ms) => new Date(ms).getUTCDay();
const monthsOf = (a, b) => { const out = []; const A = new Date(a), B = new Date(b); let y = A.getUTCFullYear(), m = A.getUTCMonth(); while (y < B.getUTCFullYear() || (y === B.getUTCFullYear() && m <= B.getUTCMonth())) { out.push([y, m]); if (++m > 11) { m = 0; y++; } } return out; };
const nthWork = (y, m, n) => { const last = dim(y, m); const days = []; for (let d = 1; d <= last; d++) { const w = dow(Date.UTC(y, m, d)); if (w !== 0 && w !== 6) days.push(d); } const k = n > 0 ? n - 1 : days.length + n; return k >= 0 && k < days.length ? Date.UTC(y, m, days[k]) : NaN; };
const lastWork = (y, m) => { let d = Date.UTC(y, m, dim(y, m)); while (dow(d) === 0 || dow(d) === 6) d -= DAY; return d; };
const firstWork = (y, m) => { let d = Date.UTC(y, m, 1); while (dow(d) === 0 || dow(d) === 6) d += DAY; return d; };
export function dateOptions(args) { const pos = [], o = {}; for (const a of args) { const m = /^([a-z]+)=(.*)$/i.exec(a); if (m) o[m[1].toLowerCase()] = m[2]; else pos.push(a); } return { pos, o }; }
export function parseDays(txt) { const out = {}; for (const part of String(txt || '').split(',')) { const m = /^(\d{4}-\d{1,2}|\d{1,2}):(\d{1,2})$/.exec(part.trim()); if (m) out[m[1].replace(/^(\d{4})-(\d)$/, '$1-0$2')] = Number(m[2]); } return out; }
export function parseMix(txt) { const out = []; for (const part of String(txt || '').split(',')) { const m = /^(eom|som|wknd|any|d\d{1,2}):(\d+(\.\d+)?)$/.exec(part.trim()); if (m && Number(m[2]) > 0) out.push([m[1], Number(m[2])]); } return out; }
/** The list of candidate days (ms) for a rule between two dates. */
export function dateSlots(o, a, b) {
  const months = monthsOf(a, b); const keep = (ms) => (ms >= a && ms <= b ? [ms] : []);
  if (o.rule) { const f = { lastwork: lastWork, firstwork: firstWork, lastday: (y, m) => Date.UTC(y, m, dim(y, m)), firstday: (y, m) => Date.UTC(y, m, 1) }[o.rule.toLowerCase()]; if (f) return months.flatMap(([y, m]) => keep(f(y, m))); }
  if (o.workday) { const n = Math.trunc(Number(o.workday)) || 1; return months.flatMap(([y, m]) => { const d = nthWork(y, m, n); return Number.isNaN(d) ? [] : keep(d); }); }
  if (o.day) { const n = Math.max(1, Math.min(31, Number(o.day) || 1)); return months.flatMap(([y, m]) => keep(Date.UTC(y, m, Math.min(n, dim(y, m))))); }
  if (o.days) { const t = parseDays(o.days); return months.flatMap(([y, m]) => { const n = t[`${y}-${pad2(m + 1)}`] ?? t[String(m + 1)] ?? t[pad2(m + 1)]; return n ? keep(Date.UTC(y, m, Math.min(n, dim(y, m)))) : []; }); }
  if (o.period) { const n = Math.max(1, Math.min(366, Number(o.period) || 28)); const out = []; for (let d = a + (n - 1) * DAY; d <= b; d += n * DAY) out.push(d); return out; }
  const out = []; for (let d = a; d <= b && out.length < 40000; d += DAY) out.push(d); return out;
}
const shuffled = (n, rnd) => { const p = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } return p; };
function mixDay(mix, a, b, rnd) {
  const total = mix.reduce((t, [, w]) => t + w, 0); let r = rnd() * total, kind = mix[0][0];
  for (const [k, w] of mix) { if (r < w) { kind = k; break; } r -= w; }
  const months = monthsOf(a, b); const pool = [];
  if (kind === 'eom') for (const [y, m] of months) pool.push(...(() => { const d = Date.UTC(y, m, dim(y, m)); return d >= a && d <= b ? [d] : []; })());
  else if (kind === 'som') for (const [y, m] of months) pool.push(...(() => { const d = Date.UTC(y, m, 1); return d >= a && d <= b ? [d] : []; })());
  else if (/^d\d+$/.test(kind)) { const n = Number(kind.slice(1)); for (const [y, m] of months) { const d = Date.UTC(y, m, Math.min(n, dim(y, m))); if (d >= a && d <= b) pool.push(d); } }
  else { const days = Math.round((b - a) / DAY); for (let i = 0; i <= days && pool.length < 40000; i++) { const d = a + i * DAY; if (kind === 'wknd' ? (dow(d) === 0 || dow(d) === 6) : true) pool.push(d); } }
  return pool.length ? pool[Math.floor(rnd() * pool.length)] : a;
}
// The dates that fit a rule and their random order are the same for every record of an answer: worked out once.
const kept = new Map();
const keep = (key, make) => { let v = kept.get(key); if (v === undefined) { v = make(); if (kept.size > 60) kept.clear(); kept.set(key, v); } return v; };
const TEN_YEARS = 3660 * DAY;
/** from=NAME and to=NAME in a date placeholder: the caller's query parameters with those names set the range. Without them the dates in the placeholder count.
 *  A range of more than ten years ("everything") keeps to the placeholder's own dates inside it. A value that is not a date throws { badDate }. */
export function callerDates(k, query) {
  if (!/^\$(random)?date\s/i.test(k) || !/\s(from|to)=/i.test(k)) return k;
  const words = k.trim().split(/\s+/); const { pos, o } = dateOptions(words.slice(1)); const rest = words.slice(1).filter((w) => /^~|=/.test(w) && !/^(from|to)=/i.test(w));
  const read = (name) => {
    let v = name ? query?.[name] : ''; if (Array.isArray(v)) v = v[0]; if (v === undefined || v === null || v === '') return null;
    const m = /^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/.exec(String(v).trim()); const t = m ? Date.parse(m[1] + 'T00:00:00Z') : NaN;
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== m[1]) throw Object.assign(new Error(`${name} must be a date such as 2026-12-15 (got "${String(v).replace(/[{}\r\n]/g, '').slice(0, 40)}")`), { badDate: true });
    return t;
  };
  const from = read(o.from), to = read(o.to); const a0 = isoToDay(pos[0], Date.UTC(2025, 0, 1)), b0 = isoToDay(pos[1], Date.UTC(2025, 11, 31));
  let a = from ?? a0, b = to ?? b0;
  if (from !== null && to !== null && b < a) throw Object.assign(new Error(`${o.to} is before ${o.from}`), { badDate: true });
  if (b < a) { if (from !== null) b = a; else a = b; }   // only one end was sent and it lies outside the placeholder's own range
  if (b - a > TEN_YEARS) { if (Math.max(a, a0) <= Math.min(b, b0)) { a = Math.max(a, a0); b = Math.min(b, b0); } if (b - a > TEN_YEARS) b = a + TEN_YEARS; }
  return ['$date', dayToIso(a), dayToIso(b), ...rest].join(' ');
}
function ruledDate(args, rnd, n, seedText) {
  const { pos, o } = dateOptions(args);
  let a = isoToDay(pos[0], Date.UTC(2025, 0, 1)), b = isoToDay(pos[1], Date.UTC(2025, 11, 31)); if (b < a) [a, b] = [b, a];
  const mix = o.mix ? parseMix(o.mix) : null;
  if (mix && mix.length) return dayToIso(mixDay(mix, a, b, rnd));
  let slots = keep(`s|${a}|${b}|${JSON.stringify(o)}`, () => dateSlots(o, a, b)); const once = String(o.spread || '').toLowerCase() === 'once', over = String(o.over || 'loop').toLowerCase();
  if (once && n !== undefined && over === 'extend' && n >= slots.length && slots.length) {   // after the range: the same rule over the next stretch of years, each stretch in its own random order
    const years = Math.max(1, Math.ceil(monthsOf(a, b).length / 12)); let left = n, k = 0, cur = slots;
    while (left >= cur.length && k < 60) { left -= cur.length; k++; const sh = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear() + k * years, d.getUTCMonth(), d.getUTCDate()); }; cur = dateSlots(o, sh(a), sh(b)); if (!cur.length) return ''; }
    return dayToIso(cur[shuffled(cur.length, seeded('dates:' + seedText + ':' + k))[left]]);
  }
  if (!slots.length) return '';
  if (once && n !== undefined) { if (n >= slots.length && over === 'stop') return DATE_STOP; return dayToIso(slots[keep(`o|${slots.length}|${seedText}`, () => shuffled(slots.length, seeded('dates:' + seedText)))[n % slots.length]]); }
  return dayToIso(slots[Math.floor(rnd() * slots.length)]);
}
/* ---- how often a value comes back: {{$company ~every=5 ~as=x1}} ----
   ~every=0  never: every record has its own value      ~every=1  the same value in every record      ~every=N  N different values, then from the start again
   ~as=NAME  keeps two fields with the same placeholder apart. The values depend only on the route and the field, so page 2 goes on where page 1 stopped. */
const lists = new Map(); let listed = 0;
/** A value nobody has yet, when chance no longer finds one (more records than there are names, numbers or days). */
function beyond(k, taken, i, base) {
  const a = k.trim().split(/\s+/); const fn = a[0].toLowerCase(); const key = base + '|next'; let v;
  if (/^\$(random)?(int|integer|amount|decimal)$/.test(fn)) { const dec = /int/.test(fn) ? 0 : numArg(a[3], 2), step = 10 ** -dec, w = dec ? 0 : numArg(a[3], 0); let x = lists.get(key) ?? numArg(a[1], 0); do { v = x.toFixed(dec).padStart(w, '0'); x += step; } while (taken.has(v)); lists.set(key, x); return v; }
  if (/^\$(random)?date$/.test(fn)) { let x = lists.get(key) ?? isoToDay(a[1], Date.UTC(2025, 0, 1)); do { v = dayToIso(x); x += DAY; } while (taken.has(v)); lists.set(key, x); return v; }
  if (/^\$pick$/.test(fn)) { const o = k.trim().slice(5).split('|').map((x) => x.trim()).filter(Boolean); return o.length ? o[i % o.length] : ''; }   // a fixed choice cannot give more than it has
  return null;
}
/** Which of its different values a field has in record n. ~like=4: four values in turn. ~like=0.0.1: the first value twice, then the second, and again (the pattern of a sample). */
const slotOf = (f, n) => (f.like ? (f.like.length === 1 ? n % Math.max(1, f.like[0]) : f.like[n % f.like.length]) : f.every ? n % f.every : n);
function spread(k, f, n, base) {
  const key = `${base}|${f.as || ''}|${f.max ?? ''}|${k}`; let l = lists.get(key);
  if (!l) { if (lists.size > 400 || listed > 1e6) { lists.clear(); listed = 0; } l = { v: [], has: new Set() }; lists.set(key, l); }
  const at = slotOf(f, n);
  while (l.v.length <= at) {
    const i = l.v.length; let v = '';
    for (let t = 0; t < 40; t++) { v = trimTo(String(dynamicBase(k, seeded(`${key}:${i}:${t}`), i)), f, seeded(`${key}:${i}`)); if (!l.has.has(v)) break; }
    if (l.has.has(v)) { const b = beyond(k, l.has, i, key); if (b !== null) v = b; else { let j = i + 1, w; do { const end = (/^\$(random)?(code|phone|email)\b/i.test(k) ? '' : ' ') + j++; w = v.includes('@') ? v.replace('@', end.trim() + '@') : (f.max !== undefined ? v.slice(0, Math.max(0, f.max - end.length)) : v) + end; } while (l.has.has(w) && j < i + 1e5); v = w; } }
    l.v.push(v); l.has.add(v); listed++;
  }
  return l.v[at];
}
const trimTo = (v, f, rnd) => { if (f.min !== undefined && v.length < f.min) { const abc = 'abcdefghijklmnopqrstuvwxyz0123456789'; while (v.length < f.min) v += abc[Math.floor(rnd() * abc.length)]; } return f.max !== undefined ? v.slice(0, f.max) : v; };
/** Values of {{$turn a|b|c}}: the sample's own values, one record after the other. Characters that mean something in a placeholder are written as %XX. */
export const turnValue = (v) => (v === null ? '%00' : String(v).replace(/[%{}|~"\\<>&\r\n\t]|^ | $|  /g, (c) => [...c].map((x) => '%' + x.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('')));
/** {{$fn arg arg}} helpers. rnd is the random source: seeded for repeatable data, crypto otherwise. base names the route, for ~every. */
export const unturn = (v) => (v === '%00' ? null : v.replace(/%([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
const parsed = new Map();   // a placeholder is read once, not again for every record: the ones with a whole sample inside are long
function read(k) {
  let p = parsed.get(k); if (p) return p;
  const f = {}; let t = String(k).replace(/\s~(min|max|null|every)=(\d{1,6})/g, (_, a, n) => { f[a] = Number(n); return ''; }).replace(/\s~like=(\d{1,4}(?:\.\d{1,4}){0,999})(?![\d.])/g, (_, a) => { f.like = a.split('.').map(Number); return ''; }).replace(/\s~as=(\w{1,12})/g, (_, a) => { f.as = a; return ''; });
  const m = /^\$(turn|any)(\s|$)/i.exec(t); p = { f, k: t, list: m ? t.slice(m[1].length + 2).split('|') : null, any: m?.[1].toLowerCase() === 'any' };
  if (parsed.size > 500) parsed.clear(); parsed.set(k, p); return p;
}
export function dynamic(k, rnd = cryptoRand, n, base = '') {
  // Filters at the end of a token: ~min=N / ~max=N (length of the text) and ~null=N (N % of the calls give no value at all).
  const p = read(k), f = p.f; k = p.k;
  if (f.null && rnd() * 100 < f.null) return null;
  if (p.list) return unturn(p.list[p.any ? Math.floor(rnd() * p.list.length) : (n || 0) % p.list.length]);   // {{$turn a|b}} in order, {{$any a|b}} at random
  if ((f.every !== undefined || f.like) && n !== undefined) { if (/^\$seq\b/i.test(k)) return dynamicBase(k, rnd, slotOf(f, n)); return spread(k, f, n, base); }
  let v = String(dynamicBase(k, rnd, n));
  v = trimTo(v, f, rnd);
  return v;
}
function dynamicBase(k, rnd, n) {
  const parts = k.trim().split(/\s+/); const fn = parts[0].replace(/^\$(random)?/i, '').toLowerCase(); const args = parts.slice(1);
  const region = regionOf(args[0]);
  switch (fn) {
    case 'guid': case 'uuid': { const b = Array.from({ length: 16 }, () => Math.floor(rnd() * 256)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = b.map((x) => x.toString(16).padStart(2, '0')).join(''); return String(args[0] || '').toLowerCase() === 'plain' ? h : `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; }
    case 'open': return '{{';   // {{$open}}: two braces that are part of the answer, not a placeholder
    case 'seq': return String((n || 0) + 1).padStart(numArg(args[0], 0), '0');   // the record number
    case 'code': return String(args[0] || 'AAA').replace(/[A9a]/g, (c) => (c === '9' ? String(Math.floor(rnd() * 10)) : String.fromCharCode((c === 'a' ? 97 : 65) + Math.floor(rnd() * 26))));   // {{$code AA9}}: letters and digits in the same places
    case 'timestamp': return String(Math.floor(Date.now() / 1000));
    case 'isotimestamp': return new Date().toISOString();
    case 'int': case 'integer': { const lo = numArg(args[0], 0), hi = numArg(args[1], 999); return String(lo + Math.floor(rnd() * (Math.max(hi, lo) - lo + 1))).padStart(numArg(args[2], 0), '0'); }
    case 'amount': case 'decimal': { const lo = numArg(args[0], 10), hi = numArg(args[1], 10000); return (lo + rnd() * (Math.max(hi, lo) - lo)).toFixed(numArg(args[2], 2)); }
    case 'firstname': return pickFrom(rnd, POOL[concrete(region, rnd)].first);
    case 'lastname': return pickFrom(rnd, POOL[concrete(region, rnd)].last);
    case 'name': { const q = POOL[concrete(region, rnd)]; return `${pickFrom(rnd, q.first)} ${pickFrom(rnd, q.last)}`; }
    case 'email': { const q = POOL[concrete(region, rnd)]; return `${ascii(pickFrom(rnd, q.first))}.${ascii(pickFrom(rnd, q.last))}${Math.floor(rnd() * 99)}@example.com`; }
    case 'company': return `${pickFrom(rnd, COMPANIES)} ${pickFrom(rnd, COMPANY_SUFFIX)}`;
    case 'city': return pickFrom(rnd, POOL[concrete(region, rnd)].cities);
    case 'phone': { const q = POOL[concrete(region, rnd)]; return q.phone(rnd) || `+1-555-${String(Math.floor(rnd() * 900) + 100)}-${String(Math.floor(rnd() * 9000) + 1000)}`; }
    case 'date': { if (args.some((x) => /^[a-z]+=/i.test(x))) return ruledDate(args, rnd, n, k); const a = isoToDay(args[0], Date.UTC(2025, 0, 1)), b = isoToDay(args[1], Date.UTC(2025, 11, 31)); const days = Math.max(0, Math.round((b - a) / 86400000)); return dayToIso(a + Math.floor(rnd() * (days + 1)) * 86400000); }
    case 'pick': { const opts = args.join(' ').split('|').map((x) => x.trim()).filter(Boolean); return opts.length ? pickFrom(rnd, opts) : ''; }
    default: return '';
  }
}
