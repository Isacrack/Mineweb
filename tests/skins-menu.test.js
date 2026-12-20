import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('la skin se mete desde el juego: menu /skin clicable y presets del servidor', () => {
  const java = leer('plugins-src/skins-personalizadas/src/main/java/es/iescraft/skins/SkinsPersonalizadasPlugin.java');
  const pluginYml = leer('plugins-src/skins-personalizadas/src/main/resources/plugin.yml');
  const readme = leer('plugins-src/skins-personalizadas/README.md');

  // /skin abre un menu (cofre) dentro del juego, sin salir a copiar archivos.
  assert.ok(java.includes('abrirMenu('), '/skin debe abrir el menu en el juego');
  assert.ok(java.includes('Bukkit.createInventory('), 'el menu es un inventario del juego');
  assert.ok(java.includes('onInventoryClick('), 'los clics del menu se procesan en el plugin');
  assert.ok(java.includes('"preset:"'), 'las skins preparadas del servidor salen como opciones del menu');
  assert.ok(java.includes('presetsDir'), 'debe existir la carpeta presets/ del servidor');

  // Pegar la URL por el chat es privado: se consume un mensaje y no se publica.
  assert.ok(java.includes('esperandoUrl'), 'debe esperar la URL pegada en el chat tras pulsar el boton');
  assert.ok(java.includes('onChatUrl('));
  assert.ok(java.includes('AsyncChatEvent'));
  assert.ok(java.includes('event.setCancelled(true);'), 'el mensaje con la URL no se publica');

  assert.match(pluginYml, /usage: \/skin \[menu\|/);
  assert.match(readme, /Desde el juego: el menú/);
});

test('y desde la pagina del juego: el portal deja el PNG en la carpeta del plugin', () => {
  const html = leer('public/play.html');
  const js = leer('public/play.js');
  const server = leer('server.js');
  const modulo = leer('src/skin-upload.js');

  assert.ok(html.includes('id="skin-upload-button"'), 'el portal ofrece subir la skin con un boton');
  assert.ok(html.includes('id="skin-file"'), 'con selector de archivo PNG del navegador');
  assert.ok(js.includes("/api/skins/subir"), 'el portal manda el PNG a la ruta de subida');
  assert.ok(server.includes("app.post('/api/skins/subir'"), 'el servidor guarda el PNG recibido');
  assert.ok(server.includes("path.join(ROOT, 'server262', 'plugins', 'SkinsPersonalizadas', 'skins')"),
    'lo deja en la carpeta que recoge el menu del juego');
  assert.ok(modulo.includes('pngSkinError'), 'valida la plantilla antes de guardarla');
});
