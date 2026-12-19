#!/usr/bin/env node
// Descarga/instala un cliente oficial de eaglercraft.com/downloads con Node.
//
//   node scripts/download-client.js [--variant v188|v262] [--zip RUTA] [--sha256 HASH]
//
// v188: EaglercraftX 1.8.8 JS con los gateways del centro (hash fijado; se
//       prepara con scripts/prepare_client.py, que busca python3/python/py).
// v262: Eaglercraft 26.2 (zeus, ~57 MB), tal cual, sin Python. Su SHA-256 se
//       imprime; exige el tuyo con --sha256 o la variable EAGLER_262_SHA256.
// --zip instala desde un ZIP ya descargado (si el centro bloquea el CDN).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const VARIANTS = {
  v188: {
    label: 'EaglercraftX 1.8.8 (JS)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.8.8/1.8.8-b22437bf.zip',
    pinnedSha256: 'b22437bf55e714ee05035afe052d867b65451fa8b5e84385364e37d7bffb6cf5',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'index.html'),
    prepare: true
  },
  v262: {
    label: 'Eaglercraft 26.2 (zeus)',
    url: 'https://cdn.eaglercraft.net/objects/dl/26.2/eaglercraft-26.2-fc4acefb.zip',
    pinnedSha256: null,
    envSha256: 'EAGLER_262_SHA256',
    output: path.join(ROOT, 'public', 'client', 'v262', 'index.html'),
    prepare: false
  }
};

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function expectedSha256(variant, { cliSha256 = null, env = process.env } = {}) {
  const fromCli = typeof cliSha256 === 'string' ? cliSha256.trim().toLowerCase() : '';
  if (fromCli) return fromCli;
  if (variant.pinnedSha256) return variant.pinnedSha256;
  if (variant.envSha256) return (env[variant.envSha256] || '').trim().toLowerCase() || null;
  return null;
}

export function extractSingleHtml(zipBuffer) {
  const zip = new AdmZip(zipBuffer);
  const htmlEntries = zip.getEntries().filter((entry) => entry.entryName.toLowerCase().endsWith('.html'));
  if (htmlEntries.length !== 1) {
    throw new Error(`Se esperaba un HTML y se encontraron ${htmlEntries.length}.`);
  }
  return htmlEntries[0].getData();
}

function parseArgs(argv) {
  const args = { variant: 'v188', zip: null, sha256: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--variant') args.variant = argv[++i];
    else if (arg === '--zip') args.zip = argv[++i];
    else if (arg === '--sha256') args.sha256 = argv[++i];
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`Argumento no reconocido: ${arg}`);
  }
  if (!VARIANTS[args.variant]) throw new Error(`Variante no válida: ${args.variant} (usa v188 o v262).`);
  return args;
}

async function fetchPayload(variant, zipPath) {
  if (zipPath) return fs.readFileSync(zipPath);
  const response = await fetch(variant.url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://eaglercraft.com/downloads' },
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(180000) : undefined
  });
  if (!response.ok) throw new Error(`La descarga respondió HTTP ${response.status}. Prueba --zip con el archivo descargado a mano.`);
  return Buffer.from(await response.arrayBuffer());
}

// La 1.8.8 necesita prepare_client.py. En Windows no existe `python3`:
// se intenta PYTHON, python3, python y el lanzador `py -3`, en ese orden.
function runPrepare(sourcePath, outputPath) {
  const script = path.join(ROOT, 'scripts', 'prepare_client.py');
  const candidates = [];
  if (process.env.PYTHON) candidates.push([process.env.PYTHON, []]);
  candidates.push(['python3', []], ['python', []], ['py', ['-3']]);
  for (const [command, prefix] of candidates) {
    const result = spawnSync(command, [...prefix, script, sourcePath, outputPath], { stdio: 'inherit' });
    if (result.error?.code === 'ENOENT') continue;
    if (result.status === 0) return true;
    throw new Error(`prepare_client.py falló con ${command} (código ${result.status}).`);
  }
  throw new Error(
    'No se encontró Python 3 (python3/python/py) para preparar la 1.8.8. '
    + 'Instala Python 3 y repite el comando. (La 26.2 no lo necesita.)'
  );
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log('Uso: node scripts/download-client.js [--variant v188|v262] [--zip RUTA] [--sha256 HASH]');
    return;
  }
  const variant = VARIANTS[args.variant];
  const payload = await fetchPayload(variant, args.zip);
  const digest = sha256Hex(payload);
  const expected = expectedSha256(variant, { cliSha256: args.sha256 });
  if (expected && digest !== expected) {
    throw new Error(`Hash inesperado: ${digest} (esperado ${expected}). No se instala el archivo.`);
  }
  if (!variant.pinnedSha256 && !args.sha256) {
    console.log(`SHA-256 del ZIP: ${digest}`);
    console.log('Guárdalo: EAGLER_262_SHA256=<hash> o --sha256 <hash> para exigirlo la próxima vez.');
  }

  const html = extractSingleHtml(payload);
  const output = variant.output;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  if (variant.prepare) {
    const source = path.join(path.dirname(output), 'source.html');
    fs.writeFileSync(source, html);
    try {
      runPrepare(source, output);
    } finally {
      fs.rmSync(source, { force: true });
    }
  } else {
    fs.writeFileSync(output, html);
  }
  console.log(`${variant.label} instalado en ${output} (${html.length.toLocaleString('es-ES')} bytes).`);
  console.log('Reinicia el portal (npm start) para que el cliente quede activo.');
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1])
      && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
})();

if (isMain) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}
