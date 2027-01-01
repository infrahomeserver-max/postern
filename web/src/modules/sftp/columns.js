// The columns of a file list and the time zone its times are shown in. Chosen with a right-click on the headings, kept in this browser, the same for every pane.
import { useEffect, useState } from 'react';
import { fmtDate } from '../../api.js';

/** id: [heading, width, explanation, where it can be known: l = this computer, s = SFTP, f = FTP] */
export const COLS = {
  size: ['Size', 78, 'Size of the file', 'lsf'],
  mtime: ['Modified', 138, 'When the content was last written', 'lsf'],
  atime: ['Accessed', 138, 'When the file was last read. Many computers update this only once a day, or never', 'ls'],
  ctime: ['Changed', 138, 'When the content, name, rights or owner last changed', 'ls'],
  btime: ['Created', 138, 'When the file was made on this computer', 'l'],
  perm: ['Permissions', 88, 'Rights of owner, group and others', 'sf'],
  owner: ['Owner', 110, 'Owner and group', 'sf'],
};
const LS = 'dh.txCols', EVT = 'postern:txcols', DEF = { on: ['size', 'mtime', 'perm'], zone: 'here' };
const clean = (v) => ({ on: Array.isArray(v?.on) ? Object.keys(COLS).filter((k) => v.on.includes(k)) : DEF.on, zone: ['here', 'server', 'utc'].includes(v?.zone) ? v.zone : 'here' });
const read = () => { try { return clean(JSON.parse(localStorage.getItem(LS) || 'null')); } catch { return DEF; } };
export function useColumns() {
  const [c, setC] = useState(read); useEffect(() => { const h = () => setC(read()); addEventListener(EVT, h); return () => removeEventListener(EVT, h); }, []);
  const save = (p) => { try { localStorage.setItem(LS, JSON.stringify(clean({ ...read(), ...p }))); } catch { /* private mode */ } dispatchEvent(new Event(EVT)); };
  return { ...c, save, toggle: (k) => { const on = read().on; save({ on: on.includes(k) ? on.filter((x) => x !== k) : [...on, k] }); } };
}
/** What one pane can show. `place`: l, s or f. */
export const shown = (on, place) => Object.keys(COLS).filter((k) => on.includes(k) && COLS[k][3].includes(place));
const two = (n) => String(n).padStart(2, '0');
export const offsetText = (min) => `UTC${min < 0 ? '−' : '+'}${two(Math.floor(Math.abs(min) / 60))}:${two(Math.abs(min) % 60)}`;
export const here = () => { let name = ''; try { name = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* unknown */ } return { name, offset: -new Date().getTimezoneOffset() }; };
export const zoneText = (z) => (z ? (z.name ? `${z.name}, ${offsetText(z.offset)}` : offsetText(z.offset)) : 'not known');
const made = new Map();
/** A function that writes a time in a zone, in the same form as everywhere else. A server known by its offset only gets that offset for every date. */
export function writer(zone) {
  if (!zone) return fmtDate; const k = zone.name || zone.offset; if (made.has(k)) return made.get(k); const name = zone.name || 'UTC', shift = zone.name ? 0 : zone.offset * 60000;
  const d = new Intl.DateTimeFormat([], { day: '2-digit', month: 'short', year: 'numeric', timeZone: name }), t = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: name }); const f = (x) => (x ? `${d.format(x + shift)} ${t.format(x + shift)}` : ''); made.set(k, f); return f;
}
