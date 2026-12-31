// A very small WebSocket server for the tests: says hello, answers every text with "echo: …" (binary comes back as it is), closes on "bye".
import http from 'node:http'; import crypto from 'node:crypto';
const frame = (op, data) => { const n = data.length; const h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })(); return Buffer.concat([h, data]); };
export async function wsServer() {
  const seen = [], socks = new Set(); const srv = http.createServer((q, r) => { r.statusCode = 200; r.end('plain'); });
  srv.on('upgrade', (q, s) => {
    seen.push({ url: q.url, headers: q.headers }); if (q.url.startsWith('/no')) { s.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); return; } if (q.url.startsWith('/never')) { socks.add(s); return; }
    const p = (q.headers['sec-websocket-protocol'] || '').split(',')[0].trim(); s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n${p ? `Sec-WebSocket-Protocol: ${p}\r\n` : ''}\r\n`);
    socks.add(s); s.on('close', () => socks.delete(s)); s.on('error', () => {}); s.write(frame(1, Buffer.from('{"hello":"world"}'))); let buf = Buffer.alloc(0);
    s.on('data', (d) => { buf = Buffer.concat([buf, d]); for (;;) { if (buf.length < 6) return; const op = buf[0] & 15; let n = buf[1] & 127, at = 2; if (n === 126) { n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 14) return; n = Number(buf.readBigUInt64BE(2)); at = 10; } if (buf.length < at + 4 + n) return;
      const mask = buf.subarray(at, at + 4); const data = Buffer.from(buf.subarray(at + 4, at + 4 + n)).map((x, i) => x ^ mask[i % 4]); buf = buf.subarray(at + 4 + n);
      if (op === 8) { s.end(frame(8, data)); return; } if (op === 1) { const t = data.toString(); if (t === 'bye') s.write(frame(8, Buffer.concat([Buffer.from([0x0f, 0xa1]), Buffer.from('see you')]))); else s.write(frame(1, Buffer.from('echo: ' + t))); } if (op === 2) s.write(frame(2, data)); } });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); return { port: srv.address().port, seen, cut: () => { for (const s of socks) s.destroy(); }, stop: () => { for (const s of socks) s.destroy(); srv.closeAllConnections(); return new Promise((r) => srv.close(r)); } };
}
