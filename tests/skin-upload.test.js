import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardarSkinEnCarpeta, guardarEnlaceSkin, pngSkinError } from '../src/skin-upload.js';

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

test('enlace de skin sin plugin: guarda, recuerda por nombre en minuscula y borra con URL vacia', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ies-enlace-'));
  const archivo = path.join(dir, 'sub', 'skins-enlace.json');
  try {
    const r1 = guardarEnlaceSkin({ nombreUsuario: 'Jugador1', url: 'https://ejemplo.com/pepe.png', archivoEnlaces: archivo });
    assert.equal(r1.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(archivo, 'utf8')), { jugador1: 'https://ejemplo.com/pepe.png' });

    // Conserva declaraciones previas de otros jugadores.
    const r2 = guardarEnlaceSkin({ nombreUsuario: 'Maria_2', url: 'http://192.168.1.50:3000/mi.png', archivoEnlaces: archivo });
    assert.equal(r2.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(archivo, 'utf8')).maria_2, 'http://192.168.1.50:3000/mi.png');

    // URL vacia = quitar solo la suya.
    const r3 = guardarEnlaceSkin({ nombreUsuario: 'Jugador1', url: '', archivoEnlaces: archivo });
    assert.equal(r3.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(archivo, 'utf8')), { maria_2: 'http://192.168.1.50:3000/mi.png' });

    // Rechazos: Guest_, URL mala y nombre malo no tocan el archivo.
    assert.equal(guardarEnlaceSkin({ nombreUsuario: 'Guest_123', url: 'https://e.com/a.png', archivoEnlaces: archivo }).ok, false);
    assert.equal(guardarEnlaceSkin({ nombreUsuario: 'Jugador1', url: 'pepe.png', archivoEnlaces: archivo }).ok, false);
    assert.equal(guardarEnlaceSkin({ nombreUsuario: 'yo', url: 'https://e.com/a.png', archivoEnlaces: archivo }).ok, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(archivo, 'utf8')), { maria_2: 'http://192.168.1.50:3000/mi.png' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
