import { useEffect, useState } from 'react';
import { api, fmtDate } from '../../api.js';
import { Modal, Spinner } from '../../ui.jsx';

const some = (l) => l.slice(0, 3).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '');
/** "2 changed: a, b · 1 added: c" */
export const said = (t) => [[t.changed, 'changed'], [t.added, 'added'], [t.removed, 'deleted']].filter(([l]) => l.length).map(([l, w]) => `${l.length} ${w}: ${some(l)}`).concat(t.other ? ['settings or order changed'] : []).join(' · ') || 'no difference';
/** The earlier versions of one mock. Going back replaces its routes and settings; address, keys and sharing stay. */
export default function History({ mock, onBack, onClose }) {
  const [list, setList] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(0);
  useEffect(() => { api(`/docs/mock/${mock.id}/history`).then(setList).catch((e) => { setErr(e.message); setList([]); }); }, [mock.id, mock._updated]);
  const back = async (v) => { setBusy(v.at); try { await onBack(await api(`/docs/mock/${mock.id}/history/${v.at}`), v); } catch (e) { setErr(e.message); } setBusy(0); };
  return (
    <Modal wide title={`History of ${mock.name}`} onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      {err && <div className="err-text" role="alert">{err}</div>}
      {list === null ? <Spinner /> : !list.length ? <div className="empty" style={{ padding: 30 }}>No earlier versions yet. They are kept from now on, each time you change this mock.</div>
        : <table className="kv hist" data-testid="mock-history"><thead><tr><th style={{ width: 170 }}>Version of</th><th style={{ width: 70 }}>Routes</th><th>Changed after it</th><th style={{ width: 90 }} /></tr></thead>
          <tbody>{list.map((v) => <tr key={v.at}><td>{fmtDate(v.at)}</td><td>{v.routes}</td><td>{said(v.then)}</td><td><button type="button" className="btn sm" disabled={!!busy} data-testid="history-restore" onClick={() => back(v)}>{busy === v.at ? <Spinner /> : 'Restore'}</button></td></tr>)}</tbody></table>}
      <p className="muted" style={{ marginBottom: 0 }}>The last 20 versions are kept. Restoring leaves the address, keys and sharing as they are, and can be restored back.</p>
    </Modal>);
}
