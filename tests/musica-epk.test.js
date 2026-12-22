import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public', 'client', 'v262');
const EPKS = ['music.epk', 'music2.epk', 'music3.epk', 'music4.epk'];

// CRC32 (tabla) para verificar los FILE del EPK.
const TABLA = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Lector mínimo de EPK v2: cabecera EAGPKG + registros gzip (comp 'G').
// Devuelve las rutas FILE del stream interno verificando sus CRC.
function rutasDeEpkV2(ruta) {
  const data = fs.readFileSync(ruta);
  assert.equal(data.subarray(0, 8).toString('ascii'), 'EAGPKG$$', ruta);
  let off = 8;
  const u8 = () => data[off++];
  const u16 = () => { const v = data.readUInt16BE(off); off += 2; return v; };
  const u32 = () => { const v = data.readUInt32BE(off); off += 4; return v; };
  const vlen = u8(); off += vlen; // versión
  const nlen = u8(); off += nlen; // nombre
  const clen = u16(); off += clen; // comentario
  off += 8; // timestamp
  const count = u32();
  assert.equal(String.fromCharCode(u8()), 'G', ruta + ': comp debe ser G (gzip)');
  assert.equal(data.subarray(data.length - 8).toString('ascii'), ':::YEE:>', ruta + ': trailer');
  const inner = zlib.gunzipSync(data.subarray(off, data.length - 8));
  let o = 0;
  const rutas = [];
  const metas = [];
  let registros = 0;
  for (;;) {
    const tag = inner.subarray(o, o + 4).toString('ascii');
    o += 4;
    if (tag === 'END$') break;
    if (tag === 'HEAD') {
      o += 1 + inner[o] + 4;
      o += inner.readUInt32BE(o - 4) + 1;
    } else if (tag === 'FILE') {
      const plen = inner[o++];
      const rutaF = inner.subarray(o, o + plen).toString('utf-8');
      o += plen;
      const tam = inner.readUInt32BE(o); o += 4;
      const crc = inner.readUInt32BE(o); o += 4;
      const contenido = inner.subarray(o, o + tam - 5);
      assert.equal(crc32(contenido), crc, rutaF + ': CRC');
      if (rutaF === 'pack.mcmeta') {
        metas.push(JSON.parse(contenido.toString('utf-8')));
      } else {
        assert.equal(contenido.subarray(0, 4).toString('ascii'), 'OggS', rutaF + ': debe ser Ogg');
        rutas.push(rutaF);
      }
      o += tam - 5;
      assert.equal(inner.subarray(o, o + 2).toString('ascii'), ':>');
      o += 2;
    } else {
      assert.fail(ruta + ': registro desconocido ' + tag);
    }
    registros++;
  }
  assert.equal(o, inner.length, ruta + ': sobran bytes en el stream');
  assert.equal(count, registros, ruta + ': count de cabecera');
  return { rutas, metas };
}

test('la música oficial viene en music.epk/music2.epk/music3.epk/music4.epk junto al cliente', () => {
  const todas = [];
  for (const nombre of EPKS) {
    const ruta = path.join(DIR, nombre);
    assert.ok(fs.existsSync(ruta), 'falta ' + nombre + ' (python3 scripts/build-musica.py)');
    assert.ok(fs.statSync(ruta).size < 100_000_000, nombre + ' debe caber en el limite de GitHub');
    const leido = rutasDeEpkV2(ruta);
    // Cada EPK lleva su pack.mcmeta con formato declarado: sin el, el juego
    // se queja de «missing mandatory fields» y lo trata como pack de reserva.
    assert.equal(leido.metas.length, 1, nombre + ': un pack.mcmeta propio');
    assert.deepEqual(leido.metas[0].pack.min_format, [88, 0], nombre + ': min_format');
    assert.deepEqual(leido.metas[0].pack.max_format, [88, 0], nombre + ': max_format');
    // El juego fusiona los EPK en un solo pack vanilla y el pack.mcmeta
    // efectivo puede salir de este EPK: sin la sección language completa,
    // Options -> Language se queda sin idiomas aunque assets.epk la traiga
    // (pasó de verdad: los idiomas «no aparecían»).
    assert.deepEqual(
      Object.keys(leido.metas[0].language || {}).sort(),
      ['ca_es', 'de_de', 'en_us', 'es_es', 'fr_fr', 'it_it', 'ja_jp', 'ko_kr', 'pt_br', 'ru_ru', 'zh_cn'],
      nombre + ': pack.mcmeta debe registrar los 11 idiomas');
    todas.push(...leido.rutas);
  }
  assert.equal(new Set(todas).size, todas.length, 'sin rutas duplicadas entre EPKs');
  assert.equal(todas.length, 92, 'los 92 .ogg que pide sounds.json');
  for (const r of todas) {
    assert.match(r, /^assets\/minecraft\/sounds\/(music|records)\/.+\.ogg$/, r);
  }
  // Muestras: menú, juego, créditos y el disco más nuevo.
  for (const esperada of [
    'assets/minecraft/sounds/music/menu/beginning_2.ogg',
    'assets/minecraft/sounds/music/game/ebb.ogg',
    'assets/minecraft/sounds/music/game/end/alpha.ogg',
    'assets/minecraft/sounds/records/cat.ogg',
    'assets/minecraft/sounds/records/bounce.ogg',
  ]) {
    assert.ok(todas.includes(esperada), 'falta ' + esperada);
  }
  // El primer EPK trae SOLO los archivos de music.menu (4 de menu y 5 del
  // juego que el evento menu tambien usa): es el que va en primer plano
  // para que el menu suene al arrancar sin esperar la descarga completa.
  const delPrimero = rutasDeEpkV2(path.join(DIR, 'music.epk')).rutas;
  assert.equal(delPrimero.length, 9, 'music.epk: solo los 9 de music.menu');
  assert.ok(delPrimero.some((r) => r.includes('/music/menu/')), 'music.epk debe traer el menú');
  assert.ok(fs.statSync(path.join(DIR, 'music.epk')).size < 35_000_000, 'music.epk debe ser ligero (primer plano)');
  // Y el cliente horneado los pide en assetsURI: el primero en primer
  // plano (sin background) y el resto en segundo plano.
  const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
  for (const nombre of EPKS) {
    assert.ok(html.includes(`url: "${nombre}"`), nombre + ' en assetsURI');
  }
  assert.match(html, /\{ url: "music\.epk", path: "" \}/, 'music.epk en primer plano');
  assert.ok(!html.includes('{ url: "music.epk", path: "", background: true }'), 'music.epk no debe ir en segundo plano');
  assert.match(html, /\{ url: "music4\.epk", path: "", background: true \}/, 'music4.epk en segundo plano');
});
