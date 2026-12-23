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
  // No versionado en git: pesa 184 MB y GitHub no deja pushear archivos
  // de mas de 100 MB. En GitHub Pages lo baja el propio workflow de
  // despliegue (release oficial + SHA-256 fijado) y lo sirve en /vbv/;
  // en el PC del servidor lo instala client:update:vbv.
  assert.ok(servidor.includes("'public', 'client', 'vbv', 'index.html'"), 'ruta por defecto public/client/vbv/index.html');
  assert.equal(fs.existsSync(path.join(ROOT, 'public', 'client', 'vbv', 'index.html')), false,
    'el HTML de VBV no va en el repo: se baja al desplegar Pages o en el PC del servidor');
  const workflow = leer('.github/workflows/github-pages.yml');
  assert.ok(workflow.includes('/releases/download/v3.1.0/vbv-client-v-3-1-0.html'), 'Pages baja VBV de su release oficial');
  assert.ok(workflow.includes('bac4eed7cd90b362e538e47a8062326fef6972d5c8a402cd980149d6b3b957a5'), 'Pages verifica el SHA-256 fijado de VBV');
  assert.ok(workflow.includes('cp public/client/vbv/index.html _site/vbv/index.html'), 'Pages publica VBV en /vbv/');
  const landing = leer('pages/index.html');
  assert.ok(landing.includes('href="vbv/"'), 'tarjeta de VBV en la landing de Pages');
  assert.ok(landing.includes('https://isacrack.github.io/Quenq-server/vbv/'), 'URL visible de VBV lista para copiar');
  assert.ok(landing.includes('Low-End Mode'), 'la landing indica el Low-End Mode para PCs modestos');
  assert.ok(landing.includes('20 Chunk Mode'), 'la landing indica el 20 Chunk Mode si falta memoria');
});
