/** Every site and mock is in a folder. One without a folder of its own is shown in this one; nothing is stored for it, so older versions still read the item. */
export const GENERAL = 'General';
export const folderOf = (x) => x?.folder || GENERAL;
/** What to store for a folder chosen on screen. */
export const stored = (name) => (name === GENERAL ? '' : name || '');
/** The folders to list: those with something in them and the empty ones kept in this browser. General comes last, and only when it holds something or there is no other. */
export function folderList(items = [], kept = []) {
  const m = new Map(); for (const f of kept) { const n = typeof f === 'string' ? f : f?.name; if (n) m.set(n, f.icon || 'folder'); }
  for (const x of items) { const n = folderOf(x); m.set(n, x.folderIcon || m.get(n) || 'folder'); }
  return [...m].map(([name, icon]) => ({ name, icon })).sort((a, b) => (a.name === GENERAL) - (b.name === GENERAL) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
}
export const FOLDER_ICONS = ['folder', 'box', 'db', 'globe', 'server', 'file', 'lock', 'shield', 'pulse', 'term', 'send', 'link'];   // never the icons of the main screens (Requests, Transfer, Mocks)
