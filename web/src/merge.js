// Three-way merge of saved items: `base` is the copy both sides started from, `mine` and `theirs` are what became of it.
// Lists whose entries have an id (routes, examples, requests) are merged entry by entry, objects key by key; anything else changed on both sides is a conflict.
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!plain(a) || !plain(b)) return false;
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
}
const idList = (a) => Array.isArray(a) && a.every((x) => plain(x) && x.id !== undefined && x.id !== null) && new Set(a.map((x) => x.id)).size === a.length;
const label = (x, k) => String(x?.name || x?.path || x?.key || k);

/** prefer: whose value counts where both sides changed the same thing ('mine' or 'theirs'). conflicts: readable places, for example "routes › Get users › body". */
export function merge3(base, mine, theirs, prefer = 'mine') {
  const conflicts = [];
  const one = (b, m, t, at) => {
    if (same(m, t)) return m; if (same(m, b)) return t; if (same(t, b)) return m;
    if (plain(m) && plain(t)) return object(plain(b) ? b : {}, m, t, at);
    if (idList(m) && idList(t) && (b === undefined || idList(b))) return list(b || [], m, t, at);
    conflicts.push(at.join(' › ')); return prefer === 'theirs' ? t : m;
  };
  const object = (b, m, t, at) => { const out = {}; for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) { if (k === '_updated') continue; const v = one(b[k], m[k], t[k], [...at, k]); if (v !== undefined) out[k] = v; } return out; };
  const list = (b, m, t, at) => {
    const B = new Map(b.map((x) => [x.id, x])), M = new Map(m.map((x) => [x.id, x])), T = new Map(t.map((x) => [x.id, x])); const got = new Map();
    for (const id of new Set([...T.keys(), ...M.keys()])) { const v = one(B.get(id), M.get(id), T.get(id), [...at, label(M.get(id) || T.get(id), id)]); if (v !== undefined) got.set(id, v); }
    // the order: mine if I moved something, else theirs; entries only the other side has go behind the entry they follow there
    const order = (x) => x.filter((e) => B.has(e.id)).map((e) => e.id); const both = (x, y) => { const s = new Set(y); return x.filter((id) => s.has(id)); };
    const moved = !same(both(order(m), order(b)), both(order(b), order(m)).filter((id) => M.has(id)));
    const [first, second] = moved ? [m, t] : [t, m]; const ids = first.map((x) => x.id).filter((id) => got.has(id));
    second.forEach((x, i) => { if (!got.has(x.id) || ids.includes(x.id)) return; let at2 = 0; for (let j = i - 1; j >= 0; j--) { const p = ids.indexOf(second[j].id); if (p >= 0) { at2 = p + 1; break; } } ids.splice(at2, 0, x.id); });
    return ids.map((id) => got.get(id));
  };
  return { doc: object(base || {}, mine || {}, theirs || {}, []), conflicts };
}
