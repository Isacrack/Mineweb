#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { mkdirSync, renameSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { ROOT_DIR } from '../src/config.js';

export const DEFAULT_CLIENT_DEST = join(ROOT_DIR, 'public', 'client', 'index.html');
export const DEFAULT_CLIENT_DIR = join(ROOT_DIR, 'public', 'client');

/**
 * Presets oficiales del cliente ORIGINAL de EaglercraftX 1.8.8 (lax1dude),
 * el mismo tipo de build que sirve Quenq (WASM-GC / JS). Enlaces publicados
 * en https://eaglercraft.com/downloads (consultado 2026-12-18).
 *
 * No se fijan SHA-256 aquí a propósito: el CDN rota los nombres de objeto
 * entre builds. El script imprime siempre el SHA-256 obtenido del ZIP para
 * que puedas fijarlo tú (`--sha256`) tras verificarlo en futuros despliegues.
 * Si el proyecto publica un hash en su página de descargas, compáralo antes
 * de abrir el cliente; un hash solo identifica bytes, no garantiza seguridad.
 */
export const CLIENT_PRESETS = {
  wasm: {
    label: 'EaglercraftX 1.8.8 WASM-GC (original, alto rendimiento)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.8.8-wasm/1.8.8-wasm-4f737b4a.zip',
    sha256: null,
  },
  js: {
    label: 'EaglercraftX 1.8.8 JS (original, compatibilidad)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.8.8/1.8.8-b22437bf.zip',
    sha256: null,
  },
  v262: {
    // El cliente que SÍ funciona en el campus (IES Craft, HTML 1.8.8 dentro de
    // ies-craft.zip en la raíz del repo) servido en la pestaña 26.2. Sustituye
    // al preset anterior del zeus oficial: ese ZIP pesaba ~57 MB (no cabe en
    // la subida web de GitHub) y no conectaba con nuestros mundos.
    label: 'IES Craft (el que funciona; HTML dentro de ies-craft.zip)',
    url: './ies-craft.zip',
    sha256: '08753e9aa94cdfbd369b72a5c28013b717023dd2ce7c3981f056a6ddbb55a344',
    entry: 'ies-craft/public/client/index.html',
  },
};

const MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 200 * 1024 * 1024;

async function fetchBytes(url, fetchImpl) {
  const parsed = new URL(url);
  if (parsed.protocol === 'file:') {
    const path = fileURLToPath(parsed);
    if (!existsSync(path)) {
      throw new Error(`No se encuentra el archivo local: ${path}. Si esperabas el ZIP del repo (p. ej. ies-craft.zip), descarga la carpeta main fresca de GitHub o pasa --url con la URL completa.`);
    }
    return readFileSync(path);
  }
  const response = await fetchImpl(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Descarga fallida (${response.status}) para ${url}`);
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    const buffer = Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_DOWNLOAD_BYTES) throw new Error(`Descarga demasiado grande (> ${MAX_DOWNLOAD_BYTES} bytes): ${url}`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Lector ZIP mínimo (stored/deflate, sin ZIP64 ni cifrado) para extraer el
 * único HTML de los ZIP oficiales offline. Devuelve { name, data }.
 * No escribe nada en disco: ningún nombre del ZIP se usa como ruta destino
 * (el HTML siempre acaba en <variant>/index.html), así que no hay traversal.
 */
export function extractZipHtml(zipBuffer, { maxExtractedBytes = MAX_EXTRACTED_BYTES, entryName = null } = {}) {
  if (entryName && !/\.html?$/i.test(entryName)) {
    throw new Error(`La entrada a extraer (--entry) debe ser un HTML: ${entryName}`);
  }
  const buf = Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer);
  // Localizar el End Of Central Directory escaneando desde el final.
  let eocd = -1;
  const minPos = Math.max(0, buf.length - (65535 + 22));
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP inválido: no se encuentra el directorio central');
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);

  const htmlEntries = [];
  for (let n = 0; n < count; n++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('ZIP inválido: cabecera de entrada corrupta');
    }
    const flags = buf.readUInt16LE(offset + 8);
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    offset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    // Con --entry se extrae SOLO esa entrada (ZIPs de proyecto con varios HTML,
    // p. ej. ies-craft.zip → ies-craft/public/client/index.html). El nombre
    // jamás se usa como ruta en disco, solo para elegir dentro del ZIP.
    if (entryName ? name !== entryName : !/\.html?$/i.test(name)) continue;
    if (flags & 0x1) throw new Error(`ZIP cifrado no soportado: ${name}`);
    if (uncompressedSize > maxExtractedBytes) throw new Error(`HTML demasiado grande en el ZIP: ${name}`);

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`ZIP inválido: cabecera local no encontrada para ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) {
      data = Buffer.from(compressed);
    } else if (method === 8) {
      try {
        data = inflateRawSync(compressed, { maxOutputLength: maxExtractedBytes });
      } catch {
        throw new Error(`ZIP inválido: no se pudo descomprimir ${name}`);
      }
    } else {
      throw new Error(`Método ZIP no soportado (${method}) en ${name}`);
    }
    htmlEntries.push({ name, data });
  }

  if (htmlEntries.length !== 1) {
    if (entryName && htmlEntries.length === 0) {
      throw new Error(`No se encuentra la entrada ${entryName} en el ZIP`);
    }
    throw new Error(
      `Se esperaba exactamente 1 archivo HTML en el ZIP y hay ${htmlEntries.length}` +
      (htmlEntries.length ? `: ${htmlEntries.map((e) => e.name).join(', ')}` : ''),
    );
  }
  return htmlEntries[0];
}

function assertAllowedUrl(url) {
  const parsed = new URL(url);
  const isLocalhost = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalhost && parsed.protocol !== 'file:') {
    throw new Error(`URL no permitida (usa https://): ${url}`);
  }
  return parsed;
}

function writeFileAtomic(dest, data) {
  mkdirSync(dirname(dest), { recursive: true });
  const tempPath = `${dest}.tmp-${randomUUID()}`;
  try {
    writeFileSync(tempPath, data);
    renameSync(tempPath, dest);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

/**
 * Descarga el cliente del operador:
 * - Preset o URL .zip  → extrae el HTML original a public/client/<wasm|js>/index.html
 * - URL .html (custom) → lo guarda tal cual en dest (defecto public/client/index.html)
 *
 * El cliente NO se versiona en git (tamaño y licencias): cada despliegue lo
 * descarga una vez desde la fuente indicada y verifica SHA-256 si se fija.
 */
export async function downloadClient({
  url = null,
  sha256 = null,
  dest = DEFAULT_CLIENT_DEST,
  outDir = DEFAULT_CLIENT_DIR,
  variant = null,
  entry = null,
  preset = null,
  fetchImpl = globalThis.fetch,
  logger = console,
} = {}) {
  let presetDef = null;
  if (preset) {
    const key = String(preset).toLowerCase();
    presetDef = CLIENT_PRESETS[key];
    if (!presetDef) throw new Error(`Preset desconocido: ${preset}. Disponibles: ${Object.keys(CLIENT_PRESETS).join(', ')}`);
    url = url ?? presetDef.url;
    sha256 = sha256 ?? presetDef.sha256;
    variant = variant ?? key;
    entry = entry ?? presetDef.entry ?? null;
  }
  if (!url) throw new Error('Falta la URL del cliente (--url, --preset wasm|js o CLIENT_URL)');
  // Ruta local (con o sin esquema file:) → URL file: absoluta. Así vale el ZIP
  // subido a la raíz del repo tal cual: --url ./1.8.8-b22437bf.zip
  if (url && !/^https?:\/\//i.test(url)) {
    const local = String(url).replace(/^file:\/\//i, '').replace(/^file:/i, '');
    url = pathToFileURL(resolve(local)).href;
  }
  const parsed = assertAllowedUrl(url);

  const bytes = await fetchBytes(url, fetchImpl);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (sha256 && sha256.toLowerCase() !== actual) {
    throw new Error(`SHA-256 no coincide: esperado ${sha256.toLowerCase()}, obtenido ${actual}`);
  }
  if (!sha256) {
    logger.warn?.(`OJO: sin SHA-256 fijado. SHA-256 del artefacto descargado: ${actual}`);
    logger.warn?.('Guárdalo: en el próximo despliegue pásalo con --sha256 para verificar que es el mismo archivo.');
  }

  const looksZip = Boolean(presetDef) || /\.zip$/i.test(parsed.pathname) || (bytes[0] === 0x50 && bytes[1] === 0x4b);
  if (looksZip) {
    const resolvedVariant = variant
      || (/wasm/i.test(url) ? 'wasm' : (/(26\.2|v262)/i.test(url) ? 'v262' : 'js'));
    if (!['wasm', 'js', 'v262'].includes(resolvedVariant)) {
      throw new Error(`Variante no válida: ${resolvedVariant} (usa wasm, js o v262)`);
    }
    const { name, data } = extractZipHtml(bytes, { entryName: entry });
    const target = join(outDir, resolvedVariant, 'index.html');
    writeFileAtomic(target, data);
    return {
      dest: target,
      size: data.length,
      zipSize: bytes.length,
      sha256: actual,
      verified: Boolean(sha256),
      variant: resolvedVariant,
      entry: name,
      preset: preset ? String(preset).toLowerCase() : null,
    };
  }

  writeFileAtomic(dest, bytes);
  return { dest, size: bytes.length, sha256: actual, verified: Boolean(sha256), variant: null, entry: null, preset: null };
}

export function parseArgs(argv) {
  const opts = {
    url: process.env.CLIENT_URL ?? null,
    sha256: process.env.CLIENT_SHA256 ?? null,
    preset: process.env.CLIENT_PRESET ?? null,
    variant: null,
    outDir: DEFAULT_CLIENT_DIR,
    dest: DEFAULT_CLIENT_DEST,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--url') opts.url = argv[++i];
    else if (argv[i] === '--sha256') opts.sha256 = argv[++i];
    else if (argv[i] === '--dest') opts.dest = resolve(argv[++i]);
    else if (argv[i] === '--preset') opts.preset = argv[++i];
    else if (argv[i] === '--variant') opts.variant = argv[++i];
    else if (argv[i] === '--entry') opts.entry = argv[++i];
    else if (argv[i] === '--out-dir') opts.outDir = resolve(argv[++i]);
    else if (argv[i] === '--wasm') opts.preset = 'wasm';
    else if (argv[i] === '--js') opts.preset = 'js';
  }
  if (opts.preset) opts.preset = String(opts.preset).toLowerCase();
  return opts;
}

export async function runCli(argv = process.argv.slice(2), io = console) {
  const opts = parseArgs(argv);
  if (!opts.url && !opts.preset) {
    io.log([
      'Cliente ORIGINAL de Eaglercraft (el de Quenq), desde el CDN oficial:',
      '  npm run download:client -- --preset wasm   # 1.8.8 WASM-GC, alto rendimiento (recomendado)',
      '  npm run download:client -- --preset js      # 1.8.8 JS, compatibilidad',
      '  npm run download:client -- --preset v262    # 26.2: IES Craft (ies-craft.zip del repo)',
      '',
      'O con tu propia URL o ruta local (HTML suelto o ZIP con un único HTML):',
      '  npm run download:client -- --url ./1.8.8-b22437bf.zip --variant js',
      '  npm run download:client -- --url https://TU-ORIGEN/cliente.html --sha256 <hash>',
      '',
      'El cliente no se incluye en este repositorio (licencias y tamaño): se descarga',
      'una vez en tu PC/servidor a public/client/{wasm,js,v262}/ y queda fuera de git.',
      'Enlaces oficiales: https://eaglercraft.com/downloads — consulta README-CLIENT.txt.',
    ].join('\n'));
    return 2;
  }
  const result = await downloadClient({ ...opts, logger: io });
  if (result.variant) {
    io.log(`Cliente ${result.variant} guardado en ${result.dest} (entrada ZIP: ${result.entry}, ${result.size} bytes HTML, ZIP ${result.zipSize} bytes, sha256=${result.sha256}, verificado=${result.verified}).`);
  } else {
    io.log(`Cliente guardado en ${result.dest} (${result.size} bytes, sha256=${result.sha256}, verificado=${result.verified}).`);
  }
  io.log('Reinicia el portal (npm start): /play cargará el cliente original según el modo WASM/JS elegido.');
  return 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli().then((code) => process.exit(code)).catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}
