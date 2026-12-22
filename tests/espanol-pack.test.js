import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import AdmZip from 'adm-zip';

test('el paquete espanol trae el idioma es_es completo para zeus', () => {
  const ruta = 'zeus-mods/español (1.3.3).zip';
  assert.ok(existsSync(ruta), 'falta zeus-mods/español (1.3.3).zip');
  const zip = new AdmZip(ruta);
  const meta = JSON.parse(zip.readAsText('metadata.json'));
  assert.equal(meta.id, 'espanol');
  assert.equal(meta.main, 'main.lua');
  assert.equal(meta.version, '1.3.3');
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
  // JSON estricto: el gestor vanilla (zeus_mods) salta los archivos
  // invalidos ("Skipped language file"); el original traia comillas crudas.
  assert.ok(Object.keys(JSON.parse(minecraft)).length > 1000);
  assert.ok(Object.keys(JSON.parse(zip.readAsText('assets/minecraft/lang/en_us.json'))).length > 1000);
  for (const ns of ['eagler', 'iris']) {
    const datos = JSON.parse(zip.readAsText(`assets/${ns}/lang/es_es.json`));
    assert.ok(Object.keys(datos).length > 50, ns);
  }
  // Inyectado como en_us: al activar el mod el juego ya se ve en español sin
  // elegir idioma (la API de mods no permite fijarlo: game.setOption no
  // admite "language").
  const enUs = zip.readAsText('assets/minecraft/lang/en_us.json');
  assert.ok(enUs.includes('"language.name": "Español"'));
  for (const ns of ['eagler', 'iris']) {
    const datosEn = JSON.parse(zip.readAsText(`assets/${ns}/lang/en_us.json`));
    assert.ok(Object.keys(datosEn).length > 50, ns);
  }
  assert.ok(lua.includes('timer.after'));
  assert.equal(lua.includes('Idioma con'), false);
});
