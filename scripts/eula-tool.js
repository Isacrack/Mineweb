#!/usr/bin/env node
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export class EulaFileError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EulaFileError';
  }
}

function swap16(buffer) {
  const copy = Buffer.from(buffer);
  copy.swap16();
  return copy;
}

export function decodeEulaBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new EulaFileError('Contenido EULA no válido.');
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return swap16(buffer.subarray(2)).toString('utf16le');
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }

  // Algunos editores guardan UTF-16 sin BOM. Detectamos el patrón de bytes NUL.
  const sample = buffer.subarray(0, Math.min(buffer.length, 512));
  let evenNulls = 0;
  let oddNulls = 0;
  for (let index = 0; index < sample.length; index += 1) {
    if (sample[index] === 0) {
      if (index % 2 === 0) evenNulls += 1;
      else oddNulls += 1;
    }
  }
  if (sample.length >= 8 && oddNulls >= 4 && oddNulls > evenNulls * 2) {
    return buffer.toString('utf16le');
  }
  if (sample.length >= 8 && evenNulls >= 4 && evenNulls > oddNulls * 2) {
    return swap16(buffer).toString('utf16le');
  }
  return buffer.toString('utf8');
}

export function parseEulaText(text) {
  if (typeof text !== 'string') throw new EulaFileError('Contenido EULA no válido.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const assignments = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const flexible = line.match(/^eula\s*=\s*(true|false)$/i);
    if (flexible) {
      assignments.push({ raw, value: flexible[1].toLowerCase() === 'true' });
    } else if (/^eula\s*=/i.test(line)) {
      throw new EulaFileError(`Asignación EULA no reconocida: ${line}`);
    }
  }
  if (assignments.length !== 1) {
    throw new EulaFileError('Debe haber exactamente una línea eula=true o eula=false.');
  }
  const assignment = assignments[0];
  const expected = `eula=${assignment.value}`;
  return { value: assignment.value, canonical: assignment.raw === expected };
}

export async function readEula(file) {
  let buffer;
  try {
    buffer = await fsp.readFile(file);
  } catch (error) {
    throw new EulaFileError(`No se pudo leer ${file}: ${error.message}`);
  }
  try {
    return parseEulaText(decodeEulaBuffer(buffer));
  } catch (error) {
    throw new EulaFileError(`${file}: ${error.message}`);
  }
}

async function writeCanonicalTrue(file, comment) {
  const backup = `${file}.before-normalization`;
  const temporary = `${file}.new-${process.pid}`;
  await fsp.copyFile(file, backup);
  await fsp.rm(temporary, { force: true });
  try {
    await fsp.writeFile(temporary, `# ${comment}\neula=true\n`, { encoding: 'utf8', flag: 'wx' });
    await fsp.rename(temporary, file);
  } finally {
    await fsp.rm(temporary, { force: true });
  }
  return backup;
}

// Solo normaliza el formato de un archivo que YA dice true; nunca cambia false a true.
export async function ensureCanonicalTrue(file) {
  const eula = await readEula(file);
  if (!eula.value) return { matches: false, changed: false };
  if (eula.canonical) return { matches: true, changed: false };
  const backup = await writeCanonicalTrue(file, 'Formato normalizado; el valor true ya estaba presente. Copia: eula.txt.before-normalization');
  return { matches: true, changed: true, backup };
}

async function main() {
  const [command, file] = process.argv.slice(2);
  if (!['is-true', 'is-false'].includes(command) || !file) {
    console.error('Uso: node scripts/eula-tool.js is-true|is-false RUTA_EULA');
    process.exitCode = 2;
    return;
  }
  try {
    if (command === 'is-true') {
      const result = await ensureCanonicalTrue(path.resolve(file));
      process.exitCode = result.matches ? 0 : 1;
    } else {
      const result = await readEula(path.resolve(file));
      process.exitCode = result.value ? 1 : 0;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  await main();
}
