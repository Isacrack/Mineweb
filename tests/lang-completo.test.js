import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Extrae los lang empaquetados (es_es y en_us) del cliente horneado.
function leerLangsDelCliente() {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v262', 'index.html'), 'utf8');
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
  assert.ok(Object.keys(mc).length >= 8000, 'minecraft debe traer el español completo (8728 claves)');
  // Las dos claves reportadas por el jugador: que nunca vuelvan a salir crudas.
  assert.match(mc['options.accessibility'], /accesibilidad/);
  assert.match(mc['options.languageAccuracyWarning'], /traducciones/);
});
