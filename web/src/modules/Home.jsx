import { useEffect } from 'react';
import { useDocs } from '../api.js';
import { Icon, Logo } from '../ui.jsx';
import { ModeSwitch } from './PublicServer.jsx';
import { useNet, chipText, MODE_LABEL } from '../net.jsx';
import { NAME, VERSION } from '../brand.js';

const hour = () => { const h = new Date().getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const when = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleDateString(); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The landing screen: every part of Postern in one place, plus the few things you reach for most. */
export default function Home({ user, go, run, openNet, active }) {
  useEffect(() => { if (active) for (const k of ['history', 'collection', 'mock', 'environment']) window.dispatchEvent(new CustomEvent('postern:docs-changed', { detail: k })); }, [active]); // fresh numbers each time you come back
  const colls = useDocs('collection'), envs = useDocs('environment'), mocks = useDocs('mock'), hist = useDocs('history');
  const { act } = useNet();
  const recent = (hist.items || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 6);
  const nColl = colls.items?.length ?? 0, nEnv = envs.items?.length ?? 0, nMock = mocks.items?.length ?? 0;
  const mode = act?.mode;
  const tiles = [
    { id: 'api', icon: 'api', title: 'Requests', text: 'Send REST and SOAP requests, keep them in collections, use environments.', foot: `${plural(nColl, 'collection')} · ${plural(nEnv, 'environment')}` },
    { id: 'sftp', icon: 'transfer', title: 'Transfer', text: 'Browse and move files over SFTP, with saved connections.', foot: 'SFTP' },
    { id: 'mock', icon: 'mock', title: 'Mocks', text: 'Fake servers that answer like the real thing, for you or your team.', foot: `${plural(nMock, 'mock')}${mode ? ' · ' + (mode === 'off' ? 'server off' : MODE_LABEL[mode]?.toLowerCase()) : ''}` },
    { id: 'settings', icon: 'gear', title: 'Settings', text: 'Appearance, network, mock sharing, backups and your account.', foot: `${NAME} ${VERSION}` },
  ];
  return (
    <div className="home" data-testid="home">
      <div className="home-in">
        <header className="home-head">
          <Logo s={44} />
          <div><h1>{hour()}, {user.username}</h1><p className="muted">{NAME} is your workspace for APIs, SOAP services, file transfers and mock servers.</p></div>
        </header>

        <section aria-label="Sections" className="home-tiles">
          {tiles.map((t) => <button key={t.id} className="home-tile" onClick={() => go(t.id)} aria-label={'Open ' + t.title}><span className="ti"><Icon n={t.icon} s={22} /></span><b>{t.title}</b><span className="muted tx">{t.text}</span><span className="tf">{t.foot}</span></button>)}
        </section>
        <p className="muted" style={{ margin: '-8px 0 0', fontSize: 12.5 }}>Coming soon: SSH terminal and Database client.</p>

        <div className="home-cols">
          <section className="home-card" aria-label="Quick start">
            <h2>Start something</h2>
            <div className="col" style={{ gap: 8, alignItems: 'flex-start' }}>
              <button className="btn primary" onClick={() => run('newTab')}><Icon n="plus" s={14} />New request <span style={{ marginLeft: 6, opacity: .8, fontSize: 12 }}>Ctrl+T</span></button>
              <button className="btn" onClick={() => go('mock')}><Icon n="mock" s={14} />New mock server</button>
              <button className="btn" onClick={() => go('sftp')}><Icon n="transfer" s={14} />Open a file transfer</button>
              <button className="btn" onClick={openNet}><Icon n="globe" s={14} />Mock sharing settings</button>
              <button data-tour="home-guide" className="btn" onClick={() => go('guide')}><Icon n="help" s={14} />Guide and walkthroughs</button>
            </div>
          </section>

          <section className="home-card" aria-label="Mock server" data-tour="home-mock">
            <h2>Mock server</h2>
            {act ? <div className="col" style={{ gap: 8 }}>
              <span className="muted" data-testid="home-mock-state">{chipText(act)}{mode === 'lan' || mode === 'internet' ? ` · ${plural(act.shared, 'shared mock')}` : ''}</span>
              <ModeSwitch mode={act.mode} admin={act.isAdmin} until={act.internetUntil} compact />
              <span className="muted" style={{ fontSize: 12 }}>{mode === 'off' ? 'Nothing listens on the mock port. Turn it on only when you need a shared address.' : 'Switch it off when you are not using it.'}</span>
            </div> : <span className="muted">Loading…</span>}
          </section>

          <section className="home-card wide" aria-label="Recent requests">
            <h2>Recent requests</h2>
            {recent.length ? <div className="col" style={{ gap: 2 }}>
              {recent.map((h) => <div key={h.id} className="home-row"><span className={'method m-' + (h.req?.soap ? 'SOAP' : h.method)}>{h.req?.soap ? 'SOAP' : h.method}</span><span className="grow ellipsis mono" style={{ fontSize: 12 }}>{String(h.url || '').replace(/^https?:\/\//, '')}</span><span className={'chip s' + Math.min(5, Math.max(2, Math.floor((h.status || 200) / 100)))} style={{ padding: '0 6px' }}>{h.status}</span><span className="muted" style={{ fontSize: 12, width: 74, textAlign: 'right' }}>{when(h.at)}</span></div>)}
              <button className="btn sm ghost" style={{ alignSelf: 'flex-start', marginTop: 6 }} onClick={() => go('api')}>Open Requests</button>
            </div> : <span className="muted">Requests you send will appear here.</span>}
          </section>
        </div>
      </div>
    </div>);
}
