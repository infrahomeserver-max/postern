import { useEffect, useRef } from 'react';
import { Modal, useToast } from './ui.jsx';

/** What a screen has to say about saving: a question when the same thing was changed in two windows, and a word when the connection goes and comes back. */
export default function DocNotices({ docs, what }) {
  const toast = useToast(); const was = useRef('saved');
  useEffect(() => {
    if (docs.saveState === 'offline' && was.current !== 'offline') { was.current = 'offline'; toast('Not saved yet. Postern keeps your changes and tries again by itself.', 'error'); }
    else if (docs.saveState === 'error' && was.current !== 'error') { was.current = 'error'; toast('Not saved: ' + (docs.saveMsg || 'the server refused the change'), 'error'); }
    else if (docs.saveState === 'saved') { if (was.current === 'offline') toast('Saved. The connection is back.', 'success'); was.current = 'saved'; }
  }, [docs.saveState]); // eslint-disable-line
  const q = docs.questions[0]; if (!q) return null; const name = q.doc?.name || 'This ' + what;
  if (q.kind === 'gone') return <Modal title={`Deleted in another window`} onClose={() => q.answer('mine')} footer={<><button className="btn danger" data-testid="conflict-theirs" onClick={() => q.answer('theirs')}>Delete it here too</button><button className="btn primary" data-testid="conflict-mine" onClick={() => q.answer('mine')}>Keep it</button></>}>
    <div>“{name}” was deleted in another window while you were editing it here.</div></Modal>;
  return <Modal title="Changed in two windows" onClose={() => q.answer('mine')} footer={<><button className="btn" data-testid="conflict-theirs" onClick={() => q.answer('theirs')}>Use the other window’s</button><button className="btn primary" data-testid="conflict-mine" onClick={() => q.answer('mine')}>Keep mine</button></>}>
    <div data-testid="conflict-box"><p style={{ marginTop: 0 }}>These parts of “{name}” were changed here and in another window:</p>
      <ul style={{ margin: '0 0 10px 18px', padding: 0, lineHeight: 1.7 }}>{q.conflicts.slice(0, 8).map((c) => <li key={c}>{c}</li>)}{q.conflicts.length > 8 && <li className="muted">and {q.conflicts.length - 8} more</li>}</ul>
      <p className="muted" style={{ margin: 0 }}>Everything else from both windows is kept either way.</p></div></Modal>;
}
