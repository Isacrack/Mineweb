import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('el service worker de Pages cachea clientes y se versiona por despliegue', () => {
  const sw = leer('pages/sw.js');
  assert.ok(sw.includes('ies-clientes-__IES_CACHE_VERSION__'), 'nombre de caché con el token del commit');
  assert.ok(sw.includes('skipWaiting'), 'el SW nuevo toma el control al instante');
  assert.ok(sw.includes('/vbv-mods/'), 'también guarda los mods VBV ya descargados');
  assert.ok(sw.includes('ignoreSearch'), 'las navegaciones a cliente se guardan sin la query (?instancia=)');
  assert.ok(sw.includes("req.headers.has('range')"), 'las peticiones con Range (audio/video) van a la red');
});

test('los mods VBV son ZIP válidos con su manifiesto en la raíz', () => {
  const dir = path.join(ROOT, 'public', 'vbv-mods');
  const zips = fs.readdirSync(dir).filter((f) => f.endsWith('.zip')).sort();
  assert.ok(zips.length >= 7, `hay ejemplos oficiales y packs propios: ${zips.join(', ')}`);
  for (const archivo of zips) {
    const nombre = archivo.replace(/\.zip$/, '');
    const zip = new AdmZip(path.join(dir, archivo));
    const entradas = zip.getEntries().map((e) => e.entryName);
    const manifiesto = entradas.includes('info.json') ? 'info.json' : 'fabric.mod.json';
    assert.ok(entradas.includes(manifiesto), `${nombre} trae ${manifiesto} en la raíz`);
    const datos = JSON.parse(zip.readFile(manifiesto).toString('utf8'));
    assert.equal(datos.id, nombre, `${nombre} declara su id`);
  }
});

test('los clientes zeus versionados llevan el selector de instancia', () => {
  for (const id of ['v262', 'v263', 'v264']) {
    const html = leer(`public/client/${id}/index.html`);
    assert.ok(html.includes("get('instancia')"), `${id} lee ?instancia`);
    assert.ok(html.includes("'worlds-' + instLimpio"), `${id} separa la base de mundos por instancia`);
    assert.ok(html.includes("'resourcePacks-' + instLimpio"), `${id} separa la base de packs por instancia`);
  }
});
