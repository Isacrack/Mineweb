import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, isClientInstalled, isMainModule } from '../server.js';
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
  // OJO: usa un clientDir vacío temporal. Si el test apuntara al public/client
  // real, fallaría en cuanto el operador instala el cliente (descarga local).
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createApp } = await import('../server.js');
  const dir = mkdtempSync(join(tmpdir(), 'quenq-noclient-http-'));
  const app2 = createApp({ clientDir: dir });
  await new Promise((r) => app2.server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${app2.server.address().port}/client/`);
    assert.equal(res.status, 404);
    const body = await res.text();
    assert.match(body, /README-CLIENT/);
  } finally {
    await app2.close();
    rmSync(dir, { recursive: true, force: true });
  }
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

test('PWA: manifest, service worker e iconos se sirven con su tipo correcto', async () => {
  const manifestRes = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  assert.match(manifestRes.headers.get('content-type'), /application\/manifest\+json/);
  const manifest = await manifestRes.json();
  assert.equal(manifest.start_url, '/play');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));

  const swRes = await fetch(`${base}/sw.js`);
  assert.equal(swRes.status, 200);
  assert.match(await swRes.text(), /quenq-shell/);

  for (const iconPath of ['/icons/icon-192.png', '/icons/icon-512.png']) {
    const iconRes = await fetch(`${base}${iconPath}`);
    assert.equal(iconRes.status, 200, iconPath);
    assert.match(iconRes.headers.get('content-type'), /image\/png/);
  }
});

test('GET /play/ (con barra final) también sirve la página de juego', async () => {
  const res = await fetch(`${base}/play/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /demoCanvas/);
});

test('isMainModule reconoce node server.js aunque la ruta llegue distinta (symlink, mayúsculas, 8.3)', async () => {
  const { mkdtempSync, writeFileSync, symlinkSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'quenq-main-'));
  try {
    const real = join(dir, 'server.js');
    writeFileSync(real, '// fixture\n');
    const meta = pathToFileURL(real).href;
    assert.equal(isMainModule(meta, real), true, 'misma ruta');
    assert.equal(isMainModule(meta, real.toUpperCase()), true, 'otro case (Windows)');
    assert.equal(isMainModule(meta, join(dir, 'otro.js')), false, 'otro archivo, misma carpeta');
    assert.equal(isMainModule(meta, join(dir, 'sub', 'server.js')), false, 'server.js en otra carpeta');
    assert.equal(isMainModule(meta, undefined), false, 'sin entry (import, no ejecución)');
    try {
      const link = join(dir, 'enlace-server.js');
      symlinkSync(real, link);
      assert.equal(isMainModule(meta, link), true, 'symlink al mismo archivo');
    } catch { /* en Windows sin permisos de symlink: los casos de arriba ya cubren case/8.3 */ }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isClientInstalled es false en un directorio sin cliente', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  assert.equal(isClientInstalled(mkdtempSync(join(tmpdir(), 'quenq-noclient-'))), false);
});

test('cliente original: variantes wasm/js/legacy se detectan y se sirven en /client/wasm/ y /client/js/', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createApp, getClientVariants, resolveClientFile } = await import('../server.js');
  const dir = mkdtempSync(join(tmpdir(), 'quenq-clientdirs-'));
  const clientDir = join(dir, 'client');
  mkdirSync(join(clientDir, 'wasm'), { recursive: true });
  mkdirSync(join(clientDir, 'js'), { recursive: true });
  writeFileSync(join(clientDir, 'wasm', 'index.html'), '<html>wasm-fixture</html>');
  writeFileSync(join(clientDir, 'js', 'index.html'), '<html>js-fixture</html>');
  const app = createApp({ clientDir });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const p = app.server.address().port;
  try {
    assert.deepEqual(getClientVariants(clientDir), { wasm: true, js: true, legacy: false });
    assert.equal(resolveClientFile(clientDir, '/client/').endsWith(join('wasm', 'index.html')), true);
    const wasmRes = await fetch(`http://127.0.0.1:${p}/client/wasm/`);
    assert.equal(wasmRes.status, 200);
    assert.match(await wasmRes.text(), /wasm-fixture/);
    const jsRes = await fetch(`http://127.0.0.1:${p}/client/js/`);
    assert.equal(jsRes.status, 200);
    assert.match(await jsRes.text(), /js-fixture/);
    const cfg = await (await fetch(`http://127.0.0.1:${p}/api/config`)).json();
    assert.equal(cfg.clientInstalled, true);
    assert.deepEqual(cfg.clientVariants, { wasm: true, js: true, legacy: false });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
