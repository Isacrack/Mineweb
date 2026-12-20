import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import AdmZip from 'adm-zip';

test('el paquete espanol trae el idioma es_es completo para zeus', () => {
  const ruta = 'zeus-mods/español (1.2.0).zip';
  assert.ok(existsSync(ruta), 'falta zeus-mods/español (1.1.0).zip');
  const zip = new AdmZip(ruta);
  const meta = JSON.parse(zip.readAsText('metadata.json'));
  assert.equal(meta.id, 'espanol');
  assert.equal(meta.main, 'main.lua');
  assert.equal(meta.version, '1.2.0');
  const versionEnNombre = ruta.match(/\(([^)]+)\).zip$/)?.[1];
  assert.equal(versionEnNombre, meta.version, 'el nombre del zip debe llevar la version actual entre parentesis');
  const lua = zip.readAsText('main.lua');
  assert.ok(lua.includes('commands.register("espanol"'));
  assert.ok(lua.includes('settings.toggle("activo"'));
  assert.ok(lua.includes('settings.onChange'));
  const packMeta = JSON.parse(zip.readAsText('pack.mcmeta'));
  assert.equal(packMeta.language.es_es.name, 'Español');
  assert.equal(packMeta.language.es_es.region, 'España');
  assert.ok(packMeta.language.en_us);
  assert.ok(packMeta.language.zh_cn);
  const minecraft = zip.readAsText('assets/minecraft/lang/es_es.json');
  assert.ok(minecraft.includes('"language.name": "Español"'));
  assert.ok(minecraft.includes('"language.region": "España"'));
  for (const ns of ['eagler', 'iris']) {
    const datos = JSON.parse(zip.readAsText(`assets/${ns}/lang/es_es.json`));
    assert.ok(Object.keys(datos).length > 50, ns);
  }
});
