import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import AdmZip from 'adm-zip';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Decodifica un PNG RGBA de 8 bits de nuestro generador (scripts/
// build-xray-pack.py escribe las filas con filtro 0) y exige alpha 0
// en todos los píxeles. Devuelve { ancho, alto }.
function pngTransparente(buf) {
  assert.equal(buf.subarray(0, 8).toString('latin1'), '\x89PNG\r\n\x1a\n', 'firma PNG');
  const ancho = buf.readUInt32BE(16);
  const alto = buf.readUInt32BE(20);
  assert.equal(buf[24], 8, 'bit depth 8');
  assert.equal(buf[25], 6, 'color type RGBA');
  const idat = [];
  let off = 8;
  while (off < buf.length) {
    const tam = buf.readUInt32BE(off);
    const tipo = buf.subarray(off + 4, off + 8).toString('latin1');
    if (tipo === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + tam));
    off += 12 + tam;
    if (tipo === 'IEND') break;
  }
  const crudo = inflateSync(Buffer.concat(idat));
  const stride = 1 + ancho * 4;
  assert.equal(crudo.length, stride * alto, 'filas completas');
  for (let y = 0; y < alto; y++) {
    const fila = y * stride;
    assert.equal(crudo[fila], 0, 'filtro 0 por fila (formato de nuestro generador)');
    for (let x = 0; x < ancho; x++) {
      assert.equal(crudo[fila + 1 + x * 4 + 3], 0, 'alpha 0 en cada píxel');
    }
  }
  return { ancho, alto };
}

test('el pack Xray trae mcmeta del cliente y rocas transparentes sin minerales', () => {
  const ruta = path.join(ROOT, 'public', 'xray-pack.zip');
  assert.ok(fs.existsSync(ruta), 'public/xray-pack.zip existe');
  const zip = new AdmZip(ruta);
  const entradas = zip.getEntries().map((e) => e.entryName);
  // pack.mcmeta con el formato que declara el cliente 26.2 ([88,0]).
  const meta = JSON.parse(zip.readFile('pack.mcmeta').toString('utf8'));
  assert.deepEqual(meta.pack.min_format, [88, 0]);
  assert.deepEqual(meta.pack.max_format, [88, 0]);
  assert.ok(String(meta.pack.description).includes('Xray'));
  // Rocas comunes: presentes y totalmente transparentes.
  for (const nombre of ['stone', 'dirt', 'deepslate', 'netherrack', 'cobblestone', 'grass_block_side']) {
    const rutaPng = `assets/minecraft/textures/block/${nombre}.png`;
    const datos = zip.readFile(rutaPng);
    assert.ok(datos, `falta ${rutaPng}`);
    const { ancho, alto } = pngTransparente(datos);
    assert.equal(ancho, 16, `${nombre} conserva su ancho`);
    assert.equal(alto, 16, `${nombre} conserva su alto`);
  }
  // Minerales y bedrock: NO incluidos (se ven con su textura normal).
  for (const nombre of ['diamond_ore', 'iron_ore', 'gold_ore', 'coal_ore', 'redstone_ore', 'lapis_ore', 'emerald_ore', 'copper_ore', 'bedrock', 'ancient_debris_side', 'ancient_debris_top', 'deepslate_diamond_ore', 'deepslate_iron_ore']) {
    assert.ok(!entradas.includes(`assets/minecraft/textures/block/${nombre}.png`), `${nombre} no debe ocultarse`);
  }
  // Todas las texturas del pack son transparentes.
  const pngs = entradas.filter((n) => n.endsWith('.png'));
  assert.ok(pngs.length >= 40, `hay ${pngs.length} texturas ocultadas`);
  for (const nombre of pngs) pngTransparente(zip.readFile(nombre));
});
