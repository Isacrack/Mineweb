import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import {
  VARIANTS,
  expectedSha256,
  extractClientHtml,
  extractSingleHtml,
  selectClientHtml,
  sha256Hex
} from '../scripts/download-client.js';

function zipWith(files) {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer();
}

test('sha256Hex coincide con el hash conocido de "abc"', () => {
  assert.equal(
    sha256Hex(Buffer.from('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('extractSingleHtml devuelve el único HTML del ZIP (con subcarpetas)', () => {
  const payload = zipWith({ 'carpeta/cliente.html': '<html>zeus</html>', 'leo.txt': 'hola' });
  assert.equal(extractSingleHtml(payload).toString('utf8'), '<html>zeus</html>');
});

test('sin HTML se rechaza; con varios se elige el cliente, no el auxiliar', () => {
  assert.throws(() => extractClientHtml(zipWith({ 'a.txt': 'x' })), /no contiene ningún HTML/);

  // El ZIP real de la 26.2 trae 2 HTML: cliente + auxiliar (readme/servidor).
  const payload = zipWith({
    'README.html': '<title>Cómo montar el servidor</title><p>Descarga el instalador del servidor…</p>',
    'eaglercraft-26.2.html': '<script>// launch options\nwindow.eaglercraftXOpts = {};</script>'
  });
  const selected = selectClientHtml(payload);
  assert.equal(selected.name, 'eaglercraft-26.2.html');
  assert.equal(selected.count, 2);
  assert.ok(extractSingleHtml(payload).toString('utf8').includes('eaglercraftXOpts'));
});

test('ambas variantes tienen hash fijado; --sha256 explícito manda', () => {
  assert.equal(expectedSha256(VARIANTS.v188), VARIANTS.v188.pinnedSha256);
  assert.equal(VARIANTS.v262.pinnedSha256.length, 64);
  assert.ok(VARIANTS.v262.pinnedSha256.startsWith('fc4acefb'));
  assert.equal(expectedSha256(VARIANTS.v262), VARIANTS.v262.pinnedSha256);
  assert.equal(expectedSha256(VARIANTS.v262, { cliSha256: 'DEF456' }), 'def456');
  assert.equal(expectedSha256(VARIANTS.v188, { cliSha256: 'DEF456' }), 'def456');
});

test('las versiones extra oficiales tienen hash fijado; Gaius va directo sin fijar', () => {
  for (const id of ['v152', 'v188w', 'v1122', 'v1122w']) {
    assert.equal(VARIANTS[id].pinnedSha256.length, 64, id);
    assert.equal(expectedSha256(VARIANTS[id]), VARIANTS[id].pinnedSha256, id);
  }
  for (const id of ['g12111', 'g262', 'g263']) {
    assert.equal(VARIANTS[id].directHtml, true, id);
    assert.equal(VARIANTS[id].pinnedSha256, null, id);
    assert.ok(VARIANTS[id].envSha256, id);
  }
  assert.equal(expectedSha256(VARIANTS.g263), null);
  assert.equal(expectedSha256(VARIANTS.g263, { env: { GAIUS_263_SHA256: 'ABC123' } }), 'abc123');
});
