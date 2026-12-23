import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buscarPacks, versionesPack, descargarPack, listarPacks, nombreSeguroPack, esVersionJuegoCompatible, versionCompatibleConObjetivo, normalizarVersionObjetivo } from '../src/pack-downloader.js';

function fetchJsonDe(datos) {
  return async () => ({ ok: true, status: 200, json: async () => datos, headers: { get: () => null } });
}

test('Modrinth: busca packs y mapea los resultados', async () => {
  const buscar = await buscarPacks({
    fuente: 'modrinth',
    consulta: 'faithful',
    fetchImpl: fetchJsonDe({
      hits: [{ project_id: 'p1', title: 'Faithful 32x', description: 'Clásico', downloads: 1234, icon_url: 'https://cdn/i.png', versions: ['1.21.11', '26.2'] }]
    })
  });
  assert.equal(buscar.length, 1);
  assert.equal(buscar[0].id, 'p1');
  assert.equal(buscar[0].nombre, 'Faithful 32x');
  assert.equal(buscar[0].descargas, 1234);
  assert.deepEqual(buscar[0].juegoVersiones, ['1.21.11', '26.2']);
  assert.equal(buscar[0].compatible26, true);
});

test('compatibilidad 26.2: exacta y de la misma serie; el resto no', () => {
  assert.equal(esVersionJuegoCompatible('26.2'), true);
  assert.equal(esVersionJuegoCompatible('26.2.1'), true);
  assert.equal(esVersionJuegoCompatible('26.2-snapshot-1'), true);
  assert.equal(esVersionJuegoCompatible('26.1'), false);
  assert.equal(esVersionJuegoCompatible('1.21.11'), false);
  assert.equal(versionCompatibleConObjetivo(['1.21.11', '26.2']), true);
  assert.equal(versionCompatibleConObjetivo([]), false);
  assert.equal(versionCompatibleConObjetivo(null), false);
});

test('versionObjetivo: la compatibilidad se marca contra la versión pedida (26.3/26.4)', async () => {
  const buscar = await buscarPacks({
    fuente: 'modrinth',
    consulta: 'borders',
    versionObjetivo: '26.4',
    fetchImpl: fetchJsonDe({
      hits: [{ project_id: 'p9', title: 'Borders', versions: ['26.2', '1.21.4'] }]
    })
  });
  assert.equal(buscar[0].compatible26, false, 'para la 26.4, un pack solo-26.2 no es compatible');
  const versiones = await versionesPack({
    fuente: 'modrinth',
    id: 'p9',
    versionObjetivo: '26.3',
    fetchImpl: fetchJsonDe([{
      id: 'v9', name: 'Nueve', version_number: '9.0', game_versions: ['26.3'],
      files: [{ filename: 'p.zip', url: 'https://cdn/p.zip', primary: true, size: 10 }]
    }])
  });
  assert.equal(versiones[0].compatible26, true);
  assert.equal(versionCompatibleConObjetivo(['26.4'], '26.4'), true);
  assert.equal(versionCompatibleConObjetivo(['26.4'], '26.2'), false);
  assert.equal(normalizarVersionObjetivo(' 26.4 '), '26.4');
  assert.equal(normalizarVersionObjetivo('basura'), '26.2', 'objetivo inválido cae a 26.2');
  assert.equal(normalizarVersionObjetivo(undefined), '26.2');
});

test('CurseForge sin clave API avisa claro y no busca', async () => {
  await assert.rejects(
    () => buscarPacks({ fuente: 'curseforge', consulta: 'faithful', apiKey: '', fetchImpl: fetchJsonDe({}) }),
    /CURSEFORGE_API_KEY/
  );
});

test('Modrinth: versiones solo ZIP descargable', async () => {
  const versiones = await versionesPack({
    fuente: 'modrinth',
    id: 'p1',
    fetchImpl: fetchJsonDe([
      {
        id: 'v1', name: 'Uno', version_number: '1.0', game_versions: ['1.8.9'],
        files: [
          { filename: 'pack.txt', url: 'https://cdn/x.txt', primary: true },
          { filename: 'pack.zip', url: 'https://cdn/pack.zip', primary: false, size: 2048 }
        ]
      },
      { id: 'v2', name: 'Dos', version_number: '2.0', game_versions: [], files: [{ filename: 'pack.mrpack', url: 'https://cdn/p.mrpack' }] }
    ])
  });
  assert.equal(versiones.length, 1);
  assert.equal(versiones[0].versionId, 'v1');
  assert.equal(versiones[0].tam, 2048);
  assert.deepEqual(versiones[0].juegoVersiones, ['1.8.9']);
  assert.equal(versiones[0].compatible26, false);
});

test('descargarPack guarda el ZIP en packs/ y devuelve su URL del portal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ies-pack-'));
  try {
    const zip = Buffer.from([0x50, 0x4b, 3, 4, 9, 9, 9]);
    const fetchImpl = async (url) => {
      if (String(url).includes('/version/v1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'v1',
            name: 'Pack Uno',
            version_number: '1.0',
            files: [{ filename: 'PackUno.zip', url: 'https://cdn.modrinth.com/PackUno.zip', primary: true, size: zip.length }]
          }),
          headers: { get: () => null }
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => String(zip.length) },
        arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length)
      };
    };
    const r = await descargarPack({ fuente: 'modrinth', id: 'p1', versionId: 'v1', carpetaPacks: dir, fetchImpl });
    assert.equal(r.archivo, 'PackUno.zip');
    assert.equal(r.url, '/packs/PackUno.zip');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'PackUno.zip')), zip);
    assert.equal(listarPacks(dir).length, 1);
    assert.equal(listarPacks(path.join(dir, 'nope')).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('nombreSeguroPack: sin rutas ni caracteres raros', () => {
  assert.equal(nombreSeguroPack('../../evil.zip', 'p', 'v'), 'evil.zip');
  assert.match(nombreSeguroPack('sin extension', 'p1', 'v2'), /^pack-p1-v2\.zip$/);
});
