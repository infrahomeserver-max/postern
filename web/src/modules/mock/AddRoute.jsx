import { useState } from 'react';
import { Modal } from '../../ui.jsx';
import { takenBy, freePath, routeLabel } from './clash.js';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ANY'];
/** Asks for name, method and path before a route is made, and says when another route would answer instead. */
export default function AddRoute({ mock, onAdd, onClose }) {
  const routes = mock.routes || []; const [v, setV] = useState({ name: '', method: 'GET', path: freePath(routes, 'GET', '/new') }); const set = (p) => setV((x) => ({ ...x, ...p }));
  const path = '/' + v.path.trim().replace(/^\/+/, ''); const other = takenBy(routes, { method: v.method, path });
  const go = (e) => { e?.preventDefault(); onAdd({ ...v, name: v.name.trim(), path }); };
  return (
    <Modal title={`Add a route to ${mock.name}`} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="add-route" className="btn primary" data-testid="route-add-ok">Add route</button></>}>
      <form id="add-route" className="form" onSubmit={go} data-testid="add-route">
        <label htmlFor="ar-name">Name</label><input id="ar-name" autoFocus value={v.name} onChange={(e) => set({ name: e.target.value })} placeholder="optional, e.g. List orders" />
        <label htmlFor="ar-method">Method</label><div><select id="ar-method" value={v.method} onChange={(e) => set({ method: e.target.value })} className={'m-' + v.method} style={{ width: 120, fontWeight: 700 }}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
        <label htmlFor="ar-path">Path</label><input id="ar-path" className="mono" value={v.path} onChange={(e) => set({ path: e.target.value })} placeholder="/orders/:id" spellCheck={false} data-testid="add-route-path" />
        {other && <><span /><div className="row warn-line" role="alert" data-testid="add-route-warn"><span className="grow">{routeLabel(other)} already answers {v.method} {path}. This one would never be used.</span><button type="button" className="btn sm" onClick={() => set({ path: freePath(routes, v.method, path) })}>Use {freePath(routes, v.method, path)}</button></div></>}
      </form>
    </Modal>);
}
