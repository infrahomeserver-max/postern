// Site lists of other transfer tools (XML): reading, and writing one that they can open.
import { readXml, kid, textOf, esc } from '../../xmlread.js';

const ROOT = 'FileZilla3';   // the outer element those files must have; without it the tool refuses them
const FROM = { 0: 'ftp', 1: 'sftp', 3: 'ftps-implicit', 4: 'ftps', 6: 'ftp' }; const TO = { ftp: 6, sftp: 1, 'ftps-implicit': 3, ftps: 4 };
const PORT = { sftp: 22, ftp: 21, ftps: 21, 'ftps-implicit': 990 };
const utf8 = (b64) => { try { return new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0))); } catch { return ''; } };
/** "1 0 3 var 3 www" → /var/www */
export const pathOf = (s) => { const t = String(s || ''); const p = /^(\d+) (\d+) ?(.*)$/s.exec(t); if (!p) return t.startsWith('/') ? t : ''; let rest = p[3], out = ''; while (rest) { const m = /^(\d+) /.exec(rest); if (!m) break; const n = Number(m[1]); out += '/' + rest.slice(m[0].length, m[0].length + n); rest = rest.slice(m[0].length + n).replace(/^ /, ''); } return out; };
export const pathTo = (p) => (p?.startsWith('/') ? ['1 0', ...p.split('/').filter(Boolean).map((x) => `${x.length} ${x}`)].join(' ') : '');
/** → { sites, skipped: [{ name, why }], keys }. Folders in folders become one name: "Customers / Test". */
export function readSites(xml, newId) {
  const root = readXml(xml); const sites = [], skipped = []; let keys = 0;
  const walk = (n, path) => n.kids.forEach((k) => {
    if (k.name === 'Folder') return walk(k, [...path, k.text.trim()].filter(Boolean)); if (k.name === 'Servers') return walk(k, path); if (k.name !== 'Server') return;
    const proto = FROM[textOf(k, 'Protocol') || '0'], host = textOf(k, 'Host'), name = textOf(k, 'Name') || k.text.trim() || host; if (!host) return;
    if (!proto) { skipped.push({ name, why: 'a cloud service or a kind Postern does not have' }); return; }
    const pass = kid(k, 'Pass'); const password = pass ? (pass.attrs.encoding === 'base64' ? utf8(pass.text) : pass.attrs.encoding ? '' : pass.text) : ''; const type = textOf(k, 'Logontype'); const key = textOf(k, 'Keyfile'); if (key) keys++;
    sites.push({ id: newId(), name, protocol: proto, host, port: Number(textOf(k, 'Port')) || PORT[proto], username: textOf(k, 'User'), anonymous: type === '0' && proto !== 'sftp', authType: proto === 'sftp' && (type === '5' || key) ? 'key' : proto === 'sftp' && type === '3' ? 'interactive' : 'password', password, folder: path.join(' / ').slice(0, 60), defaultPath: pathOf(textOf(k, 'RemoteDir')), notes: [textOf(k, 'Comments'), key && `Key file: ${key}`].filter(Boolean).join('\n').slice(0, 500) });
  });
  walk(root, []); return { sites, skipped, keys };
}
/** The saved sites for another tool. Passwords and keys are never in it: that tool asks for them. */
export function writeSites(sites) {
  const tree = { kids: new Map(), list: [] }; for (const s of sites) { let at = tree; for (const p of String(s.folder || '').split(' / ').filter(Boolean)) { if (!at.kids.has(p)) at.kids.set(p, { kids: new Map(), list: [] }); at = at.kids.get(p); } at.list.push(s); }
  const one = (s, t) => { const p = s.protocol || 'sftp'; const type = s.anonymous ? 0 : s.authType === 'key' ? 5 : s.authType === 'interactive' ? 3 : 2; const el = (k, v) => (v === '' || v === undefined ? '' : `\n${t}  <${k}>${esc(v)}</${k}>`);
    return `${t}<Server>${el('Host', s.host)}${el('Port', s.port)}${el('Protocol', TO[p] ?? 1)}${el('Type', 0)}${el('User', s.username)}${el('Logontype', type)}${el('EncodingType', 'Auto')}${el('BypassProxy', 0)}${el('Name', s.name || s.host)}${el('Comments', s.notes)}${el('RemoteDir', pathTo(s.defaultPath))}\n${t}</Server>`; };
  const put = (n, t) => [...[...n.kids].map(([name, k]) => `${t}<Folder expanded="1">${esc(name)}\n${put(k, t + '  ')}\n${t}</Folder>`), ...n.list.map((s) => one(s, t))].join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${ROOT} version="3.60.0" platform="*nix">\n  <Servers>\n${put(tree, '    ')}\n  </Servers>\n</${ROOT}>\n`;
}
