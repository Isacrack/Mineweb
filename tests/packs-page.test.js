import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('página de packs de GitHub Pages: existe y busca en Modrinth/CurseForge desde el navegador', () => {
  const pagina = leer('pages/packs.html');
  assert.ok(pagina.includes('api.modrinth.com/v2/search'), 'busca en Modrinth sin servidor');
  assert.ok(pagina.includes('project_type:resourcepack'), 'filtra por packs de recursos');
  assert.ok(pagina.includes('api.curseforge.com'), 'también intenta CurseForge desde el navegador');
  assert.ok(pagina.includes('iesCraftCfKey'), 'la clave de CurseForge se guarda solo en el navegador');
});

test('el workflow de Pages publica packs.html, la portada enlaza y el portal la sirve', () => {
  const workflow = leer('.github/workflows/github-pages.yml');
  assert.ok(workflow.includes('cp pages/packs.html _site/packs.html'));
  assert.ok(leer('pages/index.html').includes('href="packs.html"'));
  assert.ok(leer('server.js').includes("app.get('/packs.html'"));
  assert.ok(leer('server.js').includes('ZEUS_PACK_ORIGINS'), 'la CSP del 26.2 permite las APIs de packs');
});

test('el juego lleva el panel de packs que instala solo en la IndexedDB del cliente', () => {
  const html = leer('public/client/v262/index.html');
  assert.ok(html.includes('__iesCraftPacksV2'));
  assert.ok(html.includes('__iesCraftInstalarPackDesdeBytes'));
  assert.ok(html.includes('Instalar solo'));
  assert.ok(html.includes('resourcePacks'));
});
