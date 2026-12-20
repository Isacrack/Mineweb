import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardarSkinEnCarpeta, pngSkinError } from '../src/skin-upload.js';

function pngMinimo(ancho, alto) {
  const buf = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buf, 0);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(ancho, 16);
  buf.writeUInt32BE(alto, 20);
  return buf;
}

test('subir skin desde el portal: guarda un PNG 64x64 como <TuNombre>.png', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ies-skin-'));
  try {
    const png = pngMinimo(64, 64);
    const r = guardarSkinEnCarpeta({
      nombreUsuario: 'Jugador1',
      pngBase64: png.toString('base64'),
      carpetaSkins: dir
    });
    assert.equal(r.ok, true);
    assert.equal(r.archivo, 'Jugador1.png');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'Jugador1.png')), png);

    // La plantilla antigua de 64x32 tambien vale.
    assert.equal(pngSkinError(pngMinimo(64, 32)), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('subir skin desde el portal: rechaza Guest_, rutas y formatos invalidos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ies-skin-'));
  try {
    const png = pngMinimo(64, 64).toString('base64');
    // Perfiles Guest_... fuera (igual que en el plugin).
    assert.equal(guardarSkinEnCarpeta({ nombreUsuario: 'Guest_1234', pngBase64: png, carpetaSkins: dir }).ok, false);
    // Nada de nombres con rutas ni cortos.
    assert.equal(guardarSkinEnCarpeta({ nombreUsuario: '../trampa', pngBase64: png, carpetaSkins: dir }).ok, false);
    assert.equal(guardarSkinEnCarpeta({ nombreUsuario: 'ab', pngBase64: png, carpetaSkins: dir }).ok, false);
    // No-PNG y PNG de otro tamano.
    assert.equal(guardarSkinEnCarpeta({
      nombreUsuario: 'Jugador1',
      pngBase64: Buffer.from('esto no es un png').toString('base64'),
      carpetaSkins: dir
    }).ok, false);
    assert.equal(guardarSkinEnCarpeta({
      nombreUsuario: 'Jugador1',
      pngBase64: pngMinimo(128, 128).toString('base64'),
      carpetaSkins: dir
    }).ok, false);
    assert.equal(fs.readdirSync(dir).length, 0, 'nada rechazado debe escribirse en disco');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
