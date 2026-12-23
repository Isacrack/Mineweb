import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIANTS, expectedSha256 } from '../scripts/download-client.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('VBV: el instalador baja el HTML único v3.1.0 fijado por SHA-256', () => {
  assert.equal(VARIANTS.vbv.directHtml, true);
  assert.equal(VARIANTS.vbv.pinnedSha256, 'bac4eed7cd90b362e538e47a8062326fef6972d5c8a402cd980149d6b3b957a5');
  assert.equal(expectedSha256(VARIANTS.vbv), VARIANTS.vbv.pinnedSha256);
  assert.ok(VARIANTS.vbv.url.includes('/releases/download/v3.1.0/vbv-client-v-3-1-0.html'), VARIANTS.vbv.url);
  assert.ok(VARIANTS.vbv.output.replaceAll('\\', '/').endsWith('client/vbv/index.html'));
  const paquete = JSON.parse(leer('package.json'));
  assert.equal(paquete.scripts['client:update:vbv'], 'node scripts/download-client.js --variant vbv');
});

test('VBV: el portal lo lista tras la 26.2 y lo sirve con aviso si no está instalado', () => {
  const servidor = leer('server.js');
  assert.ok(servidor.includes('CLIENT_VBV_PATH'), 'ruta configurable por entorno, como las demás');
  assert.ok(servidor.includes("id: 'vbv'"), 'entrada en el menú de versiones');
  assert.ok(servidor.includes("'/client/vbv/'"), 'ruta /client/vbv/');
  assert.ok(servidor.includes('client:update:vbv'), 'el aviso de no instalado da el comando');
  assert.ok(servidor.includes('Cliente VBV (26.4 con shaders) no instalado'), 'aviso claro sin el archivo');
  // Todavía no versionado en git (175 MB que este sandbox no puede
  // descargar): en GitHub Pages no se enlaza hasta que el archivo este.
  assert.ok(servidor.includes("'public', 'client', 'vbv', 'index.html'"), 'ruta por defecto public/client/vbv/index.html');
  assert.equal(fs.existsSync(path.join(ROOT, 'public', 'client', 'vbv', 'index.html')), false,
    'el HTML de VBV aún no está en el repo: se instala en el PC del servidor');
});
