import test from 'node:test';
import assert from 'node:assert/strict';
import { normIp, isLoopback, isPrivateIp, isLocalOrPrivate, parseNets, inNets, clientIp, cleanPublicPath, cleanSystem, cleanCaller, cleanLabel } from '../server/netutil.js';

test('normIp unwraps IPv4-mapped IPv6 (dotted and hex), brackets and zone ids', () => {
  assert.equal(normIp('::ffff:192.168.1.5'), '192.168.1.5');
  assert.equal(normIp('::ffff:c0a8:0105'), '192.168.1.5');
  assert.equal(normIp('[::1]'), '::1');
  assert.equal(normIp('fe80::1%eth0'), 'fe80::1');
  assert.equal(normIp(undefined), '');
});
test('loopback and private classification', () => {
  for (const ip of ['127.0.0.1', '127.9.9.9', '::1', '::ffff:127.0.0.1']) assert.ok(isLoopback(ip), ip);
  for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.9', '169.254.1.1', '100.64.0.1', 'fd00::1', 'fe80::2', '::ffff:10.0.0.1']) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '172.15.255.255', '192.169.0.1', '100.128.0.1', '2001:4860:4860::8888', '192.0.2.2', 'not-an-ip', '']) { assert.ok(!isPrivateIp(ip), ip); }
  assert.ok(!isLoopback('10.0.0.1')); assert.ok(isLocalOrPrivate('127.0.0.1') && isLocalOrPrivate('192.168.1.1') && !isLocalOrPrivate('1.1.1.1'));
});
test('parseNets accepts addresses and CIDRs, refuses anything that opens the door to everyone', () => {
  const ok = parseNets(['192.168.1.0/24', '10.0.0.5', 'fd00::/16', ' ', '']);
  assert.deepEqual(ok.list, ['192.168.1.0/24', '10.0.0.5', 'fd00::/16']);
  assert.ok(inNets(ok.bl, '192.168.1.77') && inNets(ok.bl, '10.0.0.5') && inNets(ok.bl, '::ffff:192.168.1.9') && inNets(ok.bl, 'fd00:1::1'));
  assert.ok(!inNets(ok.bl, '192.168.2.1') && !inNets(ok.bl, '10.0.0.6') && !inNets(ok.bl, '8.8.8.8') && !inNets(ok.bl, 'garbage'));
  for (const bad of ['0.0.0.0/0', '::/0', '10.0.0.0/7', '1.2.3.4/33', '1.2.3.4/-1', '1.2.3/24', 'abc', '1.2.3.4/24/1', '1.2.3.4/x', 'fd00::/15', '999.1.1.1']) assert.ok(parseNets([bad]).error, bad);
  assert.ok(parseNets('x').error); assert.ok(parseNets(new Array(51).fill('10.0.0.1')).error); assert.deepEqual(parseNets(null).list, []);
});
test('clientIp only trusts X-Forwarded-For from a trusted proxy and takes the right-most untrusted hop', () => {
  const req = (peer, xff) => ({ socket: { remoteAddress: peer }, headers: xff === undefined ? {} : { 'x-forwarded-for': xff } });
  const trusted = parseNets(['127.0.0.1', '10.0.0.0/8']).bl;
  assert.equal(clientIp(req('192.168.1.9', '8.8.8.8'), trusted), '192.168.1.9');          // not a proxy: header ignored
  assert.equal(clientIp(req('::ffff:192.168.1.9', '8.8.8.8'), null), '192.168.1.9');
  assert.equal(clientIp(req('127.0.0.1', '192.168.1.50'), trusted), '192.168.1.50');
  assert.equal(clientIp(req('127.0.0.1', '6.6.6.6, 192.168.1.50'), trusted), '192.168.1.50'); // forged left part is ignored
  assert.equal(clientIp(req('127.0.0.1', '192.168.1.50, 10.0.0.2'), trusted), '192.168.1.50'); // trailing trusted hop skipped
  assert.equal(clientIp(req('127.0.0.1', 'evil, 192.168.1.50'), trusted), '192.168.1.50');     // whatever is left of the right-most hop is irrelevant
  assert.equal(clientIp(req('127.0.0.1', '192.168.1.50, evil'), trusted), '127.0.0.1');        // garbage where the proxy should have written: fall back to the peer
  assert.equal(clientIp(req('127.0.0.1', undefined), trusted), '127.0.0.1');
  assert.equal(clientIp(req('127.0.0.1', '10.0.0.3'), trusted), '127.0.0.1');                  // only trusted hops
});
test('public path validation', () => {
  assert.equal(cleanPublicPath(' /GlTran/Mock/Orders/ '), 'gltran/mock/orders');
  assert.equal(cleanPublicPath(''), ''); assert.equal(cleanPublicPath(null), ''); assert.equal(cleanPublicPath('///'), '');
  assert.equal(cleanPublicPath('a/b_c/d.e-f'), 'a/b_c/d.e-f');
  for (const bad of ['mock/x', 'api/x', 'assets', '.well-known/postern', 'a/../b', 'a//..', '../x', 'a b', 'a/b?c', 'a/b#c', 'a\\b', 'a/%2e%2e/b', 'a/<b>', 'a/b\u0000', '/a/b/c/d/e/f/g', 'x'.repeat(130), '-a', '.a', 'a/' + 'x'.repeat(41), 'ünï', 'a;b'])
    assert.throws(() => cleanPublicPath(bad), undefined, JSON.stringify(bad));
  assert.throws(() => cleanPublicPath(5)); assert.throws(() => cleanPublicPath({}));
});
test('caller names and key labels are strictly limited', () => {
  assert.equal(cleanCaller('  carol  '), 'carol'); assert.equal(cleanCaller('qa team  2'), 'qa team 2'); assert.equal(cleanCaller('a.b@c-d:1+2'), 'a.b@c-d:1+2');
  for (const bad of ['', ' ', 'x'.repeat(41), '<script>', 'a\r\nb', 'a"b', "a'b", 'a/b', 'ü', 'a\u0000', undefined, null, 5]) assert.equal(cleanCaller(bad), null, JSON.stringify(bad));
  assert.equal(cleanLabel('qa-team'), 'qa-team'); assert.throws(() => cleanLabel('<b>')); assert.throws(() => cleanLabel(''));
  assert.equal(cleanSystem('  Work<day>\n'), 'Workday'); assert.equal(cleanSystem('x'.repeat(100)).length, 40); assert.equal(cleanSystem(null), '');
});

import { normMac, parseProcArp, parseArpOutput, macFor } from '../server/netutil.js';
test('normMac: accepts real device addresses only', () => {
  assert.equal(normMac('AA:BB:CC:DD:EE:FF'), 'aa:bb:cc:dd:ee:ff'); assert.equal(normMac('aa-bb-cc-dd-ee-ff'), 'aa:bb:cc:dd:ee:ff'); assert.equal(normMac('a:b:c:d:e:f'), '0a:0b:0c:0d:0e:0f');
  for (const bad of ['', null, undefined, 5, '00:00:00:00:00:00', 'ff:ff:ff:ff:ff:ff', 'aa:bb:cc:dd:ee', 'aa:bb:cc:dd:ee:ff:00', 'gg:bb:cc:dd:ee:ff', '<script>', 'aa:bb:cc:dd:ee:fff']) assert.equal(normMac(bad), null, String(bad));
});
test('parseProcArp (Linux): finds the complete entry for the exact address', () => {
  const t = 'IP address       HW type     Flags       HW address            Mask     Device\n192.168.4.246    0x1         0x2         3c:22:fb:11:22:33     *        wlo1\n192.168.4.24     0x1         0x2         aa:aa:aa:aa:aa:aa     *        wlo1\n192.168.4.77     0x1         0x0         00:00:00:00:00:00     *        wlo1\n192.168.4.88     0x1         0x0         de:ad:be:ef:00:01     *        wlo1\n';
  assert.equal(parseProcArp(t, '192.168.4.246'), '3c:22:fb:11:22:33'); assert.equal(parseProcArp(t, '192.168.4.24'), 'aa:aa:aa:aa:aa:aa', 'no prefix confusion');
  assert.equal(parseProcArp(t, '192.168.4.77'), null, 'incomplete'); assert.equal(parseProcArp(t, '192.168.4.88'), null, 'flag not complete'); assert.equal(parseProcArp(t, '192.168.4.9'), null); assert.equal(parseProcArp('', '1.2.3.4'), null); assert.equal(parseProcArp(null, '1.2.3.4'), null);
});
test('parseArpOutput (macOS and Windows formats)', () => {
  assert.equal(parseArpOutput('? (192.168.4.5) at a:b:c:d:e:f on en0 ifscope [ethernet]', '192.168.4.5'), '0a:0b:0c:0d:0e:0f');
  assert.equal(parseArpOutput('? (192.168.4.5) at 3c:22:fb:11:22:33 on en0 ifscope [ethernet]\n', '192.168.4.5'), '3c:22:fb:11:22:33');
  assert.equal(parseArpOutput('\nInterface: 192.168.4.2 --- 0x7\n  Internet Address      Physical Address      Type\n  192.168.4.5           3c-22-fb-11-22-33     dynamic\n', '192.168.4.5'), '3c:22:fb:11:22:33');
  assert.equal(parseArpOutput('? (192.168.4.5) at (incomplete) on en0 ifscope [ethernet]', '192.168.4.5'), null); assert.equal(parseArpOutput('192.168.4.5 (192.168.4.5) -- no entry', '192.168.4.5'), null);
  assert.equal(parseArpOutput('? (192.168.4.50) at 3c:22:fb:11:22:33 on en0', '192.168.4.5'), null, 'a longer address is not a match');
  assert.equal(parseArpOutput('? (192.168.4.5) at 11:22:33:44:55:66 on en0\n? (192.168.4.50) at aa:bb:cc:dd:ee:ff on en0', '192.168.4.50'), 'aa:bb:cc:dd:ee:ff'); assert.equal(parseArpOutput('? (10.192.168.4.5) at 11:22:33:44:55:66 on en0', '192.168.4.5'), null);
});
test('macFor refuses anything that is not a private IPv4 address, and never runs a command for them', async () => {
  for (const bad of ['8.8.8.8', '127.0.0.1', '::1', 'fe80::1', '192.168.1.1; rm -rf /', '$(id)', '192.168.1', '192.168.1.256', '', null, undefined, '10.0.0.1 -x']) assert.equal(await macFor(bad), null, String(bad));
  assert.equal(await macFor('10.255.255.254'), null, 'unknown neighbour gives null, not an error');
});
