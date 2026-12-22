import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { existsSync } from 'node:fs';
import AdmZip from 'adm-zip';

const RUTA = 'zeus-mods/idiomas x10 (1.0.0).zip';
const DIEZ = ['en_us', 'es_es', 'fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru'];

test('el pack Idiomas x10 trae 10 idiomas con el inglés real en en_us', () => {
  assert.ok(existsSync(RUTA), 'falta ' + RUTA);
  const zip = new AdmZip(RUTA);
  const meta = JSON.parse(zip.readAsText('metadata.json'));
  assert.equal(meta.id, 'idiomas');
  assert.equal(meta.main, 'main.lua');
  assert.equal(meta.version, '1.0.0');
  const versionEnNombre = RUTA.match(/\(([^)]+)\)\.zip$/)?.[1];
  assert.equal(versionEnNombre, meta.version, 'el nombre del zip debe llevar la version actual entre parentesis');
  // El mod NO fuerza el idioma al cargar: la eleccion en el selector manda
  // (el antiguo mod de espanol metia el espanol como en_us y elegir English
  // no funcionaba).
  const lua = zip.readAsText('main.lua');
  assert.ok(lua.includes('commands.register("idioma"'));
  assert.equal(lua.includes('setOption'), false);
  assert.equal(lua.includes('language.name": "Español'), false);
  const packMeta = JSON.parse(zip.readAsText('pack.mcmeta'));
  assert.deepEqual(Object.keys(packMeta.language).sort(), [...DIEZ].sort());
  assert.equal(packMeta.language.es_es.name, 'Español');
  assert.equal(packMeta.language.es_es.region, 'España');
  assert.equal(packMeta.language.en_us.name, 'English');
  // Los 10 idiomas del minecraft parsean como JSON estricto (el gestor
  // vanilla salta los invalidos) y traen miles de claves.
  for (const lang of DIEZ) {
    const datos = JSON.parse(zip.readAsText(`assets/minecraft/lang/${lang}.json`));
    assert.ok(Object.keys(datos).length > 1000, lang);
    // language.code interno = nombre del fichero, como en los archivos
    // oficiales (los espejos traen fra_FR/deu_DE y el selector los descarta).
    assert.equal(datos['language.code'], lang, lang + ': language.code interno');
  }
  // es_es es nuestra traduccion completa: todo lo del zip esta en
  // lang-es/minecraft.json con el mismo texto, y lang-es puede traer
  // ademas las claves nuevas de las versiones 26.3/26.4 (686, traducidas
  // a mano: el zip del mod es de la 26.2 y no las conoce).
  const es = JSON.parse(zip.readAsText('assets/minecraft/lang/es_es.json'));
  const disco = JSON.parse(fs.readFileSync('lang-es/minecraft.json', 'utf8'));
  for (const [clave, valor] of Object.entries(es)) {
    assert.equal(disco[clave], valor, 'es_es del zip distinto en lang-es: ' + clave);
  }
  assert.ok(Object.keys(disco).length > Object.keys(es).length, 'lang-es debe traer las claves nuevas');
  assert.equal(es['language.name'], 'Español');
  // en_us es el ingles real original: nada de espanol inyectado.
  const enUs = JSON.parse(zip.readAsText('assets/minecraft/lang/en_us.json'));
  assert.equal(enUs['language.name'], 'English');
  assert.equal(enUs['title.credits'], 'Copyright Mojang AB. Do not distribute!');
  assert.notDeepEqual(enUs, es);
  // eagler/iris: ingles original + espanol completo.
  for (const ns of ['eagler', 'iris']) {
    const datosEs = JSON.parse(zip.readAsText(`assets/${ns}/lang/es_es.json`));
    assert.ok(Object.keys(datosEs).length > 50, ns + ' es_es');
    const datosEn = JSON.parse(zip.readAsText(`assets/${ns}/lang/en_us.json`));
    assert.ok(Object.keys(datosEn).length > 50, ns + ' en_us');
  }
});
