import { useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../../api.js';
import { Icon, Modal } from '../../ui.jsx';
import { nameFilter } from '../../../../server/namefilter.js';

const EVT = 'postern:tx-options', DEF = { limitKB: 0, on: false, skip: '', only: '' };
/** Speed limit and name filter, saved on the server (settings/transfer). Every screen that shows them stays in step. */
export function useTxOptions() {
  const [o, setO] = useState(DEF);
  useEffect(() => { let on = true; api('/docs/settings').then((l) => { const d = l.find((x) => x.id === 'transfer'); if (on && d) setO({ ...DEF, ...d }); }).catch(() => {}); const h = (e) => setO(e.detail); addEventListener(EVT, h); return () => { on = false; removeEventListener(EVT, h); }; }, []);
  const save = useCallback(async (patch) => { const { id: _i, _updated, ...n } = { ...o, ...patch }; await api('/docs/settings/transfer', { method: 'PUT', body: n }); dispatchEvent(new CustomEvent(EVT, { detail: n })); }, [o]);
  return [o, save];
}
const STEPS = [[0, 'No speed limit'], [256, '256 KB/s'], [1024, '1 MB/s'], [5120, '5 MB/s'], [20480, '20 MB/s']];
export const rateText = (kb) => STEPS.find(([v]) => v === kb)?.[1] || (kb % 1024 === 0 ? `${kb / 1024} MB/s` : `${kb} KB/s`);
export function SpeedLimit({ o, save, dlg, toast }) {
  const pick = async (v) => { try { if (v !== 'own') return await save({ limitKB: Number(v) }); const t = await dlg.prompt('Speed limit in KB per second', String(o.limitKB || 500), 'e.g. 500 (1024 = 1 MB)'); if (!t) return; const n = Math.trunc(Number(t)); if (!(n >= 10 && n <= 10_000_000)) return toast('Type a number from 10 to 10,000,000', 'error'); await save({ limitKB: n }); } catch (e) { toast(e.message, 'error'); } };
  return <select value={o.limitKB} onChange={(e) => pick(e.target.value)} aria-label="Speed limit" title="For everything you transfer, all connections together. A change counts at once." data-testid="tx-limit" className={o.limitKB ? 'tx-on' : ''}>{STEPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}{!STEPS.some(([v]) => v === o.limitKB) && <option value={o.limitKB}>{rateText(o.limitKB)}</option>}<option value="own">Other…</option></select>;
}
const TRY = ['report.csv', 'notes.txt', 'draft.tmp', 'Thumbs.db', 'photo.jpg'];
export function FilterForm({ o, save, toast, onDone }) {
  const [f, setF] = useState({ on: true, skip: o.skip, only: o.only }); useEffect(() => setF({ on: o.on || !(o.skip || o.only), skip: o.skip, only: o.only }), [o.on, o.skip, o.only]);
  const out = useMemo(() => nameFilter({ ...f, on: true }), [f]); const go = async (x) => { try { await save(x); onDone?.(); if (!onDone) toast('Saved', 'success'); } catch (e) { toast(e.message, 'error'); } };
  return <form onSubmit={(e) => { e.preventDefault(); go(f); }} data-testid="tx-filter-form">
    <p className="muted" style={{ marginTop: 0 }}>Counts for what is inside a folder you transfer or compare. A single file you pick yourself always goes.</p>
    <div className="form"><label>Leave out</label><input className="mono" value={f.skip} onChange={(e) => setF({ ...f, skip: e.target.value })} placeholder="*.tmp, Thumbs.db, node_modules/" spellCheck={false} data-testid="tx-skip" />
      <label>Only these files</label><input className="mono" value={f.only} onChange={(e) => setF({ ...f, only: e.target.value })} placeholder="empty = all, e.g. *.csv, *.xlsx" spellCheck={false} data-testid="tx-only" />
      <label>Use the filter</label><div><input type="checkbox" checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} /></div></div>
    <p className="muted" style={{ fontSize: 12 }}><code>*</code> stands for any text, <code>?</code> for one character. A <code>/</code> at the end means a folder. Separate with commas. Capital letters do not matter.</p>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}><span className="muted">Example:</span>{TRY.map((n) => { const x = f.on && out?.(n, false); return <span key={n} className={'chip ' + (x ? 'err' : 'ok')} style={x ? { textDecoration: 'line-through' } : undefined}>{n}</span>; })}</div>
    <div className="row" style={{ gap: 8, marginTop: 14 }}><button className="btn primary" data-testid="tx-filter-save">Save</button>{onDone && <button type="button" className="btn" onClick={onDone}>Cancel</button>}</div>
  </form>;
}
export const FilterButton = ({ o, save, toast }) => { const [open, setOpen] = useState(false); return <><button className={'btn sm' + (o.on && (o.skip || o.only) ? ' tx-on' : '')} data-testid="tx-filter" onClick={() => setOpen(true)} title={o.on && (o.skip || o.only) ? `On.${o.skip ? ' Leaves out: ' + o.skip : ''}${o.only ? ' Only: ' + o.only : ''}` : 'Leave out files by name, for example *.tmp'}><Icon n="filter" s={13} />Filter{o.on && (o.skip || o.only) ? ': on' : ''}</button>{open && <Modal title="Name filter" onClose={() => setOpen(false)}><FilterForm o={o} save={save} toast={toast} onDone={() => setOpen(false)} /></Modal>}</>; };
export function TransferSettings({ dlg, toast }) {
  const [o, save] = useTxOptions();
  return <><div className="form" style={{ maxWidth: 520 }}><label>Speed limit</label><div><SpeedLimit o={o} save={save} dlg={dlg} toast={toast} /></div></div><div style={{ height: 14 }} /><b>Name filter</b><FilterForm o={o} save={save} toast={toast} /></>;
}
