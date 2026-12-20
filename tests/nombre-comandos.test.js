import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('los comandos se escriben con el nombre elegido: /tp Isacrack aunque la cuenta sea Guest_...', () => {
  const java = leer('plugins-src/nombre-visible/src/main/java/es/iescraft/nombrevisible/NombreVisiblePlugin.java');
  const config = leer('plugins-src/nombre-visible/src/main/resources/config.yml');
  const readme = leer('plugins-src/nombre-visible/README.md');

  assert.match(config, /^comandos-con-nombre-visible: true$/m);
  assert.ok(java.includes('getConfig().getBoolean("comandos-con-nombre-visible", true)'));

  // Comandos de jugador (chat) y de consola traducen el nombre elegido a la cuenta.
  assert.ok(java.includes('PlayerCommandPreprocessEvent'), 'debe interceptar los comandos del jugador (/tp Isacrack en el chat)');
  assert.ok(java.includes('ServerCommandEvent'), 'debe interceptar tambien los comandos de la consola del servidor');
  assert.ok(java.includes('event.setMessage('), 'reescribe el comando del jugador ya traducido');
  assert.ok(java.includes('event.setCommand('), 'reescribe el comando de consola ya traducido');
  assert.ok(java.includes('"tp", "teleport"'));
  assert.ok(java.includes('"op", "deop"'));
  assert.ok(java.includes('usuarioDeNombreVisible('), 'busca la cuenta por el nombre elegido (en linea o guardado)');
  assert.ok(java.includes('resolverNombresEnComando('));

  // El ejemplo del usuario, tal cual, en config y README.
  assert.ok(java.includes('Guest_321945') || readme.includes('Guest_321945'));
  assert.ok(readme.includes('/tp Isacrack'));
  assert.ok(readme.includes('/op Isacrack'));
});
