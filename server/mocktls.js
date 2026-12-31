// The certificate for mocks over https. Postern makes its own (self-signed, only good for the names of this computer) or uses one you give it.
// The private key stays in the data folder, readable by its owner only, and is never sent to the browser.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { DATA_DIR } from './config.js';
import { httpError } from './auth.js';

const FILE = path.join(DATA_DIR, 'mock-tls.json');
const DAYS = 820, RENEW_DAYS = 20, DAY = 86_400_000;

/* ---- the few pieces of DER an X.509 certificate needs ---- */
const len = (n) => { if (n < 128) return Buffer.from([n]); const b = []; for (let x = n; x; x = Math.floor(x / 256)) b.unshift(x & 255); return Buffer.from([0x80 | b.length, ...b]); };
const tlv = (tag, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(b.length), b]); };
const seq = (...p) => tlv(0x30, ...p), set = (...p) => tlv(0x31, ...p), oct = (b) => tlv(0x04, b), bits = (b, unused = 0) => tlv(0x03, Buffer.from([unused]), b);
const int = (b) => { b = Buffer.from(b); while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1); return tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b); };
const oid = (s) => { const n = s.split('.').map(Number); const out = [n[0] * 40 + n[1]]; for (const x of n.slice(2)) { const l = [x & 127]; for (let y = x >>> 7; y; y >>>= 7) l.unshift((y & 127) | 128); out.push(...l); } return tlv(0x06, Buffer.from(out)); };
const time = (d) => { const t = d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'; return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(t.slice(2))) : tlv(0x18, Buffer.from(t)); };
const TRUE = Buffer.from([1, 1, 255]);
const ip = (a) => { if (net.isIPv4(a)) return Buffer.from(a.split('.').map(Number)); const [h, t = ''] = a.split('::'); const H = h ? h.split(':') : [], T = t ? t.split(':') : []; const all = a.includes('::') ? [...H, ...Array(8 - H.length - T.length).fill('0'), ...T] : H; return Buffer.from(all.flatMap((x) => { const n = parseInt(x, 16); return [n >> 8, n & 255]; })); };

/** A self-signed certificate for these names and addresses. It cannot sign other certificates, so trusting it covers this computer's mocks and nothing else. */
export function makeCert(names, { days = DAYS, now = Date.now() } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); const spki = publicKey.export({ type: 'spki', format: 'der' });
  const ecdsa = seq(oid('1.2.840.10045.4.3.2')); const cn = seq(set(seq(oid('2.5.4.10'), tlv(0x0c, Buffer.from('Postern mock server')))), set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(names[0].slice(0, 64))))));
  const ext = (id, value, critical) => seq(oid(id), ...(critical ? [TRUE] : []), oct(value)); const keyId = crypto.createHash('sha1').update(spki.subarray(-65)).digest();
  const san = seq(...names.map((n) => (net.isIP(n) ? tlv(0x87, ip(n)) : tlv(0x82, Buffer.from(n)))));
  const serial = crypto.randomBytes(16); serial[0] = (serial[0] & 0x7f) | 0x40;
  const tbs = seq(tlv(0xa0, int([2])), int(serial), ecdsa, cn, seq(time(new Date(now - 3_600_000)), time(new Date(now + days * DAY))), cn, spki,
    tlv(0xa3, seq(ext('2.5.29.19', seq(), true), ext('2.5.29.15', bits(Buffer.from([0x80]), 7), true), ext('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))), ext('2.5.29.17', san), ext('2.5.29.14', oct(keyId)))));
  const der = seq(tbs, ecdsa, bits(crypto.sign('sha256', tbs, privateKey)));
  return { cert: `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

const read = () => { try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); tls.createSecureContext({ cert: d.cert, key: d.key }); return d; } catch { return null; } };
const write = (d) => { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(tmp, FILE); return d; };
let cur = null;
/** The pair in use. Postern's own certificate is made when it is first needed and again shortly before it runs out. */
export function pair(names) {
  cur ??= read(); if (cur && (cur.own || new crypto.X509Certificate(cur.cert).validToDate.getTime() - Date.now() > RENEW_DAYS * DAY)) return cur;
  return (cur = write({ ...makeCert(names), own: false }));
}
export const renew = (names) => (cur = write({ ...makeCert(names), own: false }));
export function useOwn({ cert, key, passphrase }) {
  if (typeof cert !== 'string' || typeof key !== 'string' || cert.length > 200_000 || key.length > 50_000) throw httpError(400, 'Give the certificate and its private key as PEM text');
  let k, x; try { x = new crypto.X509Certificate(cert); } catch { throw httpError(400, 'That is not a certificate in PEM form (-----BEGIN CERTIFICATE-----)'); }
  try { k = crypto.createPrivateKey({ key, passphrase: typeof passphrase === 'string' && passphrase ? passphrase : undefined }); } catch (e) { throw httpError(400, /passphrase|decrypt/i.test(e.message) ? 'The private key has a password. Enter it too.' : 'That is not a private key in PEM form (-----BEGIN PRIVATE KEY-----)'); }
  if (!x.checkPrivateKey(k)) throw httpError(400, 'The private key does not belong to this certificate'); if (x.validToDate.getTime() < Date.now()) throw httpError(400, `This certificate ran out on ${x.validToDate.toISOString().slice(0, 10)}`);
  const pem = k.export({ type: 'pkcs8', format: 'pem' }); try { tls.createSecureContext({ cert, key: pem }); } catch (e) { throw httpError(400, 'This certificate cannot be used: ' + String(e.message).slice(0, 120)); }
  return (cur = write({ cert, key: pem, own: true }));
}
/** What may be shown: never the key. */
export function describe() {
  cur ??= read(); if (!cur) return null; const x = new crypto.X509Certificate(cur.cert);
  return { own: !!cur.own, names: (x.subjectAltName || '').split(', ').map((s) => s.replace(/^(DNS|IP Address):/, '')).filter(Boolean).slice(0, 40), validTo: x.validToDate.getTime(), fingerprint: x.fingerprint256, pem: cur.cert };
}
