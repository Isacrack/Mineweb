import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getExternalIpv4s, isWildcardHost, isLoopbackHost, formatAccessLines } from '../src/network.js';

const SERVERS = [
  { id: 'lobby', name: 'Lobby', publicPath: '/ws/lobby' },
  { id: 'supervivencia', name: 'Supervivencia', publicPath: '/ws/supervivencia' },
];

test('getExternalIpv4s filtra loopback e IPv6, sin duplicados, family string o número', () => {
  const interfaces = {
    lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    eth0: [
      { address: '192.168.1.42', family: 'IPv4', internal: false },
      { address: 'fe80::1ff', family: 'IPv6', internal: false },
      { address: '192.168.1.42', family: 4, internal: false },
    ],
    wlan0: [{ address: '10.0.0.8', family: 4, internal: false }],
  };
  assert.deepEqual(getExternalIpv4s(interfaces), ['192.168.1.42', '10.0.0.8']);
  assert.deepEqual(getExternalIpv4s({}), []);
});

test('formatAccessLines en modo red (0.0.0.0) imprime página, /play y cada servidor por IP', () => {
  const lines = formatAccessLines({ host: '0.0.0.0', port: 3000, servers: SERVERS, ips: ['192.168.1.42'] });
  const text = lines.join('\n');
  assert.match(text, /otros PC/);
  assert.match(text, /Página:\s+http:\/\/192\.168\.1\.42:3000\//);
  assert.match(text, /Jugar:\s+http:\/\/192\.168\.1\.42:3000\/play/);
  assert.match(text, /Servidor Lobby: ws:\/\/192\.168\.1\.42:3000\/ws\/lobby/);
  assert.match(text, /Servidor Supervivencia: ws:\/\/192\.168\.1\.42:3000\/ws\/supervivencia/);
});

test('formatAccessLines en loopback avisa de que otros PC no pueden entrar', () => {
  const lines = formatAccessLines({ host: '127.0.0.1', port: 3000, servers: SERVERS, ips: ['192.168.1.42'] });
  const text = lines.join('\n');
  assert.match(text, /http:\/\/127\.0\.0\.1:3000\/play/);
  assert.match(text, /Solo este PC/);
  assert.match(text, /HOST=0\.0\.0\.0/);
  assert.ok(!text.includes('192.168.1.42'), 'en loopback no debe anunciar la IP de red como si sirviera');
});

test('formatAccessLines sin IP de red detectada no inventa direcciones', () => {
  const lines = formatAccessLines({ host: '0.0.0.0', port: 3000, servers: SERVERS, ips: [] });
  assert.match(lines.join('\n'), /Sin IP de red local detectada/);
});

test('isWildcardHost / isLoopbackHost', () => {
  assert.equal(isWildcardHost('0.0.0.0'), true);
  assert.equal(isWildcardHost('::'), true);
  assert.equal(isWildcardHost('192.168.1.42'), false);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('0.0.0.0'), false);
});
