// What plain SFTP cannot tell: the server's time zone and the "changed" time of files. Asked with a small read-only command over the same SSH connection,
// only after the person switched it on. Servers that allow file transfer only refuse it; that is not an error.
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const command = (script, ...args) => `exec sh -c ${q(script)} sh ${args.map(q).join(' ')}`;
/** Runs one command; resolves with its output, or null when the server does not allow it, it fails or takes too long. */
export function run(client, script, args = [], { ms = 6000, max = 8 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const ssh = client?.isFtp ? null : client?.client; if (!ssh?.exec) return resolve(null);
    let done = false, ch = null, size = 0; const out = []; const end = (v) => { if (done) return; done = true; clearTimeout(t); try { ch?.close(); } catch { /* ignore */ } resolve(v); }; const t = setTimeout(() => end(null), ms);
    try {
      ssh.exec(command(script, ...args), (e, c) => {
        if (e) return end(null); ch = c; if (done) { c.close(); return undefined; }
        c.on('data', (d) => { size += d.length; if (size > max) end(null); else out.push(d); }).on('error', () => end(null)).on('close', (code) => end(code === 0 || code === undefined ? Buffer.concat(out).toString('utf8') : null)); c.stderr?.resume(); return undefined;
      });
    } catch { end(null); }
  });
}
const valid = (z) => { try { return /^[A-Za-z][\w+-]*(\/[\w+-]+)*$/.test(z) && !!new Intl.DateTimeFormat('en', { timeZone: z }); } catch { return false; } };
/** "+0530\nAsia/Kolkata\n…" → { offset: 330, name: 'Asia/Kolkata' }. The name is better: it knows summer and winter time. */
export function readZone(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()); const m = /^([+-])(\d\d)(\d\d)$/.exec(lines[0] || ''); if (!m) return null;
  const offset = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])); if (Math.abs(offset) > 16 * 60) return null;
  const now = (z) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date()).map((x) => [x.type, Number(x.value)])); const d = new Date(); return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(d.getTime() / 60000) * 60000) / 60000); };
  const name = lines.slice(1).map((l) => l.replace(/^:/, '').replace(/^.*zoneinfo\/(posix\/|right\/)?/, '')).find((l) => valid(l) && now(l) === offset) || '';   // a name that does not fit the clock is not believed
  return { offset, name };
}
export const zoneOf = async (client) => readZone(await run(client, 'date +%z; echo "$TZ"; cat /etc/timezone 2>/dev/null || echo; readlink /etc/localtime 2>/dev/null; true'));
/** "1767225600.5 name\0…" or one per line with ./ in front → Map(name → ms) */
export function readChanged(text) { const m = new Map(); for (const l of String(text).split(text.includes('\0') ? '\0' : '\n')) { const x = /^(\d+(?:\.\d+)?) (?:\.\/)?([\s\S]+)$/.exec(l); if (x) m.set(x[2], Math.round(Number(x[1]) * 1000)); } return m; }
/** When each file of a folder was last changed (content, rights, owner or name), or null. */
export async function changedIn(client, dir) {
  const r = await run(client, 'cd "$1" >/dev/null 2>&1 || exit 3; find . -maxdepth 1 -mindepth 1 -printf "%C@ %f\\0" 2>/dev/null || find . -maxdepth 1 -mindepth 1 -exec stat -c "%Z %n" {} + 2>/dev/null || find . -maxdepth 1 -mindepth 1 -exec stat -f "%c %N" {} + 2>/dev/null', [dir]);
  return r === null ? null : readChanged(r);
}
