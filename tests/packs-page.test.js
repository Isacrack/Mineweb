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

test('packs trae instancias zeus, mods VBV de ejemplo y registro del SW', () => {
  const pagina = leer('pages/packs.html');
  assert.ok(pagina.includes('id="lista-instancias"'), 'UI de instancias');
  assert.ok(pagina.includes('ies-instancias-v1'), 'las instancias viven en localStorage');
  assert.ok(pagina.includes('vbv-mods/ruby_tools.zip'), 'enlace al mod de ejemplo ruby_tools');
  assert.ok(pagina.includes('vbv-mods/fabric_style_demo.zip'), 'enlace al mod de ejemplo fabric_style_demo');
  assert.ok(pagina.includes('vbv-mods/decoracion.zip'), 'enlace al pack de decoración');
  assert.ok(pagina.includes('id="xray-titulo"'), 'seccion del pack Xray');
  assert.ok(pagina.includes('xray-pack.zip'), 'enlace al pack Xray');
  assert.ok(pagina.includes('Fullbright'), 'mencion del fullbright del panel ⚙');
  assert.ok(pagina.includes('vbv-mods/mobs.zip'), 'enlace al pack de criaturas');
  assert.ok(pagina.includes('vbv-mods/morph.zip'), 'enlace al pack de disfraces (morph lite)');
  assert.ok(pagina.includes('Imported Mods'), 'explica la importacion dentro de VBV');
  assert.ok(pagina.includes('CLIENT MOD SETTINGS'), 'da la ruta exacta del menu de VBV');
  // En el móvil las secciones nuevas tienen que verse sin bajar hasta el final.
  const posInst = pagina.indexOf('id="instancias-titulo"');
  assert.ok(posInst > 0 && posInst < pagina.indexOf('id="q"'), 'Instancias va antes del buscador de packs');
  assert.ok(posInst < pagina.indexOf('id="shaders"'), 'Instancias va antes de Shaders');
  assert.ok(pagina.includes("register('sw.js')"), 'registra el service worker de Pages');
});

test('el juego lleva el panel de packs que instala solo en la IndexedDB del cliente', () => {
  const html = leer('public/client/v262/index.html');
  assert.ok(html.includes('__iesCraftPacksV4'));
  assert.ok(html.includes('__iesCraftInstalarPackDesdeBytes'));
  assert.ok(html.includes('Instalar solo'));
  assert.ok(html.includes('resourcePacks'));
});

test('packs: se ve la compatibilidad con 26.2 y por defecto solo salen las compatibles', () => {
  const pagina = leer('pages/packs.html');
  const juego = leer('public/client/v262/index.html');
  const portal = leer('public/play.js');
  for (const texto of ['Compatible con', 'No marcada para', 'Juego:']) {
    assert.ok(pagina.includes(texto), 'página de packs: ' + texto);
    assert.ok(juego.includes(texto), 'panel en el juego: ' + texto);
  }
  assert.ok(pagina.includes('Solo compatibles con 26.2'), 'la página filtra por defecto a 26.2');
  assert.ok(juego.includes('Ver todas'), 'el panel deja ver el resto sin perder el filtro');
  assert.ok(juego.includes('juegoVersiones'), 'el panel conserva game_versions/gameVersions');
  assert.ok(portal.includes('data-toggle-compat-pack'), 'el portal comparte el mismo filtro');
});

test('página de packs: selector de cliente zeus (26.2/26.3/26.4) y sección de shaders del portal', () => {
  const pagina = leer('pages/packs.html');
  assert.ok(pagina.includes('id="version-cliente"'), 'selector de versión zeus');
  assert.ok(pagina.includes('value="26.3"') && pagina.includes('value="26.4"'), 'opciones 26.3 y 26.4');
  assert.ok(pagina.includes('Solo compatibles con 26.2'), 'la etiqueta inicial es la 26.2');
  assert.ok(pagina.includes('id="q-shaders"'), 'buscador de shaders');
  assert.ok(pagina.includes('/api/shaders/buscar'), 'busca shaders en el servidor del portal');
  assert.ok(pagina.includes('/api/shaders/descargar'), 'descarga shaders al portal');
  assert.ok(pagina.includes('shadersDirecto'), 'sin servidor (GitHub Pages) busca en Modrinth directo');
  assert.ok(pagina.includes('project_type:shader'), 'el modo directo filtra por shaders');
  assert.ok(pagina.includes('urlDirecta'), 'las versiones directas enlazan el ZIP de Modrinth');
  const servidor = leer('server.js');
  assert.ok(servidor.includes("app.get('/api/shaders/buscar'"), 'ruta de búsqueda de shaders');
  assert.ok(servidor.includes("app.post('/api/shaders/descargar'"), 'ruta de descarga de shaders');
  assert.ok(servidor.includes("buildZeusHtml(fs.readFileSync(clientV264Path, 'utf8'), '26.4')"), 'la 26.4 pide packs de la 26.4');
  assert.ok(servidor.includes("buildZeusHtml(fs.readFileSync(clientV263Path, 'utf8'), '26.3')"), 'la 26.3 pide packs de la 26.3');
});

test('packs: el panel arregla pack.mcmeta >64 y el 403 de CurseForge no ensucia errores', () => {
  const juego = leer('public/client/v262/index.html');
  assert.ok(juego.includes('arreglarPackMcmeta'), 'parchea min_format/max_format al instalar');
  assert.ok(juego.includes('delete pack.supported_formats'), 'quita supported_formats (prohibido desde el formato 65)');
  assert.ok(juego.includes('iesCraftMcmetaV2'), 'repara una sola vez los packs ya instalados (v2: tambien supported_formats)');
  assert.ok(juego.includes('construirZip'), 'reconstruye el ZIP guardado con el mcmeta arreglado');
  assert.ok(juego.includes('bloqueó el navegador (403)'), 'el 403 de CurseForge se explica en el panel');
  assert.ok(juego.includes('esto') === false || juego.includes('estos resultados son de Modrinth'), 'tras el 403 busca en Modrinth');
});
