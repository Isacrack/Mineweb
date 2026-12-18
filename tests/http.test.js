import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, isClientInstalled } from '../server.js';
import { loadConfig } from '../src/config.js';

let app;
let base;
let port;

before(async () => {
  app = createApp({ config: loadConfig(), logger: { warn() {}, error() {}, log() {} } });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  port = app.server.address().port;
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await app.close();
});

test('GET / sirve el portal con cabeceras de seguridad', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  const body = await res.text();
  assert.match(body, /Quenq Server/);
  assert.match(body, /Minecraft en el navegador/);
});

test('GET /healthz responde ok y setupMode', async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.setupMode, true);
  assert.equal(typeof body.clientInstalled, 'boolean');
});

test('GET /api/config no filtra upstreams ni puertos internos', async () => {
  const res = await fetch(`${base}/api/config`);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(!text.includes('127.0.0.1'));
  assert.ok(!text.includes('8081'));
  assert.ok(!text.includes('upstream'));
  const body = JSON.parse(text);
  assert.equal(body.servers.length, 3);
  assert.equal(body.servers[0].publicPath, '/ws/lobby');
});

test('GET /api/status devuelve forma esperada con backends caídos', async () => {
  const res = await fetch(`${base}/api/status`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.setupMode, true);
  assert.equal(body.servers.length, 3);
  for (const server of body.servers) {
    assert.equal(typeof server.online, 'boolean');
    assert.equal(server.players, null);
    assert.ok(!('upstream' in server));
  }
});

test('GET /play sirve la página de juego', async () => {
  const res = await fetch(`${base}/play`);
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /demoCanvas/);
  assert.match(body, /countdownOverlay/);
});

test('GET /client/ sin cliente instalado devuelve 404 explicativo', async () => {
  const res = await fetch(`${base}/client/`);
  assert.equal(res.status, 404);
  const body = await res.text();
  assert.match(body, /README-CLIENT/);
});

test('traversal fuera de public/ se bloquea', async () => {
  const bodyText = await new Promise((resolvePromise, rejectPromise) => {
    http.get({ host: '127.0.0.1', port, path: '/%2e%2e/config/servers.json' }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolvePromise({ status: res.statusCode, data }));
    }).on('error', rejectPromise);
  });
  assert.equal(bodyText.status, 404);
  assert.ok(!bodyText.data.includes('upstream'));
});

test('métodos distintos de GET/HEAD devuelven 405', async () => {
  const res = await fetch(`${base}/`, { method: 'POST' });
  assert.equal(res.status, 405);
});

test('isClientInstalled es false sin index.html en public/client', () => {
  assert.equal(isClientInstalled(), false);
});
