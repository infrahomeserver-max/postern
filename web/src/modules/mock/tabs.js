// The list of open routes in Mocks: [{ m: mock id, r: route id }]. Pure functions, so the rules can be tested without a browser.
const KEY = 'dh.mockTabs';
const eq = (a, b) => !!a && !!b && a.m === b.m && a.r === b.r;
export const loadTabs = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((t) => t && typeof t.m === 'string' && typeof t.r === 'string').slice(0, 50) : []; } catch { return []; } };
export const saveTabs = (t) => { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* private mode */ } };
export const openTab = (tabs, t) => (tabs.some((x) => eq(x, t)) ? tabs : [...tabs, t].slice(-50));
/** Close `t`. `next` is the tab to show when `t` was the active one: the one to the right, else the one to the left. */
export function closeTab(tabs, t, active) {
  const i = tabs.findIndex((x) => eq(x, t)); if (i < 0) return { tabs, next: active };
  const rest = tabs.filter((_, j) => j !== i); return { tabs: rest, next: eq(t, active) ? rest[i] || rest[i - 1] || null : active };
}
/** Tabs of routes that no longer exist go away. Returns the same array when nothing changed. */
export function pruneTabs(tabs, mocks) { const ok = tabs.filter((t) => mocks.some((m) => m.id === t.m && (m.routes || []).some((r) => r.id === t.r))); return ok.length === tabs.length ? tabs : ok; }
export function dropTab(tabs, from, to, after) { if (eq(from, to)) return tabs; const rest = tabs.filter((t) => !eq(t, from)); const i = rest.findIndex((t) => eq(t, to)); if (i < 0) return tabs; rest.splice(i + (after ? 1 : 0), 0, from); return rest; }
