// Fake-data helpers shared by the mock server (templates like {{$name indian}}) and the sample preview in the browser.
// Pure: no Node-only imports, so the same code runs in both and the preview shows exactly what a call will return.
const W = (x) => x.split(' ');
export const POOL = {
  indian: { first: W('Aarav Vivaan Aditya Arjun Reyansh Krishna Ishaan Shaurya Atharv Kabir Rohan Rahul Karan Nikhil Siddharth Varun Amit Anil Sanjay Rajesh Vikram Manish Deepak Suresh Ramesh Harish Naveen Pranav Tarun Yash Aanya Saanvi Ananya Diya Myra Anika Kiara Riya Priya Pooja Neha Sneha Kavya Meera Isha Divya Anjali Sunita Rekha Lakshmi Radha Nisha Swati Shreya Tanvi Aditi Bhavna Madhuri Ritu Sonia Tara'), last: W('Sharma Verma Gupta Mehta Patel Shah Joshi Kulkarni Deshpande Iyer Nair Menon Pillai Reddy Rao Naidu Das Dutta Banerjee Chatterjee Mukherjee Bose Sen Ghosh Singh Kaur Gill Bhatia Kapoor Malhotra Khanna Chopra Agarwal Jain Saxena Mishra Tiwari Pandey Yadav Chauhan Thakur Bhat Shetty Hegde Gowda Naik Desai Parekh Trivedi Bhatt Rana Sinha Mahajan Bajaj Arora Sethi Kohli Anand Bedi') },
  us: { first: W('James John Robert Michael William David Richard Joseph Thomas Charles Christopher Daniel Matthew Anthony Mark Donald Steven Paul Andrew Joshua Kenneth Kevin Brian George Timothy Ronald Jason Edward Ryan Jacob Mary Patricia Jennifer Linda Elizabeth Barbara Susan Jessica Sarah Karen Lisa Nancy Betty Sandra Ashley Emily Donna Michelle Carol Amanda Melissa Deborah Stephanie Rebecca Laura Sharon Cynthia Kathleen Amy Angela Shirley Anna'), last: W('Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Gonzalez Wilson Anderson Thomas Taylor Moore Jackson Martin Lee Perez Thompson White Harris Sanchez Clark Ramirez Lewis Robinson Walker Young Allen King Wright Scott Torres Nguyen Hill Flores Green Adams Nelson Baker Hall Rivera Campbell Mitchell Carter Roberts Gomez Phillips Evans Turner Diaz Parker Cruz Edwards Collins Reyes Stewart Morris Morales Murphy') },
  european: { first: W('Lukas Jonas Felix Leon Paul Maximilian Elias Noah Matteo Luca Lorenzo Hugo Louis Gabriel Arthur Jules Pablo Alvaro Javier Diego Henrik Erik Anders Magnus Piotr Jan Tomas Mateusz Pieter Sven Emma Mia Hannah Sophie Lena Anna Marie Laura Julia Clara Chloe Camille Lea Manon Giulia Sofia Chiara Martina Lucia Carmen Elena Ingrid Astrid Freja Ola Katarzyna Eva Petra'), last: W('Müller Schmidt Schneider Fischer Weber Meyer Wagner Becker Hoffmann Schäfer Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino Greco Dubois Durand Lefebvre Moreau Laurent Simon Michel Garcia Fernandez Gonzalez Rodriguez Lopez Martinez Sanchez Perez Jansen deVries Bakker Visser Smit Meijer Andersson Johansson Karlsson Nilsson Eriksson Larsen Hansen Nielsen Kowalski Nowak Wisniewski Wojcik Novak Horvat Silva Santos Ferreira Pereira') },
};
POOL.mixed = { first: [...POOL.indian.first, ...POOL.us.first, ...POOL.european.first], last: [...POOL.indian.last, ...POOL.us.last, ...POOL.european.last] };
export const COMPANIES = W('Acme Globex Initech Umbrella Hooli Stark Wayne Soylent Northwind Contoso Fabrikam Tailspin Wingtip Litware Adventure Blue-Yonder Coho Proseware Lucerne Margie Relecloud Trey Woodgrove Alpine Bellows Cascade Delta Evergreen Fusion Granite Harbor Ironwood Juniper Keystone Lakeview Meridian Nimbus Orbit Pinnacle Quantum Riverbend Summit Titan Unity Vertex Westgate Zenith');
const COMPANY_SUFFIX = ['Ltd', 'Inc', 'LLC', 'GmbH', 'Corporation', 'Systems', 'Logistics', 'Industries', 'Partners', 'Holdings'];
const CITIES = W('Springfield Rivertown Lakeside Fairview Oakdale Maplewood Brookfield Cedarville Elmwood Greenfield Hillcrest Kingston Lakewood Millbrook Northfield Pinehurst Ridgewood Stonebridge Westbury Yorkshire');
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
/** {{$fn arg arg}} helpers. rnd is the random source: seeded for repeatable data, crypto otherwise. */
export function dynamic(k, rnd = cryptoRand) {
  const parts = k.trim().split(/\s+/); const fn = parts[0].replace(/^\$(random)?/i, '').toLowerCase(); const args = parts.slice(1);
  const region = POOL[String(args[0] || '').toLowerCase()] ? String(args[0]).toLowerCase() : 'mixed';
  switch (fn) {
    case 'guid': case 'uuid': { const b = Array.from({ length: 16 }, () => Math.floor(rnd() * 256)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = b.map((x) => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; }
    case 'timestamp': return String(Math.floor(Date.now() / 1000));
    case 'isotimestamp': return new Date().toISOString();
    case 'int': case 'integer': { const lo = numArg(args[0], 0), hi = numArg(args[1], 999); return String(lo + Math.floor(rnd() * (Math.max(hi, lo) - lo + 1))); }
    case 'amount': case 'decimal': { const lo = numArg(args[0], 10), hi = numArg(args[1], 10000); return (lo + rnd() * (Math.max(hi, lo) - lo)).toFixed(numArg(args[2], 2)); }
    case 'firstname': return pickFrom(rnd, POOL[region].first);
    case 'lastname': return pickFrom(rnd, POOL[region].last);
    case 'name': return `${pickFrom(rnd, POOL[region].first)} ${pickFrom(rnd, POOL[region].last)}`;
    case 'email': { const f = pickFrom(rnd, POOL[region].first).toLowerCase().replace(/[^a-z]/g, ''), l = pickFrom(rnd, POOL[region].last).toLowerCase().replace(/[^a-z]/g, ''); return `${f}.${l}${Math.floor(rnd() * 99)}@example.com`; }
    case 'company': return `${pickFrom(rnd, COMPANIES)} ${pickFrom(rnd, COMPANY_SUFFIX)}`;
    case 'city': return pickFrom(rnd, CITIES);
    case 'phone': return `+1-555-${String(Math.floor(rnd() * 900) + 100)}-${String(Math.floor(rnd() * 9000) + 1000)}`;
    case 'date': { const a = isoToDay(args[0], Date.UTC(2025, 0, 1)), b = isoToDay(args[1], Date.UTC(2025, 11, 31)); const days = Math.max(0, Math.round((b - a) / 86400000)); return dayToIso(a + Math.floor(rnd() * (days + 1)) * 86400000); }
    case 'pick': { const opts = args.join(' ').split('|').map((x) => x.trim()).filter(Boolean); return opts.length ? pickFrom(rnd, opts) : ''; }
    default: return '';
  }
}
