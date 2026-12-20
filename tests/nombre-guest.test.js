import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('NombreVisible: el nombre automatico Guest_... no sale en ningun sitio visible', () => {
  const java = leer('plugins-src/nombre-visible/src/main/java/es/iescraft/nombrevisible/NombreVisiblePlugin.java');
  const config = leer('plugins-src/nombre-visible/src/main/resources/config.yml');
  const readme = leer('plugins-src/nombre-visible/README.md');

  assert.match(config, /^ocultar-usuarios-guest: true$/m);
  assert.ok(java.includes('getConfig().getBoolean("ocultar-usuarios-guest", true)'));
  assert.ok(java.includes('esGuest('), 'debe detectar usuarios Guest_...');
  assert.ok(java.includes('nombreMostrado('), 'debe centralizar el nombre mostrado (elegido / Jugador / usuario)');
  assert.ok(java.includes('"Jugador"'), 'un Guest_... sin elegir se muestra como Jugador');
  // La etiqueta sobre la cabeza del Guest_... se oculta para que no salga su nombre automatico.
  assert.ok(java.includes('NAME_TAG_VISIBILITY'), 'debe ocultar la etiqueta Guest_...');
  assert.ok(java.includes('OptionStatus.NEVER'));
  assert.ok(java.includes('aplicarInvitado('), 'al entrar sin nombre elegido tambien se le aplica la vista de invitado');
  assert.match(readme, /ya no sale/);
});

test('NombreVisible: su jar se publica en el repo desde CI, como el de skins', () => {
  const workflow = leer('.github/workflows/build-nombre-visible.yml');
  assert.ok(workflow.includes('plugins-src/nombre-visible/NombreVisible.jar'));
  assert.ok(workflow.includes('Publicar el jar en el repo'));
  assert.ok(workflow.includes('contents: write'));
});
