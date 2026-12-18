#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { ROOT_DIR } from '../src/config.js';

export const DEFAULT_CLIENT_DEST = join(ROOT_DIR, 'public', 'client', 'index.html');

/**
 * Descarga el cliente aportado por el operador a public/client/index.html.
 * El cliente NO se versiona en git (tamaño y licencias): cada despliegue
 * lo descarga una vez y verifica el SHA-256 si lo proporciona.
 */
export async function downloadClient({ url, sha256 = null, dest = DEFAULT_CLIENT_DEST, fetchImpl = globalThis.fetch, logger = console } = {}) {
  if (!url) throw new Error('Falta la URL del cliente (--url o CLIENT_URL)');
  const parsed = new URL(url);
  const isLocalhost = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalhost && parsed.protocol !== 'file:') {
    throw new Error(`URL no permitida (usa https://): ${url}`);
  }

  mkdirSync(dirname(dest), { recursive: true });
  const tempPath = `${dest}.tmp-${randomUUID()}`;
  const hash = createHash('sha256');
  let size = 0;
  try {
    if (parsed.protocol === 'file:') {
      const { readFileSync } = await import('node:fs');
      const data = readFileSync(fileURLToPath(parsed));
      hash.update(data);
      size = data.length;
      writeFileSync(tempPath, data);
    } else {
      const response = await fetchImpl(url, { redirect: 'follow' });
      if (!response.ok) throw new Error(`Descarga fallida (${response.status}) para ${url}`);
      const chunks = [];
      for await (const chunk of response.body) {
        const buffer = Buffer.from(chunk);
        hash.update(buffer);
        size += buffer.length;
        chunks.push(buffer);
      }
      writeFileSync(tempPath, Buffer.concat(chunks));
    }
    const actual = hash.digest('hex');
    if (sha256 && sha256.toLowerCase() !== actual) {
      throw new Error(`SHA-256 no coincide: esperado ${sha256.toLowerCase()}, obtenido ${actual}`);
    }
    renameSync(tempPath, dest);
    if (!sha256) {
      logger.warn?.(`OJO: no se indicó SHA-256 (CLIENT_SHA256). SHA-256 obtenido: ${actual}`);
      logger.warn?.('Apúntalo y verifícalo en futuros despliegues.');
    }
    return { dest, size, sha256: actual, verified: Boolean(sha256) };
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

export function parseArgs(argv) {
  const opts = { url: process.env.CLIENT_URL ?? null, sha256: process.env.CLIENT_SHA256 ?? null, dest: DEFAULT_CLIENT_DEST };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--url') opts.url = argv[++i];
    else if (argv[i] === '--sha256') opts.sha256 = argv[++i];
    else if (argv[i] === '--dest') opts.dest = resolve(argv[++i]);
  }
  return opts;
}

export async function runCli(argv = process.argv.slice(2), io = console) {
  const opts = parseArgs(argv);
  if (!opts.url) {
    io.log([
      'No se indicó URL del cliente.',
      '',
      'Uso:',
      '  npm run download:client -- --url https://TU-ORIGEN-DE-CONFIANZA/cliente.html --sha256 <hash>',
      '',
      'El cliente EaglercraftX no se incluye en este repositorio (licencias y tamaño).',
      'Descárgalo una vez desde una fuente en la que confíes, verifica su SHA-256 y',
      'colócalo en public/client/index.html. Consulta README-CLIENT.txt.',
    ].join('\n'));
    return 2;
  }
  const result = await downloadClient({ ...opts, logger: io });
  io.log(`Cliente guardado en ${result.dest} (${result.size} bytes, sha256=${result.sha256}, verificado=${result.verified}).`);
  return 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli().then((code) => process.exit(code)).catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}
