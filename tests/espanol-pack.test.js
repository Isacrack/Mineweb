import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import AdmZip from 'adm-zip';

test('el paquete espanol trae el idioma es_es completo para zeus', () => {
  const ruta = 'zeus-mods/espanol.zip';
  assert.ok(existsSync(ruta), 'falta zeus-mods/espanol.zip');
  const zip = new AdmZip(ruta);
  const nombres = zip.getEntries().map((e) => e.entryName);
  const meta = JSON.parse(zip.readAsText('metadata.json'));
  assert.equal(meta.id, 'espanol');
  assert.equal(meta.main, 'main.lua');
  const lua = zip.readAsText('main.lua');
  assert.ok(lua.includes('commands.register("espanol"'));
  const minecraft = zip.readAsText('assets/minecraft/lang/es_es.json');
  assert.ok(minecraft.includes('"language.name": "Español"'));
  assert.ok(minecraft.includes('"language.region": "España"'));
  for (const ns of ['eagler', 'iris']) {
    const datos = JSON.parse(zip.readAsText(`assets/${ns}/lang/es_es.json`));
    assert.ok(Object.keys(datos).length > 50, ns);
  }
  // El ZEUS1 es el mismo zip en base64 con prefijo, para pegar en el juego.
  const txt = readFileSync('zeus-mods/espanol.ZEUS1.txt', 'utf8').trim();
  assert.ok(txt.startsWith('ZEUS1:'));
  const desdeTxt = new AdmZip(Buffer.from(txt.slice('ZEUS1:'.length), 'base64'));
  assert.deepEqual(
    desdeTxt.getEntries().map((e) => e.entryName).sort(),
    [...nombres].sort()
  );
});
