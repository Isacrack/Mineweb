import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Los clientes antiguos (1.12.2 y 1.5.2) traen su EPK «plano» (gzip,
// comp 'G') como data-URI base64 en `assetsURI`. Solo traían el inglés:
// el español va horneado con scripts/patch-lang-epk.py desde
// lang-es/v1122-es_es.lang y lang-es/v152-es_ES.lang.
function ficherosDelEpkPlano(html, rutaEn) {
  // Sin regex sobre el HTML entero: los matches de ~20 millones de
  // caracteres desbordan la pila del motor de regex de V8.
  const blobs = [];
  let desde = 0;
  for (;;) {
    const i = html.indexOf('base64,', desde);
    if (i < 0) break;
    const inicio = i + 'base64,'.length;
    const fin = html.indexOf('"', inicio);
    if (fin < 0) break;
    if (fin - inicio > 1000) blobs.push(html.slice(inicio, fin));
    desde = fin + 1;
  }
  for (const b64 of blobs) {
    const epk = Buffer.from(b64, 'base64');
    if (epk.subarray(0, 8).toString('ascii') !== 'EAGPKG$$') continue;
    let off = 8;
    const takeEpk = (n) => { const b = epk.subarray(off, off + n); off += n; return b; };
    const u8Epk = () => takeEpk(1)[0];
    takeEpk(u8Epk()); takeEpk(u8Epk());
    const clen = epk.readUInt16BE(off); off += 2; takeEpk(clen);
    takeEpk(8);
    const count = epk.readUInt32BE(off); off += 4;
    if (String.fromCharCode(u8Epk()) !== 'G') continue;
    const datos = zlib.gunzipSync(epk.subarray(off, epk.length - 8));
    off = 0;
    const take = (n) => { const b = datos.subarray(off, off + n); off += n; return b; };
    const u8 = () => take(1)[0];
    const u32 = () => { const v = datos.readUInt32BE(off); off += 4; return v; };
    const ficheros = {};
    let heads = 0;
    for (;;) {
      const tag = take(4).toString('ascii');
      if (tag === 'END$') break;
      if (tag === 'HEAD') { take(take(1)[0]); take(u32()); take(1); heads++; continue; }
      assert.equal(tag, 'FILE');
      const ruta = take(u8()).toString('utf-8');
      const tam = u32(); u32();
      ficheros[ruta] = take(tam - 5);
      take(2);
    }
    if (rutaEn in ficheros) return { ficheros, count, heads };
  }
  assert.fail('EPK plano no encontrado (con ' + rutaEn + ')');
}

function parseLang(contenido) {
  const mapa = {};
  for (const lineaCruda of contenido.toString('utf-8').split('\n')) {
    const linea = lineaCruda.trim();
    if (!linea || linea.startsWith('#')) continue;
    const i = linea.indexOf('=');
    if (i < 0) continue;
    mapa[linea.slice(0, i).trim()] = linea.slice(i + 1).trim();
  }
  return mapa;
}

const CASOS = [
  {
    id: 'v1122',
    rutaEn: 'assets/minecraft/lang/en_us.lang',
    rutaEs: 'assets/minecraft/lang/es_es.lang',
    fuente: 'lang-es/v1122-es_es.lang',
    clavesEsperadas: 3869
  },
  {
    id: 'v152',
    rutaEn: 'lang/en_US.lang',
    rutaEs: 'lang/es_ES.lang',
    fuente: 'lang-es/v152-es_ES.lang',
    clavesEsperadas: 1401
  }
];

for (const caso of CASOS) {
  test(`la ${caso.id} horneada trae el español completo en su EPK (${caso.rutaEs})`, () => {
    const html = fs.readFileSync(path.join(ROOT, 'public', 'client', caso.id, 'index.html'), 'utf8');
    const { ficheros, count, heads } = ficherosDelEpkPlano(html, caso.rutaEn);
    assert.equal(count, Object.keys(ficheros).length + heads, caso.id + ': count del EPK');
    assert.ok(ficheros[caso.rutaEs], caso.id + ': falta el fichero de español en el EPK');
    const en = parseLang(ficheros[caso.rutaEn]);
    const es = parseLang(ficheros[caso.rutaEs]);
    const delDisco = parseLang(fs.readFileSync(path.join(ROOT, caso.fuente)));
    // El fichero empaquetado es el de lang-es/ (mismo contenido parseado).
    assert.deepEqual(es, delDisco, caso.id + ': el .lang del EPK no coincide con ' + caso.fuente);
    assert.equal(Object.keys(es).length, caso.clavesEsperadas, caso.id + ': nº de claves en español');
    // Ninguna clave del inglés se queda sin traducción.
    for (const clave of Object.keys(en)) {
      assert.ok(clave in es, caso.id + ': clave sin traducir: ' + clave);
    }
    // Sin '%' suelto (los placeholders %s/%d/%n$s/%% son los válidos) ni
    // valores que sean la propia clave.
    for (const [clave, valor] of Object.entries(es)) {
      assert.notEqual(valor, clave, caso.id + ': el valor es la propia clave: ' + clave);
      // Las claves de prueba de Mojang (translation.test.*) traen un '%'
      // suelto a propósito, igual que en el en_us oficial.
      if (clave.startsWith('translation.test.')) continue;
      const resto = valor.replace(/%(?:\d+\$)?[sdf%]/g, '');
      assert.ok(!resto.includes('%'), caso.id + ': % suelto en ' + clave + ': ' + valor);
    }
    assert.equal(es['language.name'], 'Español', caso.id + ': language.name');
  });
}

test('la 1.12.2 horneada arranca en español es_es (eaglercraftXOpts)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v1122', 'index.html'), 'utf8');
  assert.match(html, /eaglercraftXOpts = \{\n\s+lang: "es_es",/);
});
