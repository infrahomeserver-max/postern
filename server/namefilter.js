// Name filters for folder transfers and folder compare. Pure; also used by the screen.
//   *.tmp   any name ending in .tmp      Thumbs.db   that name      node_modules/   folders with that name      ? = one character
const split = (t) => String(t || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 100).map((x) => x.slice(0, 200));
const one = (p) => { const dir = p.endsWith('/'); const re = new RegExp('^' + p.replace(/\/+$/, '').replace(/\*+/g, '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'); return { dir, re }; };
/** Returns leftOut(name, isFolder), or null when the filter is off or empty. "only" counts for files: a folder is always looked into. */
export function nameFilter({ on, skip, only } = {}) {
  const s = split(skip).map(one), o = split(only).map(one).filter((x) => !x.dir); if (!on || (!s.length && !o.length)) return null;
  return (name, isFolder) => s.some((p) => (!p.dir || isFolder) && p.re.test(name)) || (!isFolder && o.length > 0 && !o.some((p) => p.re.test(name)));
}
/** With "only" on, folders in which nothing is left are not made at the other side. */
export const dropEmptyFolders = (entries) => { const used = new Set(); for (const e of entries) if (!e.dir) { let p = e.rel; while (p.includes('/')) { p = p.slice(0, p.lastIndexOf('/')); if (used.has(p)) break; used.add(p); } } return entries.filter((e) => !e.dir || e.rel === '' || used.has(e.rel)); };
