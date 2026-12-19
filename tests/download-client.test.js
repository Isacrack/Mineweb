import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import {
  VARIANTS,
  expectedSha256,
  extractSingleHtml,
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

test('extractSingleHtml rechaza ZIP sin HTML o con varios HTML', () => {
  assert.throws(() => extractSingleHtml(zipWith({ 'a.txt': 'x' })), /Se esperaba un HTML/);
  assert.throws(
    () => extractSingleHtml(zipWith({ 'a.html': 'x', 'b.html': 'y' })),
    /Se esperaba un HTML/
  );
});

test('la 1.8.8 tiene hash fijado y la 26.2 acepta hash por CLI o entorno', () => {
  assert.equal(expectedSha256(VARIANTS.v188), VARIANTS.v188.pinnedSha256);
  assert.equal(expectedSha256(VARIANTS.v262), null);
  assert.equal(expectedSha256(VARIANTS.v262, { env: { EAGLER_262_SHA256: ' ABC123 ' } }), 'abc123');
  assert.equal(expectedSha256(VARIANTS.v262, { cliSha256: 'DEF456' }), 'def456');
  assert.equal(expectedSha256(VARIANTS.v188, { cliSha256: 'DEF456' }), 'def456');
});
