#!/usr/bin/env node
import { acceptEula, checkEula, EULA_PHRASE } from '../src/eula.js';
import { ROOT_DIR } from '../src/config.js';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function defaultInstanceDir(profile = 'paper1122', serverId = 'lobby') {
  return join(ROOT_DIR, 'network', 'instances', profile, serverId);
}

export function runCli(argv = process.argv.slice(2), io = console) {
  const [command, ...rest] = argv;

  if (command === 'check') {
    // Uso: check [carpetaInstancia]  |  check <perfil> <servidor>
    let dir;
    if (rest.length >= 2) dir = defaultInstanceDir(rest[0], rest[1]);
    else if (rest.length === 1) dir = resolve(rest[0]);
    else dir = defaultInstanceDir();
    const result = checkEula(dir);
    if (result.status === 'missing') {
      io.log(`Sin eula.txt en ${dir}. Prepara el perfil con SERVIDORES-WINDOWS.bat (1/2).`);
      return 2;
    }
    if (result.status === 'unrecognized') {
      io.log(`El archivo ${join(dir, 'eula.txt')} no contiene una EULA reconocible (eula=true|false).`);
      io.log('Si ya aceptaste la EULA y el formato es raro (UTF-16, BOM…), usa accept con la frase para normalizarlo.');
      return 2;
    }
    if (result.accepted) {
      io.log(`EULA aceptada en ${dir}.`);
      return 0;
    }
    io.log(`EULA NO aceptada en ${dir} (eula=false). Esto es lo correcto hasta una aceptación manual.`);
    return 3;
  }

  if (command === 'accept') {
    // Uso: accept <carpetaInstancia> "SI ACEPTO LA EULA"
    //      accept --profile paper1122 --server lobby "SI ACEPTO LA EULA"
    let dir = null;
    let profile = 'paper1122';
    let serverId = 'lobby';
    const positional = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--profile') profile = rest[++i];
      else if (rest[i] === '--server') serverId = rest[++i];
      else positional.push(rest[i]);
    }
    const phrase = positional[positional.length - 1] ?? '';
    if (positional.length >= 2) dir = resolve(positional[0]);
    else if (positional.length === 1 && phrase !== EULA_PHRASE) dir = resolve(positional[0]);
    else dir = defaultInstanceDir(profile, serverId);

    if (phrase !== EULA_PHRASE) {
      io.log(`Cancelado: no se ha modificado nada.`);
      io.log(`Para aceptar, escribe exactamente: ${EULA_PHRASE}`);
      io.log('Esto confirma que la persona responsable ha leído: https://aka.ms/MinecraftEULA');
      return 4;
    }
    if (!existsSync(dir)) {
      io.log(`No existe la carpeta ${dir}. Prepara primero el perfil (opciones 1/2 de SERVIDORES-WINDOWS.bat).`);
      return 2;
    }
    const result = acceptEula(dir, phrase);
    if (!result.ok) {
      io.log(`Cancelado: ${result.reason}`);
      return 4;
    }
    io.log(`EULA aceptada en ${join(dir, 'eula.txt')}${result.alreadyAccepted ? ' (ya estaba aceptada; archivo normalizado a UTF-8)' : ''}.`);
    io.log('Respaldo guardado junto al eula.txt cuando aplica (eula.txt.before-*).');
    return 0;
  }

  io.log([
    'Uso:',
    '  node scripts/eula-tool.js check [carpeta-o-perfil servidor]',
    `  node scripts/eula-tool.js accept <carpeta> "${EULA_PHRASE}"`,
    `  node scripts/eula-tool.js accept --profile paper1122 --server lobby "${EULA_PHRASE}"`,
    '',
    'La EULA jamás se activa sola: hace falta la frase exacta de aceptación manual.',
  ].join('\n'));
  return 1;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) process.exit(runCli());
