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
  // 26.4: HTML directo (sin ZIP oficial todavia), hash fijado del HTML tal cual.
  assert.equal(VARIANTS.v264.pinnedSha256.length, 64);
  assert.ok(VARIANTS.v264.pinnedSha256.startsWith('36d1b23d'));
  assert.equal(VARIANTS.v264.directHtml, true);
  assert.equal(expectedSha256(VARIANTS.v264), VARIANTS.v264.pinnedSha256);
  assert.ok(VARIANTS.v264.output.replaceAll('\\', '/').endsWith('client/v264/index.html'));
  assert.equal(VARIANTS.vbv.pinnedSha256.length, 64);
  assert.ok(VARIANTS.vbv.pinnedSha256.startsWith('bac4eed7'));
  assert.equal(VARIANTS.vbv.directHtml, true);
  assert.equal(expectedSha256(VARIANTS.vbv), VARIANTS.vbv.pinnedSha256);
  assert.ok(VARIANTS.vbv.output.replaceAll('\\', '/').endsWith('client/vbv/index.html'));
  assert.ok(VARIANTS.vbv.url.includes('/releases/download/v3.1.0/vbv-client-v-3-1-0.html'));
  // 26.3: HTML directo (empaquetado plano), hash fijado del HTML tal cual.
  assert.equal(VARIANTS.v263.pinnedSha256.length, 64);
  assert.ok(VARIANTS.v263.pinnedSha256.startsWith('6d3b6c34'));
  assert.equal(VARIANTS.v263.directHtml, true);
  assert.equal(expectedSha256(VARIANTS.v263), VARIANTS.v263.pinnedSha256);
  assert.ok(VARIANTS.v263.output.replaceAll('\\', '/').endsWith('client/v263/index.html'));
  // Bedrock (cronus): HTML directo fijado por hash + su service worker COI
  // como fichero extra, tambien fijado.
  assert.equal(VARIANTS.vbedrock.pinnedSha256.length, 64);
  assert.ok(VARIANTS.vbedrock.pinnedSha256.startsWith('477ef135'));
  assert.equal(VARIANTS.vbedrock.directHtml, true);
  assert.equal(expectedSha256(VARIANTS.vbedrock), VARIANTS.vbedrock.pinnedSha256);
  assert.ok(VARIANTS.vbedrock.output.replaceAll('\\', '/').endsWith('client/vbedrock/index.html'));
  assert.equal(VARIANTS.vbedrock.extraFiles.length, 1);
  assert.equal(VARIANTS.vbedrock.extraFiles[0].name, 'coi-serviceworker.js');
  assert.equal(VARIANTS.vbedrock.extraFiles[0].pinnedSha256.length, 64);
  assert.ok(VARIANTS.vbedrock.extraFiles[0].pinnedSha256.startsWith('d12bd536'));
  assert.equal(expectedSha256(VARIANTS.v262, { cliSha256: 'DEF456' }), 'def456');
  assert.equal(expectedSha256(VARIANTS.v188, { cliSha256: 'DEF456' }), 'def456');
});

test('las versiones extra oficiales tienen hash fijado y no hay variantes Gaius (DMCA)', () => {
  for (const id of ['v152', 'v188w', 'v1122', 'v1122w']) {
    assert.equal(VARIANTS[id].pinnedSha256.length, 64, id);
    assert.equal(expectedSha256(VARIANTS[id]), VARIANTS[id].pinnedSha256, id);
  }
  // El repo de Gaius fue deshabilitado por DMCA: sin entradas de descarga.
  for (const id of ['g12111', 'g262', 'g263']) {
    assert.equal(VARIANTS[id], undefined, id);
  }
});
