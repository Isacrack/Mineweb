import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Extrae los lang empaquetados (es_es y en_us) del cliente horneado.
function leerLangsDelCliente(variante = 'v262') {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'client', variante, 'index.html'), 'utf8');
  const m = html.match(/<script[^>]*id="eag-inline-assets-br"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(m, 'bloque payload de assets');
  const datos = zlib.brotliDecompressSync(Buffer.from(m[1].replace(/\s+/g, ''), 'base64'));
  let off = 8;
  const take = (n) => { const b = datos.subarray(off, off + n); off += n; return b; };
  const u8 = () => take(1)[0];
  const u32 = () => { const v = datos.readUInt32BE(off); off += 4; return v; };
  take(u8()); take(u8());
  const clen = datos.readUInt16BE(off); off += 2; take(clen);
  off += 8; u32(); u8();
  const buscadas = new Set();
  for (const ns of ['minecraft', 'eagler', 'iris']) {
    buscadas.add(`assets/${ns}/lang/es_es.json`);
    buscadas.add(`assets/${ns}/lang/en_us.json`);
  }
  for (const codigo of ['fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru']) {
    buscadas.add(`assets/minecraft/lang/${codigo}.json`);
  }
  buscadas.add('pack.mcmeta');
  buscadas.add('assets/minecraft/sounds.json');
  const halladas = {};
  for (;;) {
    const tag = take(4).toString('ascii');
    if (tag === 'END$') break;
    if (tag === 'HEAD') { take(u8()); take(u32()); take(1); continue; }
    assert.equal(tag, 'FILE');
    const ruta = take(u8()).toString('utf-8');
    const tam = u32(); u32();
    const contenido = take(tam - 5);
    take(2);
    if (buscadas.has(ruta)) halladas[ruta] = contenido.toString('utf-8');
  }
  for (const ruta of buscadas) assert.ok(halladas[ruta], 'falta ' + ruta);
  return halladas;
}

const VACIOS_PERMITIDOS = {
  minecraft: new Set(['potion.potency.0', 'selectWorld.gameMode.spectator.line2']),
  eagler: new Set(),
  iris: new Set(),
};

test('el cliente horneado trae el español completo en es_es y el inglés real en en_us', () => {
  const langs = leerLangsDelCliente();
  for (const ns of ['minecraft', 'eagler', 'iris']) {
    const crudoEs = langs[`assets/${ns}/lang/es_es.json`];
    const es = JSON.parse(crudoEs);
    const enUs = JSON.parse(langs[`assets/${ns}/lang/en_us.json`]);
    const disco = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang-es', `${ns}.json`), 'utf8'));
    // es_es empaquetado == archivo en disco.
    assert.deepEqual(es, disco, `${ns}: es_es no coincide con lang-es/${ns}.json`);
    // en_us es el inglés real original: nada de español inyectado ahí.
    // (Hubo una época en que en_us llevaba el español y elegir English
    // no funcionaba; el jugador lo reportó y se corrigió.)
    assert.notDeepEqual(enUs, es, `${ns}: en_us debe ser inglés real, no español`);
    assert.ok(Object.keys(enUs).length > 50, `${ns}: en_us incompleto`);
    // Sin claves duplicadas en el JSON empaquetado (clave tras '{' o ',').
    const veces = (crudoEs.match(/(?:^|[{,]\s*)"(?:[^"\\]|\\.)*"\s*:/gm) || []).length;
    assert.equal(veces, Object.keys(es).length, `${ns}: claves duplicadas en el JSON`);
    for (const [clave, valor] of Object.entries(es)) {
      assert.notEqual(valor, clave, `${ns}: el valor es la propia clave: ${clave}`);
      assert.ok(!String(valor).includes('�'), `${ns}: carácter corrupto en ${clave}`);
      if (valor === '') {
        assert.ok(VACIOS_PERMITIDOS[ns].has(clave), `${ns}: valor vacío inesperado: ${clave}`);
      }
      if (!clave.startsWith('translation.test.')) {
        const resto = String(valor).replace(/%(?:\d+\$)?[sdf%]/g, '');
        assert.ok(!resto.includes('%'), `${ns}: '%' suelto en ${clave}: ${valor}`);
      }
    }
  }
  // Señales inequívocas de inglés real en el minecraft en_us.
  const enMc = JSON.parse(langs['assets/minecraft/lang/en_us.json']);
  assert.equal(enMc['title.credits'], 'Copyright Mojang AB. Do not distribute!');
  assert.equal(enMc['language.name'], 'English');
  const mc = JSON.parse(langs['assets/minecraft/lang/es_es.json']);
  assert.ok(Object.keys(mc).length >= 8000, 'minecraft debe traer el español completo (9414 claves)');
  // Las dos claves reportadas por el jugador: que nunca vuelvan a salir crudas.
  assert.match(mc['options.accessibility'], /accesibilidad/);
  assert.match(mc['options.languageAccuracyWarning'], /traducciones/);
  // Los otros 8 idiomas del pack tambien van horneados en el EPK (desde el
  // zip del mod), asi que el selector los ofrece sin instalar el mod.
  const nombreZip = fs.readdirSync(path.join(ROOT, 'zeus-mods')).find((f) => f.startsWith('idiomas'));
  assert.ok(nombreZip, 'zip del mod de idiomas en zeus-mods/');
  const zip = new AdmZip(path.join(ROOT, 'zeus-mods', nombreZip));
  for (const codigo of ['fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru']) {
    const horneado = JSON.parse(langs[`assets/minecraft/lang/${codigo}.json`]);
    const delZip = JSON.parse(zip.readAsText(`assets/minecraft/lang/${codigo}.json`));
    assert.deepEqual(horneado, delZip, codigo + ': el EPK no coincide con el zip del mod');
    assert.ok(Object.keys(horneado).length > 1000, codigo + ' horneado incompleto');
    // language.code interno = nombre del fichero (los espejos traen
    // fra_FR/deu_DE… y el selector puede descartarlos: «los idiomas no
    // aparecían»).
    assert.equal(horneado['language.code'], codigo, codigo + ': language.code interno');
  }
  assert.equal(enMc['language.code'], 'en_us', 'en_us: language.code interno');
  assert.equal(mc['language.code'], 'es_es', 'es_es: language.code interno');
});

test('la 26.4 horneada trae el mismo pack de idiomas y conserva su en_us propio', () => {
  const langs = leerLangsDelCliente('v264');
  for (const ns of ['minecraft', 'eagler', 'iris']) {
    const es = JSON.parse(langs[`assets/${ns}/lang/es_es.json`]);
    const enUs = JSON.parse(langs[`assets/${ns}/lang/en_us.json`]);
    const disco = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang-es', `${ns}.json`), 'utf8'));
    // Mismo tratamiento que la 26.2: el es_es empaquetado es lang-es/.
    assert.deepEqual(es, disco, `${ns}: es_es 26.4 no coincide con lang-es/${ns}.json`);
    // El en_us de la 26.4 es el ingles real de SU version (9217 claves en
    // minecraft, mas que en la 26.2): el parche no lo toca.
    assert.notDeepEqual(enUs, es, `${ns}: en_us 26.4 debe ser ingles real`);
    assert.ok(Object.keys(enUs).length > 50, `${ns}: en_us 26.4 incompleto`);
  }
  const enMc = JSON.parse(langs['assets/minecraft/lang/en_us.json']);
  assert.ok(Object.keys(enMc).length > 8000, 'en_us 26.4 completo');
  assert.equal(enMc['language.code'], 'en_us', 'en_us 26.4: language.code interno');
  assert.equal(enMc['title.credits'], 'Copyright Mojang AB. Do not distribute!');
  const mc = JSON.parse(langs['assets/minecraft/lang/es_es.json']);
  assert.ok(Object.keys(mc).length >= 8000, 'es_es 26.4 completo');
  assert.equal(mc['language.code'], 'es_es', 'es_es 26.4: language.code interno');
  // Los 8 idiomas extra coinciden con el zip del mod, como en la 26.2.
  const nombreZip = fs.readdirSync(path.join(ROOT, 'zeus-mods')).find((f) => f.startsWith('idiomas'));
  assert.ok(nombreZip, 'zip del mod de idiomas en zeus-mods/');
  const zip = new AdmZip(path.join(ROOT, 'zeus-mods', nombreZip));
  for (const codigo of ['fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru']) {
    const horneado = JSON.parse(langs[`assets/minecraft/lang/${codigo}.json`]);
    const delZip = JSON.parse(zip.readAsText(`assets/minecraft/lang/${codigo}.json`));
    assert.deepEqual(horneado, delZip, codigo + ': el EPK 26.4 no coincide con el zip del mod');
  }
  // pack.mcmeta registra los 10 idiomas del pack (de ahi sale la lista del
  // selector de Options -> Language), ademas de en_us y zh_cn propios.
  const meta = JSON.parse(langs['pack.mcmeta']);
  assert.deepEqual(Object.keys(meta.language).sort(),
    ['ca_es', 'de_de', 'en_us', 'es_es', 'fr_fr', 'it_it', 'ja_jp', 'ko_kr', 'pt_br', 'ru_ru', 'zh_cn']);
  assert.equal(meta.language.es_es.name, 'Español');
  // Volumen de la musica subido a 1.0 en sounds.json, como en la 26.2.
  const sj = JSON.parse(langs['assets/minecraft/sounds.json']);
  for (const [evento, def] of Object.entries(sj)) {
    if (!(evento.startsWith('music.') || evento.startsWith('music_disc.'))) continue;
    if (!def || typeof def !== 'object') continue;
    for (const sonido of def.sounds || []) {
      if (sonido && typeof sonido === 'object' && typeof sonido.volume === 'number') {
        assert.ok(sonido.volume >= 1, `${evento}: volumen ${sonido.volume} sin subir`);
      }
    }
  }
});

// La 26.3 viene empaquetada en plano (EPK 'G' con gzip, bloque
// eag-inline-assets en vez del -br con brotli de la 26.2/26.4): el
// interior ya descomprimido trae los mismos registros HEAD/FILE.
function leerLangsDelCliente263() {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v263', 'index.html'), 'utf8');
  const m = html.match(/<script[^>]*id="eag-inline-assets"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(m, 'bloque payload plano de assets (26.3)');
  // El EPK 'G' lleva cabecera (version/nombre/comentario/timestamp/
  // contador/comp) y un trailer de 8 bytes tras el flujo gzip: el
  // interior descomprimido son solo los registros HEAD/FILE.
  const epk = Buffer.from(m[1].replace(/\s+/g, ''), 'base64');
  let off = 8;
  const takeEpk = (n) => { const b = epk.subarray(off, off + n); off += n; return b; };
  const u8Epk = () => takeEpk(1)[0];
  takeEpk(u8Epk()); takeEpk(u8Epk());
  const clen = epk.readUInt16BE(off); off += 2; takeEpk(clen);
  takeEpk(8);
  off += 4; // count
  assert.equal(String.fromCharCode(u8Epk()), 'G', 'compresion EPK 26.3');
  const datos = zlib.gunzipSync(epk.subarray(off, epk.length - 8));
  off = 0;
  const take = (n) => { const b = datos.subarray(off, off + n); off += n; return b; };
  const u8 = () => take(1)[0];
  const u32 = () => { const v = datos.readUInt32BE(off); off += 4; return v; };
  const buscadas = new Set();
  for (const ns of ['minecraft', 'eagler', 'iris']) {
    buscadas.add(`assets/${ns}/lang/es_es.json`);
    buscadas.add(`assets/${ns}/lang/en_us.json`);
  }
  for (const codigo of ['fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru']) {
    buscadas.add(`assets/minecraft/lang/${codigo}.json`);
  }
  buscadas.add('pack.mcmeta');
  buscadas.add('assets/minecraft/sounds.json');
  const halladas = {};
  for (;;) {
    const tag = take(4).toString('ascii');
    if (tag === 'END$') break;
    if (tag === 'HEAD') { take(u8()); take(u32()); take(1); continue; }
    assert.equal(tag, 'FILE');
    const ruta = take(u8()).toString('utf-8');
    const tam = u32(); u32();
    const contenido = take(tam - 5);
    take(2);
    if (buscadas.has(ruta)) halladas[ruta] = contenido.toString('utf-8');
  }
  for (const ruta of buscadas) assert.ok(halladas[ruta], 'falta ' + ruta);
  return halladas;
}

test('la 26.3 horneada trae el español completo (empaquetado plano) y conserva su en_us propio', () => {
  const langs = leerLangsDelCliente263();
  for (const ns of ['minecraft', 'eagler', 'iris']) {
    const es = JSON.parse(langs[`assets/${ns}/lang/es_es.json`]);
    const enUs = JSON.parse(langs[`assets/${ns}/lang/en_us.json`]);
    const disco = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang-es', `${ns}.json`), 'utf8'));
    assert.deepEqual(es, disco, `${ns}: es_es 26.3 no coincide con lang-es/${ns}.json`);
    assert.notDeepEqual(enUs, es, `${ns}: en_us 26.3 debe ser ingles real`);
    assert.ok(Object.keys(enUs).length > 50, `${ns}: en_us 26.3 incompleto`);
    // Ninguna clave del en_us de la 26.3 puede quedarse sin traducir.
    for (const clave of Object.keys(enUs)) {
      assert.ok(clave in es, `${ns}: clave sin traducir en la 26.3: ${clave}`);
    }
  }
  const enMc = JSON.parse(langs['assets/minecraft/lang/en_us.json']);
  assert.ok(Object.keys(enMc).length > 8000, 'en_us 26.3 completo');
  assert.equal(enMc['language.code'], 'en_us', 'en_us 26.3: language.code interno');
  assert.equal(enMc['title.credits'], 'Copyright Mojang AB. Do not distribute!');
  const mc = JSON.parse(langs['assets/minecraft/lang/es_es.json']);
  assert.ok(Object.keys(mc).length >= 9000, 'es_es 26.3 completo');
  assert.equal(mc['language.code'], 'es_es', 'es_es 26.3: language.code interno');
  // Las claves nuevas de las versiones 26.x ya van traducidas (el jugador
  // reporto la Bola de hielo de la 26.4 en ingles).
  assert.equal(mc['item.minecraft.ice_ball'], 'Bola de hielo');
  // Los 8 idiomas extra coinciden con el zip del mod, como en la 26.2/26.4.
  const nombreZip = fs.readdirSync(path.join(ROOT, 'zeus-mods')).find((f) => f.startsWith('idiomas'));
  assert.ok(nombreZip, 'zip del mod de idiomas en zeus-mods/');
  const zip = new AdmZip(path.join(ROOT, 'zeus-mods', nombreZip));
  for (const codigo of ['fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru']) {
    const horneado = JSON.parse(langs[`assets/minecraft/lang/${codigo}.json`]);
    const delZip = JSON.parse(zip.readAsText(`assets/minecraft/lang/${codigo}.json`));
    assert.deepEqual(horneado, delZip, codigo + ': el EPK 26.3 no coincide con el zip del mod');
  }
  // pack.mcmeta registra los 10 idiomas del pack mas en_us y zh_cn propios.
  const meta = JSON.parse(langs['pack.mcmeta']);
  assert.deepEqual(Object.keys(meta.language).sort(),
    ['ca_es', 'de_de', 'en_us', 'es_es', 'fr_fr', 'it_it', 'ja_jp', 'ko_kr', 'pt_br', 'ru_ru', 'zh_cn']);
  assert.equal(meta.language.es_es.name, 'Español');
  // Volumen de la musica subido a 1.0 en sounds.json, como en la 26.2/26.4.
  const sj = JSON.parse(langs['assets/minecraft/sounds.json']);
  for (const [evento, def] of Object.entries(sj)) {
    if (!(evento.startsWith('music.') || evento.startsWith('music_disc.'))) continue;
    if (!def || typeof def !== 'object') continue;
    for (const sonido of def.sounds || []) {
      if (sonido && typeof sonido === 'object' && typeof sonido.volume === 'number') {
        assert.ok(sonido.volume >= 1, `${evento}: volumen ${sonido.volume} sin subir`);
      }
    }
  }
});
