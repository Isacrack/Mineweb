import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadClient, parseArgs } from '../scripts/download-client.js';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { extractZipHtml, CLIENT_PRESETS } from '../scripts/download-client.js';

const silent = { warn() {}, log() {} };

test('downloadClient descarga por HTTP local y verifica SHA-256', async () => {
  const payload = Buffer.from('<html>cliente fixture</html>');
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(payload);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-'));
  const dest = join(dir, 'index.html');
  const sha = createHash('sha256').update(payload).digest('hex');
  try {
    const result = await downloadClient({ url: `http://127.0.0.1:${port}/cliente.html`, sha256: sha, dest, logger: silent });
    assert.equal(result.verified, true);
    assert.equal(result.size, payload.length);
    assert.equal(readFileSync(dest, 'utf8'), payload.toString('utf8'));
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('downloadClient rechaza hash incorrecto y no deja archivo', async () => {
  const payload = Buffer.from('x');
  const server = http.createServer((req, res) => res.end(payload));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-'));
  const dest = join(dir, 'index.html');
  try {
    await assert.rejects(
      downloadClient({ url: `http://127.0.0.1:${port}/c.html`, sha256: '0'.repeat(64), dest, logger: silent }),
      /SHA-256 no coincide/,
    );
    assert.equal(existsSync(dest), false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('downloadClient acepta una RUTA LOCAL (zip en disco, p. ej. el subido a la raíz del repo)', async () => {
  const { writeFileSync } = await import('node:fs');
  const zip = buildZip([{ name: 'eaglercraft1-8.html', data: Buffer.from('<html>local</html>') }]);
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-local-'));
  const zipPath = join(dir, '1.8.8-b22437bf.zip');
  writeFileSync(zipPath, zip);
  const outDir = join(dir, 'out');
  // Sin esquema: ruta absoluta tal cual (equivalente a --url ./1.8.8-b22437bf.zip tras resolve()).
  const result = await downloadClient({ url: zipPath, outDir, variant: 'js', logger: silent });
  assert.equal(result.variant, 'js');
  assert.equal(result.entry, 'eaglercraft1-8.html');
  assert.equal(readFileSync(join(outDir, 'js', 'index.html'), 'utf8'), '<html>local</html>');
});

test('downloadClient instala también la variante v262 en <outDir>/v262/index.html', async () => {
  const { writeFileSync } = await import('node:fs');
  const zip = buildZip([{ name: 'ies-craft.html', data: Buffer.from('<html>IES Craft</html>') }]);
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-v262-'));
  const zipPath = join(dir, 'eaglercraft-26.2-fc4acefb.zip');
  writeFileSync(zipPath, zip);
  const result = await downloadClient({ url: zipPath, outDir: dir, logger: silent });
  assert.equal(result.variant, 'v262'); // adivinada por la ruta (26.2) sin flag --variant
  assert.equal(readFileSync(join(dir, 'v262', 'index.html'), 'utf8'), '<html>IES Craft</html>');
});

test('extractZipHtml con entryName elige una entrada entre varios HTML (ZIP de proyecto ies-craft.zip)', () => {
  const zip = buildZip([
    { name: 'ies-craft/public/index.html', data: Buffer.from('<html>portal</html>') },
    { name: 'ies-craft/public/client/index.html', data: Buffer.from('<html>IES Craft</html>') },
    { name: 'ies-craft/public/play.html', data: Buffer.from('<html>play</html>') },
    { name: 'ies-craft/LEEME.txt', data: Buffer.from('hola') },
  ]);
  const out = extractZipHtml(zip, { entryName: 'ies-craft/public/client/index.html' });
  assert.equal(out.data.toString('utf8'), '<html>IES Craft</html>');
  assert.throws(
    () => extractZipHtml(zip, { entryName: 'ies-craft/no-existe.html' }),
    /No se encuentra la entrada/,
  );
  // Sin entryName sigue exigiendo exactamente 1 HTML.
  assert.throws(() => extractZipHtml(zip), /exactamente 1 archivo HTML/);
});

test('downloadClient rechaza http público', async () => {
  await assert.rejects(
    downloadClient({ url: 'http://example.com/cliente.html', dest: join(tmpdir(), 'nope.html'), logger: silent }),
    /https/,
  );
});

test('parseArgs lee --url y --sha256', () => {
  const opts = parseArgs(['--url', 'https://ejemplo/cliente.html', '--sha256', 'abc123']);
  assert.equal(opts.url, 'https://ejemplo/cliente.html');
  assert.equal(opts.sha256, 'abc123');
});

// ---- ZIP del cliente oficial (EaglercraftX 1.8.8 en cdn.eaglercraft.net) ----

function buildZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data, method = 0 } of entries) {
    const comp = method === 8 ? deflateRawSync(data) : data; // ZIP: deflate crudo, sin cabecera zlib
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versión
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, eocd]);
}

test('extractZipHtml extrae el único HTML (stored y deflate) y devuelve {name, data}', () => {
  const html = Buffer.from('<html>eagler</html>');
  const zip = buildZip([
    { name: 'EaglercraftX.html', data: html },
    { name: 'LEEME.txt', data: Buffer.from('hola') },
  ]);
  const out = extractZipHtml(zip);
  assert.equal(out.name, 'EaglercraftX.html');
  assert.equal(out.data.toString('utf8'), html.toString('utf8'));
  const zip2 = buildZip([{ name: 'carpeta/cliente.htm', data: html, method: 8 }]);
  assert.equal(extractZipHtml(zip2).data.toString('utf8'), html.toString('utf8'));
});

test('extractZipHtml exige exactamente 1 HTML; el nombre con traversal nunca se usa como ruta', () => {
  assert.throws(() => extractZipHtml(buildZip([{ name: 'a.txt', data: Buffer.from('x') }])), /exactamente 1 archivo HTML/);
  assert.throws(() => extractZipHtml(buildZip([
    { name: 'a.html', data: Buffer.from('a') },
    { name: 'b.html', data: Buffer.from('b') },
  ])), /exactamente 1 archivo HTML/);
  // Seguro por diseño: el nombre de la entrada jamás toca el disco; solo se escribe su contenido.
  const evil = extractZipHtml(buildZip([{ name: '../../evil.html', data: Buffer.from('contenido') }]));
  assert.equal(evil.data.toString('utf8'), 'contenido');
});

test('downloadClient instala el ZIP oficial en <dest>/index.html y respeta --preset wasm/js', async () => {
  const zip = buildZip([{ name: 'EaglercraftX.html', data: Buffer.from('<html>wasm</html>') }]);
  const server = http.createServer((req, res) => res.end(zip));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-zip-'));
  try {
    const result = await downloadClient({ url: `http://127.0.0.1:${port}/1.8.8-wasm.zip`, outDir: dir, logger: silent });
    assert.equal(result.variant, 'wasm');
    assert.equal(result.entry, 'EaglercraftX.html');
    assert.equal(result.dest, join(dir, 'wasm', 'index.html'));
    assert.equal(readFileSync(join(dir, 'wasm', 'index.html'), 'utf8'), '<html>wasm</html>');
    // Presets oficiales: URLs de eaglercraft.com/downloads, sin hash fijado (el CDN rota nombres).
    assert.match(CLIENT_PRESETS.wasm.url, /^https:\/\/cdn\.eaglercraft\.net\//);
    assert.match(CLIENT_PRESETS.js.url, /^https:\/\/cdn\.eaglercraft\.net\//);
    assert.equal(CLIENT_PRESETS.wasm.sha256, null); // sin hash fijado: el CDN rota los nombres de objeto
    assert.equal(CLIENT_PRESETS.js.sha256, null);
    assert.equal(CLIENT_PRESETS.v262.url, './ies-craft.zip');
    assert.equal(CLIENT_PRESETS.v262.entry, 'ies-craft/public/client/index.html');
    assert.equal(CLIENT_PRESETS.v262.sha256, '08753e9aa94cdfbd369b72a5c28013b717023dd2ce7c3981f056a6ddbb55a344');
    assert.equal(parseArgs(['--preset', 'js']).preset, 'js');
    assert.equal(parseArgs(['--preset', 'v262']).preset, 'v262');
    assert.equal(parseArgs(['--wasm']).preset, 'wasm');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
