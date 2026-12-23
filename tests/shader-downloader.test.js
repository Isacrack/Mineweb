import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buscarShaders, versionesShader, descargarShader, listarShaders, nombreSeguroShader } from '../src/shader-downloader.js';

function fetchJsonDe(datos, urls) {
  return async (url) => {
    if (urls) urls.push(String(url));
    return { ok: true, status: 200, json: async () => datos, headers: { get: () => null } };
  };
}

test('Modrinth: busca shader packs (project_type shader) y mapea los resultados', async () => {
  const urls = [];
  const buscar = await buscarShaders({
    fuente: 'modrinth',
    consulta: 'bsl',
    fetchImpl: fetchJsonDe({
      hits: [{ project_id: 's1', title: 'BSL Shaders', description: 'Bonito', downloads: 999, icon_url: 'https://cdn/i.png', versions: ['1.21.4'] }]
    }, urls)
  });
  assert.equal(buscar.length, 1);
  assert.equal(buscar[0].id, 's1');
  assert.equal(buscar[0].nombre, 'BSL Shaders');
  assert.equal(buscar[0].descargas, 999);
  assert.deepEqual(buscar[0].juegoVersiones, ['1.21.4']);
  assert.ok(urls[0].includes('project_type'), 'filtra por tipo shader: ' + urls[0]);
  assert.ok(decodeURIComponent(urls[0]).includes('project_type:shader'));
});

test('CurseForge sin clave API avisa claro y no busca', async () => {
  await assert.rejects(
    () => buscarShaders({ fuente: 'curseforge', consulta: 'bsl', apiKey: '', fetchImpl: fetchJsonDe({}) }),
    /CURSEFORGE_API_KEY/
  );
});

test('Modrinth: versiones solo ZIP descargable', async () => {
  const versiones = await versionesShader({
    fuente: 'modrinth',
    id: 's1',
    fetchImpl: fetchJsonDe([
      {
        id: 'v1', name: 'Uno', version_number: '1.0', game_versions: ['1.21.4'],
        files: [
          { filename: 'pack.txt', url: 'https://cdn/x.txt', primary: true },
          { filename: 'BSL.zip', url: 'https://cdn/bsl.zip', primary: false, size: 4096 }
        ]
      },
      { id: 'v2', name: 'Dos', version_number: '2.0', game_versions: [], files: [{ filename: 'pack.mrpack', url: 'https://cdn/p.mrpack' }] }
    ])
  });
  assert.equal(versiones.length, 1);
  assert.equal(versiones[0].versionId, 'v1');
  assert.equal(versiones[0].tam, 4096);
  assert.deepEqual(versiones[0].juegoVersiones, ['1.21.4']);
});

test('descargarShader guarda el ZIP en shaders/ y devuelve su URL del portal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ies-shader-'));
  try {
    const zip = Buffer.from([0x50, 0x4b, 3, 4, 9, 9, 9]);
    const fetchImpl = async (url) => {
      if (String(url).includes('/version/v1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'v1',
            name: 'BSL Uno',
            version_number: '1.0',
            files: [{ filename: 'BSL-Uno.zip', url: 'https://cdn.modrinth.com/bsl.zip', primary: true, size: zip.length }]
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
    const r = await descargarShader({ fuente: 'modrinth', id: 's1', versionId: 'v1', carpetaShaders: dir, fetchImpl });
    assert.equal(r.archivo, 'BSL-Uno.zip');
    assert.equal(r.url, '/shaders/BSL-Uno.zip');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'BSL-Uno.zip')), zip);
    assert.equal(listarShaders(dir).length, 1);
    assert.equal(listarShaders(path.join(dir, 'nope')).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('nombreSeguroShader: sin rutas ni caracteres raros', () => {
  assert.equal(nombreSeguroShader('../../evil.zip', 's', 'v'), 'evil.zip');
  assert.match(nombreSeguroShader('sin extension', 's1', 'v2'), /^shader-s1-v2\.zip$/);
});
