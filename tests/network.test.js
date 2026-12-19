import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNetworkInfo,
  detectPublicIp,
  formatAccessLines,
  getLanIps,
  isPublicIp
} from '../src/network.js';

const fakeInterfaces = {
  Virtual: [
    { address: '26.230.81.168', family: 'IPv4', internal: false }
  ],
  Ethernet: [
    { address: '192.168.1.20', family: 'IPv4', internal: false },
    { address: '2001:db8::1', family: 'IPv6', internal: false }
  ],
  WiFi: [
    { address: '192.168.1.20', family: 'IPv4', internal: false },
    { address: '10.0.0.5', family: 'IPv4', internal: false }
  ],
  Loopback: [
    { address: '127.0.0.1', family: 'IPv4', internal: true }
  ],
  SinRed: [
    { address: '169.254.5.5', family: 'IPv4', internal: false }
  ]
};

test('getLanIps recoge IPv4 reales sin duplicados ni loopback, LAN doméstica primero', () => {
  assert.deepEqual(getLanIps(fakeInterfaces), ['192.168.1.20', '10.0.0.5', '26.230.81.168']);
});

test('buildNetworkInfo compone URL LAN y pública (solo si es pública de verdad)', () => {
  const info = buildNetworkInfo(3000, { publicIp: '85.51.22.9', interfaces: fakeInterfaces });
  assert.deepEqual(info.lanUrls, ['http://192.168.1.20:3000', 'http://10.0.0.5:3000', 'http://26.230.81.168:3000']);
  assert.equal(info.publicIp, '85.51.22.9');
  assert.equal(info.publicUrl, 'http://85.51.22.9:3000');

  const sinPublica = buildNetworkInfo(3000, { publicIp: '192.168.1.20', interfaces: fakeInterfaces });
  assert.equal(sinPublica.publicIp, null);
  assert.equal(sinPublica.publicUrl, null);
});

test('isPublicIp rechaza privadas, CGNAT, loopback y texto que no es IP', () => {
  assert.equal(isPublicIp('85.51.22.9'), true);
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('10.0.0.1'), false);
  assert.equal(isPublicIp('172.16.0.1'), false);
  assert.equal(isPublicIp('172.31.255.255'), false);
  assert.equal(isPublicIp('192.168.1.1'), false);
  assert.equal(isPublicIp('100.64.0.1'), false);
  assert.equal(isPublicIp('127.0.0.1'), false);
  assert.equal(isPublicIp('169.254.1.1'), false);
  assert.equal(isPublicIp('no-soy-una-ip'), false);
  assert.equal(isPublicIp('::1'), false);
  assert.equal(isPublicIp(null), false);
});

test('formatAccessLines muestra localhost, LAN y pública con su condición de puerto', () => {
  const lines = formatAccessLines(3000, { publicIp: '85.51.22.9', interfaces: fakeInterfaces });
  assert.ok(lines[0].includes('http://localhost:3000'));
  assert.ok(lines.some((line) => line.includes('http://192.168.1.20:3000')));
  assert.ok(lines.some((line) => line.includes('IP pública: 85.51.22.9')));
});

test('detectPublicIp acepta JSON y texto plano, y salta respuestas no públicas', async () => {
  const jsonFetch = async () => ({
    ok: true,
    text: async () => JSON.stringify({ ip: '85.51.22.9' })
  });
  assert.equal(await detectPublicIp({ fetchImpl: jsonFetch, urls: ['https://x.test/ip'] }), '85.51.22.9');

  let calls = 0;
  const mixedFetch = async () => {
    calls += 1;
    return {
      ok: true,
      text: async () => (calls === 1 ? '192.168.0.9' : '203.0.113.7')
    };
  };
  assert.equal(
    await detectPublicIp({ fetchImpl: mixedFetch, urls: ['https://x.test/a', 'https://x.test/b'] }),
    '203.0.113.7'
  );
});

test('detectPublicIp devuelve null si todo falla (nunca lanza)', async () => {
  const failingFetch = async () => { throw new Error('sin red'); };
  assert.equal(await detectPublicIp({ fetchImpl: failingFetch, urls: ['https://x.test/ip'] }), null);
  assert.equal(await detectPublicIp({ fetchImpl: null, urls: ['https://x.test/ip'] }), null);
});
