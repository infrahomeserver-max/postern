// Settings → Mock sharing → Mocks: how long the request log is, and the paging a new mock starts with. Saved with your account (settings/mocks).
import { useState, useEffect } from 'react';
import { api } from '../../api.js';

export const RATES = [200, 1000, 5000, 0];
export const LOG_SIZES = [100, 250, 500, 1000];
const whole = (v, lo, hi) => { const n = Math.trunc(Number(v)); return v !== undefined && v !== null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; };
/** total and size stay undefined until they are chosen: each place then keeps the number it always started with. */
export const cleanPrefs = (d) => ({ logMax: LOG_SIZES.includes(d?.logMax) ? d.logMax : 100, rate: RATES.includes(d?.rate) ? d.rate : 200, total: whole(d?.total, 1, 100000), size: whole(d?.size, 1, 10000) });
let cur = cleanPrefs(null);
export const mockPrefs = () => cur;
const load = () => api('/docs/settings').then((l) => { cur = cleanPrefs(l.find((d) => d.id === 'mocks')); dispatchEvent(new Event('postern:mockprefs')); }).catch(() => {});
export async function saveMockPrefs(p) { const next = cleanPrefs({ ...cur, ...p }); await api('/docs/settings/mocks', { method: 'PUT', body: { id: 'mocks', ...next } }); cur = next; dispatchEvent(new Event('postern:mockprefs')); }
export function useMockPrefs() { const [p, setP] = useState(cur); useEffect(() => { const h = () => setP(cur); addEventListener('postern:mockprefs', h); load(); return () => removeEventListener('postern:mockprefs', h); }, []); return p; }
