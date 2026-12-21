import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('SkinsPersonalizadas: plugin Paper 26.2 con subida de PNG por UUID', () => {
  const java = leer('plugins-src/skins-personalizadas/src/main/java/es/iescraft/skins/SkinsPersonalizadasPlugin.java');
  const pom = leer('plugins-src/skins-personalizadas/pom.xml');
  const pluginYml = leer('plugins-src/skins-personalizadas/src/main/resources/plugin.yml');
  const config = leer('plugins-src/skins-personalizadas/src/main/resources/config.yml');

  // Mismo molde que NombreVisible: Paper API 1.21.11, api-version 1.21.
  assert.match(pom, /<artifactId>skins-personalizadas<\/artifactId>/);
  assert.match(pom, /<paper\.version>1\.21\.11-R0\.1-SNAPSHOT<\/paper\.version>/);
  assert.match(pluginYml, /^name: SkinsPersonalizadas$/m);
  assert.match(pluginYml, /main: es\.iescraft\.skins\.SkinsPersonalizadasPlugin/);
  assert.match(pluginYml, /api-version: '1\.21'/);
  assert.match(pluginYml, /^  skin:$/m);
  assert.match(pluginYml, /skins\.usar:/);

  // Subir PNG: carpeta del servidor con tu nombre o URL directa, validado 64x64/64x32.
  assert.ok(java.includes('buscarPngPorNombre'), 'debe buscar el PNG subido a la carpeta por nombre de usuario');
  assert.ok(java.includes('descargar') || java.includes('comandoSubirUrl'), 'debe aceptar la subida por URL en el chat');
  assert.ok(java.includes('ImageIO.read'), 'debe validar la imagen');
  assert.ok(java.includes('img.getWidth() != 64'), 'debe exigir plantilla de 64 de ancho');
  assert.ok(java.includes('getHeight() != 64 && img.getHeight() != 32'), 'debe aceptar 64x64 o 64x32');

  // Aplicar al perfil del servidor y reaplicar al entrar, guardado por UUID.
  assert.ok(java.includes('player.setPlayerProfile(profile)'), 'debe aplicar la skin con setPlayerProfile');
  assert.ok(java.includes('new ProfileProperty("textures"'), 'debe poner la propiedad textures');
  assert.ok(java.includes('PlayerJoinEvent'), 'debe reaplicar la skin guardada al entrar');
  assert.ok(java.includes('detectarIpLan'), 'debe detectar la IP de LAN si url-publica no esta puesta');
  assert.ok(java.includes('updatePlayerProfile'), 'debe refrescar el perfil ante los demas al aplicar');
  assert.ok(java.includes('pngDe(player.getUniqueId())'), 'el PNG guardado se indexa por UUID');

  // Dos modos de descarga para los clientes: local (sin Internet) y MineSkin firmado.
  assert.ok(java.includes('api.mineskin.org/v2/generate'), 'modo mineskin via API v2');
  assert.ok(java.includes('HttpServer'), 'modo local sirviendo los PNG por HTTP');
  assert.match(config, /^modo: local$/m);
  assert.match(config, /url-publica:/);
});

test('SkinsPersonalizadas: la zona Guest_ esta quitada', () => {
  const java = leer('plugins-src/skins-personalizadas/src/main/java/es/iescraft/skins/SkinsPersonalizadasPlugin.java');
  const config = leer('plugins-src/skins-personalizadas/src/main/resources/config.yml');
  const readme = leer('plugins-src/skins-personalizadas/README.md');

  assert.match(config, /^saltar-usuarios-guest: true$/m);
  assert.ok(java.includes('esGuest('), 'debe detectar perfiles Guest_...');
  assert.ok(java.includes('saltarPorGuest'), 'debe saltar a los Guest_... al aplicar/guardar');
  assert.match(readme, /Zona Guest_ quitada/);
  // Nunca se genera un nombre Guest_... (ni como archivo ni como entrada guardada).
  assert.ok(!java.includes('new File(skinsDir, "Guest_'), 'no debe crear archivos Guest_...');
  assert.ok(!/"Guest_" *\+/.test(java), 'no debe generar nombres Guest_...');
});

test('SkinsPersonalizadas: integrado en el ZIP, el smoke test y su workflow', () => {
  const paquete = leer('.github/workflows/paquete-windows.yml');
  const smokeYml = leer('.github/workflows/smoke-262.yml');
  const smokeJs = leer('scripts/smoke-test-262.js');
  const buildSh = leer('scripts/build-skins-personalizadas.sh');
  const workflow = leer('.github/workflows/build-skins-personalizadas.yml');

  assert.ok(paquete.includes('build-skins-personalizadas.sh'));
  assert.ok(paquete.includes('server262/plugins/SkinsPersonalizadas.jar'));
  assert.ok(smokeYml.includes('SkinsPersonalizadas.jar'));
  assert.ok(smokeJs.includes('SkinsPersonalizadas.jar'), 'el smoke test debe exigir el jar del plugin');
  assert.ok(smokeJs.includes('/Enabling SkinsPersonalizadas/'), 'el smoke test debe ver el plugin habilitado');
  assert.ok(buildSh.includes('plugins-src/skins-personalizadas/pom.xml'));
  assert.ok(workflow.includes('skins-personalizadas-1.0.0.jar'));
});
