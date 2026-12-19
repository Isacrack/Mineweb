import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig, getPublicConfig, isOriginAllowed, loadConfig, normalizePreferredMode } from '../src/config.js';

function baseConfig() {
  return {
    site: { name: 'Test' },
    setupMode: true,
    servers: [
      { id: 'lobby', name: 'Lobby', capacity: 10, publicPath: '/ws/lobby', upstream: 'ws://127.0.0.1:8081/' },
    ],
  };
}

test('loadConfig carga config/servers.json y conserva setupMode', () => {
  const config = loadConfig();
  assert.equal(config.setupMode, true);
  assert.equal(config.servers.length, 3);
  assert.equal(config.servers[0].id, 'lobby');
});

test('autoAcceptEula: true por defecto; false solo si la config lo dice expresamente', () => {
  assert.equal(validateConfig(baseConfig()).autoAcceptEula, true);
  const manual = baseConfig();
  manual.autoAcceptEula = false;
  assert.equal(validateConfig(manual).autoAcceptEula, false);
  assert.equal(loadConfig().autoAcceptEula, true);
});

test('validateConfig rechaza ids duplicados y upstreams no válidos', () => {
  const dup = baseConfig();
  dup.servers.push({ ...dup.servers[0] });
  assert.throws(() => validateConfig(dup), /duplicado/);

  const badUpstream = baseConfig();
  badUpstream.servers[0].upstream = 'http://127.0.0.1:8081/';
  assert.throws(() => validateConfig(badUpstream), /ws:\/\//);

  const badId = baseConfig();
  badId.servers[0].id = 'Mi Servidor!';
  assert.throws(() => validateConfig(badId), /id de servidor no válido/);
});

test('getPublicConfig no filtra upstream internos', () => {
  const config = validateConfig(baseConfig());
  const pub = getPublicConfig(config, { clientInstalled: true });
  const serialized = JSON.stringify(pub);
  assert.ok(!serialized.includes('upstream'));
  assert.ok(!serialized.includes('127.0.0.1'));
  assert.ok(!serialized.includes('8081'));
  assert.equal(pub.servers[0].publicPath, '/ws/lobby');
  assert.equal(pub.clientInstalled, true);
});

test('preferredMode: normaliza wasm/js/v262 y lee QUENQ_DEFAULT_MODE (menú del .bat)', () => {
  assert.equal(normalizePreferredMode('wasm'), 'wasm');
  assert.equal(normalizePreferredMode(' V262 '), 'v262');
  assert.equal(normalizePreferredMode('1.8.8'), null);
  assert.equal(normalizePreferredMode(undefined), null);
  const config = validateConfig(baseConfig());
  const prev = process.env.QUENQ_DEFAULT_MODE;
  try {
    delete process.env.QUENQ_DEFAULT_MODE;
    assert.equal(getPublicConfig(config).preferredMode, null);
    process.env.QUENQ_DEFAULT_MODE = 'v262';
    assert.equal(getPublicConfig(config).preferredMode, 'v262');
    assert.equal(getPublicConfig(config, { preferredMode: 'js' }).preferredMode, 'js', 'el parámetro explícito manda');
    process.env.QUENQ_DEFAULT_MODE = 'basura';
    assert.equal(getPublicConfig(config).preferredMode, null);
  } finally {
    if (prev === undefined) delete process.env.QUENQ_DEFAULT_MODE;
    else process.env.QUENQ_DEFAULT_MODE = prev;
  }
});

test('isOriginAllowed: mismo host sí, otro origen no, patrón *.dominio sí', () => {
  assert.equal(isOriginAllowed(undefined, 'example.com', []), true);
  assert.equal(isOriginAllowed('https://example.com', 'example.com', []), true);
  assert.equal(isOriginAllowed('https://evil.example', 'example.com', []), false);
  assert.equal(isOriginAllowed('https://a.e2b.app', '3000-x.e2b.app', ['*.e2b.app']), true);
  assert.equal(isOriginAllowed('https://minecraft.centro.example', 'portal.local', ['https://minecraft.centro.example']), true);
  assert.equal(isOriginAllowed('no-es-url', 'example.com', []), false);
});
