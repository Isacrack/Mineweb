import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { once } from 'node:events';
import AdmZip from 'adm-zip';

export class SetupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SetupError';
  }
}

export function safeRelative(value, label = 'ruta') {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.startsWith('/') || /^[a-zA-Z]:/.test(value)) {
    throw new SetupError(`${label} debe ser una ruta relativa con barras /.`);
  }
  const parts = value.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    throw new SetupError(`${label} contiene un segmento no seguro.`);
  }
  return value;
}

function validHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function validateUrl(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new SetupError(`${label} no es una URL válida.`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new SetupError(`${label} debe usar HTTPS y no incluir credenciales.`);
  }
}

function validateFile(file, label, hasArchive) {
  safeRelative(file.dest, `${label}.dest`);
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || !validHash(file.sha256)) {
    throw new SetupError(`${label} necesita size y SHA-256 válidos.`);
  }
  const hasUrl = typeof file.url === 'string' && file.url.length > 0;
  if (hasUrl && file.source) {
    throw new SetupError(`${label} no debe tener source y url a la vez.`);
  }
  if (hasUrl) {
    validateUrl(file.url, `${label}.url`);
    if (typeof file.cacheName !== 'string' || path.basename(file.cacheName) !== file.cacheName || file.cacheName.includes('\\')) {
      throw new SetupError(`${label}.cacheName debe ser un nombre de archivo simple.`);
    }
  } else if (hasArchive) {
    safeRelative(file.source, `${label}.source`);
  } else {
    throw new SetupError(`${label} necesita una url de descarga.`);
  }
}

export function validateManifest(manifest) {
  if (!manifest || manifest.formatVersion !== 1 || !manifest.profiles || !Array.isArray(manifest.instances)) {
    throw new SetupError('El manifiesto de red no tiene el formato esperado.');
  }
  const profileIds = Object.keys(manifest.profiles);
  if (!profileIds.includes('paper1122') || !profileIds.includes('paper188')) {
    throw new SetupError('Faltan los perfiles paper1122 o paper188.');
  }
  for (const [id, profile] of Object.entries(manifest.profiles)) {
    if (!/^[a-z0-9-]+$/.test(id) || !profile.label || !profile.minecraftVersion || !profile.pluginApi || !profile.pluginFolder) {
      throw new SetupError(`Perfil ${id} incompleto.`);
    }
    safeRelative(profile.pluginFolder, `Perfiles.${id}.pluginFolder`);
    if (typeof profile.experimental !== 'boolean' || !Array.isArray(profile.files) || profile.files.length === 0) {
      throw new SetupError(`Perfil ${id} sin archivos o marca experimental no válida.`);
    }
    if (profile.archive) {
      validateUrl(profile.archive.url, `Perfiles.${id}.archive.url`);
      if (!Number.isSafeInteger(profile.archive.size) || profile.archive.size <= 0 || !validHash(profile.archive.sha256)) {
        throw new SetupError(`El archivo del perfil ${id} necesita size y SHA-256 válidos.`);
      }
      if (typeof profile.archive.cacheName !== 'string' || path.basename(profile.archive.cacheName) !== profile.archive.cacheName) {
        throw new SetupError(`cacheName del perfil ${id} no es válido.`);
      }
      if (typeof profile.archive.prefix !== 'string' || !profile.archive.prefix.endsWith('/') || profile.archive.prefix.includes('..')) {
        throw new SetupError(`prefix del perfil ${id} no es válido.`);
      }
    }
    const destinations = new Set();
    profile.files.forEach((file, index) => {
      validateFile(file, `Perfiles.${id}.files[${index}]`, Boolean(profile.archive));
      if (destinations.has(file.dest)) throw new SetupError(`Destino duplicado: ${file.dest}`);
      destinations.add(file.dest);
    });
  }
  const ids = new Set();
  const ports = new Set();
  for (const instance of manifest.instances) {
    if (!/^[a-z0-9-]+$/.test(instance.id || '') || ids.has(instance.id)) {
      throw new SetupError(`Id de instancia no válido o duplicado: ${instance.id}`);
    }
    if (!Number.isInteger(instance.port) || instance.port < 1024 || instance.port > 65535 || ports.has(instance.port)) {
      throw new SetupError(`Puerto no válido o duplicado en ${instance.id}.`);
    }
    if (![0, 1, 2].includes(instance.gamemode) || !Number.isInteger(instance.maxPlayers) || instance.maxPlayers < 1 ||
        !Number.isInteger(instance.memoryMB) || instance.memoryMB < 256 || instance.memoryMB > 32768) {
      throw new SetupError(`Límites no válidos en ${instance.id}.`);
    }
    ids.add(instance.id);
    ports.add(instance.port);
  }
  if (ids.size === 0) throw new SetupError('No hay instancias configuradas.');
  return manifest;
}

export function sha256Buffer(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function verifyFile(file, expected) {
  const stat = await fsp.stat(file);
  if (!stat.isFile() || stat.size !== expected.size) {
    throw new SetupError(`Tamaño incorrecto en ${file}: esperado ${expected.size}, obtenido ${stat.size}.`);
  }
  const actual = await sha256File(file);
  if (actual !== expected.sha256) {
    throw new SetupError(`SHA-256 incorrecto en ${file}: esperado ${expected.sha256}, obtenido ${actual}.`);
  }
  return actual;
}

export async function downloadVerified(url, destination, expected) {
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  try {
    await verifyFile(destination, expected);
    return { cached: true, path: destination };
  } catch (error) {
    if (error.code !== 'ENOENT') await fsp.rm(destination, { force: true });
  }

  const partial = `${destination}.${process.pid}.part`;
  await fsp.rm(partial, { force: true });
  let response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': 'IES-Craft-Setup/1.0', Accept: 'application/octet-stream, application/zip' },
      redirect: 'follow',
      signal: AbortSignal.timeout(180000)
    });
  } catch (error) {
    throw new SetupError(`No se pudo descargar ${url}: ${error.message}. Puedes descargarla manualmente en ${destination}.`);
  }
  if (!response.ok || !response.body) {
    throw new SetupError(`Descarga HTTP ${response.status} para ${url}. Puedes colocarla manualmente en ${destination}.`);
  }

  const output = fs.createWriteStream(partial, { flags: 'wx' });
  const hash = crypto.createHash('sha256');
  let size = 0;
  try {
    for await (const chunk of response.body) {
      const data = Buffer.from(chunk);
      size += data.length;
      if (size > expected.size) throw new SetupError(`La descarga supera el tamaño esperado de ${expected.size} bytes.`);
      hash.update(data);
      if (!output.write(data)) await once(output, 'drain');
    }
    output.end();
    await once(output, 'finish');
  } catch (error) {
    output.destroy();
    await fsp.rm(partial, { force: true });
    throw new SetupError(`La descarga de ${url} se interrumpió: ${error.message}`);
  }

  const actual = hash.digest('hex');
  if (size !== expected.size || actual !== expected.sha256) {
    await fsp.rm(partial, { force: true });
    throw new SetupError(`La descarga de ${url} no coincide con el manifiesto; se ha eliminado.`);
  }
  await fsp.rename(partial, destination);
  return { cached: false, path: destination };
}

export function serverProperties(instance) {
  return [
    '# Generado por IES Craft. Revisa este archivo antes de exponer el servidor.',
    'server-ip=127.0.0.1',
    `server-port=${instance.port}`,
    `level-name=${instance.id}`,
    `gamemode=${instance.gamemode}`,
    `max-players=${instance.maxPlayers}`,
    'view-distance=4',
    'difficulty=1',
    'pvp=false',
    'white-list=false',
    'online-mode=false',
    'enable-command-block=false',
    'enable-rcon=false',
    'enable-query=false',
    'snooper-enabled=false',
    'spawn-protection=16',
    'allow-nether=true',
    'generate-structures=true',
    'network-compression-threshold=256',
    `motd=IES Craft - ${instance.id} - red privada`,
    ''
  ].join('\n');
}

function replaceOnce(text, before, after, label) {
  const first = text.indexOf(before);
  if (first < 0 || text.indexOf(before, first + before.length) >= 0) {
    throw new SetupError(`No se pudo aplicar el ajuste de AuthMe: ${label}.`);
  }
  return text.slice(0, first) + after + text.slice(first + before.length);
}

export function hardenAuthMeConfig(text, databasePassword) {
  if (!/^[a-f0-9]{48}$/.test(databasePassword)) throw new SetupError('Contraseña temporal de AuthMe no válida.');
  const replacements = [
    ["mySQLPassword: '12345'", `mySQLPassword: '${databasePassword}'`, 'contraseña MySQL'],
    ['maxRegPerIp: 0', 'maxRegPerIp: 1', 'registros por IP'],
    ['maxLoginPerIp: 0', 'maxLoginPerIp: 3', 'inicios de sesión por IP'],
    ['maxJoinPerIp: 0', 'maxJoinPerIp: 5', 'conexiones por IP'],
    ['minPasswordLength: 5', 'minPasswordLength: 10', 'longitud de contraseña'],
    ['passwordHash: SHA256', 'passwordHash: BCRYPT', 'hash de contraseña'],
    ['displayOtherAccounts: true', 'displayOtherAccounts: false', 'privacidad de cuentas'],
    ['useWelcomeMessage: true', 'useWelcomeMessage: false', 'mensaje de bienvenida']
  ];
  return replacements.reduce((result, [before, after, label]) => replaceOnce(result, before, after, label), text);
}

export function windowsStartScript(instance, experimental = false) {
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal',
    'cd /d "%~dp0"',
    'set "EULA_TOOL=%~dp0..\\..\\..\\..\\scripts\\eula-tool.js"',
    `title IES Craft - ${instance.id}`,
    `echo IES Craft - ${instance.id} - puerto ${instance.port}`,
    experimental ? 'echo ADVERTENCIA: perfil Paper 1.8.8 EXPERIMENTAL. Úsalo solo en una red aislada de pruebas.' : 'echo Perfil recomendado Paper 1.12.2. Mantén este backend en una red privada.',
    'if not exist "paper.jar" (echo Falta paper.jar. Vuelve a ejecutar el instalador. & pause & exit /b 1)',
    'if not exist "eula.txt" (echo Falta eula.txt. Vuelve a ejecutar el instalador. & pause & exit /b 1)',
    'node "%EULA_TOOL%" is-true "eula.txt" >nul 2>nul',
    'if errorlevel 1 goto ask_eula',
    'goto start_java',
    '',
    ':ask_eula',
    'echo Para iniciar este servidor debes leer y aceptar la EULA de Minecraft.',
    'echo Léela aquí: https://www.minecraft.net/en-us/eula',
    'echo No se modificará eula.txt si cancelas o no escribes la frase exacta.',
    'set "EULA_RESPONSE="',
    `set /p "EULA_RESPONSE=Escribe SI ACEPTO LA EULA solo si la has leído y la aceptas para ${instance.id} (Enter cancela): "`,
    'if not "%EULA_RESPONSE%"=="SI ACEPTO LA EULA" goto eula_cancelled',
    'copy /y "eula.txt" "eula.txt.before-acceptance" >nul',
    'if errorlevel 1 (echo No se pudo guardar la copia de seguridad. & pause & exit /b 1)',
    '(',
    '  echo # Activación confirmada expresamente desde start.bat. Copia anterior: eula.txt.before-acceptance',
    '  echo eula=true',
    ') > "eula.txt.new"',
    'if errorlevel 1 (echo No se pudo preparar eula.txt. & pause & exit /b 1)',
    'move /y "eula.txt.new" "eula.txt" >nul',
    'if errorlevel 1 (echo No se pudo guardar eula.txt. & pause & exit /b 1)',
    'echo EULA activada para este servidor. La copia anterior está en eula.txt.before-acceptance.',
    'goto start_java',
    '',
    ':eula_cancelled',
    'echo Operación cancelada. eula.txt NO se ha modificado y el servidor no se iniciará.',
    'pause',
    'exit /b 1',
    '',
    ':start_java',
    'if defined IES_CRAFT_JAVA (set "JAVA_BIN=%IES_CRAFT_JAVA%") else if exist "%~dp0..\\..\\..\\..\\java17\\bin\\java.exe" (set "JAVA_BIN=%~dp0..\\..\\..\\..\\java17\\bin\\java.exe") else if defined JAVA_HOME (set "JAVA_BIN=%JAVA_HOME%\\bin\\java.exe") else (set "JAVA_BIN=java")',
    `"%JAVA_BIN%" -Xms512M -Xmx${instance.memoryMB}M -jar "paper.jar" nogui`,
    'set "CODE=%ERRORLEVEL%"',
    'echo.',
    'echo El servidor se ha detenido. Para detenerlo correctamente, escribe stop en esta consola antes de cerrarla.',
    'pause',
    'exit /b %CODE%',
    ''
  ];
  return lines.join('\r\n');
}

export function unixStartScript(instance, experimental = false) {
  return `#!/bin/sh
set -eu
cd "$(dirname "$0")"
echo "IES Craft - ${instance.id} - puerto ${instance.port}"
${experimental ? 'echo "ADVERTENCIA: perfil Paper 1.8.8 EXPERIMENTAL. Úsalo solo en una red aislada de pruebas."' : 'echo "Perfil recomendado Paper 1.12.2. Mantén este backend en una red privada."'}
if [ ! -f paper.jar ] || [ ! -f eula.txt ]; then
  echo "Faltan paper.jar o eula.txt. Vuelve a ejecutar el instalador." >&2
  exit 1
fi
if ! grep -qx 'eula=true' eula.txt; then
  echo "Revisa y acepta manualmente la EULA: https://www.minecraft.net/en-us/eula" >&2
  echo "Cambia eula=false por eula=true en eula.txt. Este script no la acepta por ti." >&2
  exit 1
fi
if [ -n "\${IES_CRAFT_JAVA:-}" ]; then
  JAVA_BIN="$IES_CRAFT_JAVA"
elif [ -n "\${JAVA_HOME:-}" ]; then
  JAVA_BIN="$JAVA_HOME/bin/java"
else
  JAVA_BIN=java
fi
exec "$JAVA_BIN" -Xms512M -Xmx${instance.memoryMB}M -jar paper.jar nogui
`;
}

export async function copyUserPlugins(sourceDir, destinationDir, reservedNames = []) {
  const reserved = new Set(reservedNames.map((name) => path.basename(name).toLowerCase()));
  const result = { copied: [], existing: [], ignored: [] };
  let entries;
  try {
    entries = await fsp.readdir(sourceDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return result;
    throw error;
  }

  const candidates = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) throw new SetupError(`No se admiten enlaces simbólicos en ${sourceDir}: ${entry.name}`);
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.jar')) {
      result.ignored.push(entry.name);
      continue;
    }
    if (reserved.has(entry.name.toLowerCase())) {
      throw new SetupError(`${entry.name} es un componente base reservado. No lo sobrescribas con la carpeta de plugins.`);
    }
    candidates.push(entry.name);
  }

  // Preflight completo: un conflicto conocido no debe dejar una copia parcial.
  for (const name of candidates) {
    const source = path.join(sourceDir, name);
    const destination = path.join(destinationDir, name);
    try {
      await fsp.stat(destination);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const [sourceHash, destinationHash] = await Promise.all([sha256File(source), sha256File(destination)]);
    if (sourceHash !== destinationHash) {
      throw new SetupError(`Ya existe una versión distinta de ${name} en ${destinationDir}; no se ha sobrescrito.`);
    }
  }

  await fsp.mkdir(destinationDir, { recursive: true });
  for (const name of candidates) {
    const source = path.join(sourceDir, name);
    const destination = path.join(destinationDir, name);
    try {
      await fsp.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
      result.copied.push(name);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // Otro proceso pudo crear el archivo después del preflight.
      const [sourceHash, destinationHash] = await Promise.all([sha256File(source), sha256File(destination)]);
      if (sourceHash !== destinationHash) {
        throw new SetupError(`Ya existe una versión distinta de ${name} en ${destinationDir}; no se ha sobrescrito.`);
      }
      result.existing.push(name);
    }
  }
  return result;
}

async function writePayloadFile(payloadDir, file, data) {
  const destination = path.join(payloadDir, ...safeRelative(file.dest).split('/'));
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  await fsp.writeFile(destination, data, { flag: 'wx' });
}

export async function preparePayload(profile, cacheDir, payloadDir) {
  await fsp.mkdir(payloadDir, { recursive: true });
  if (profile.archive) {
    const archivePath = path.join(cacheDir, profile.archive.cacheName);
    const downloaded = await downloadVerified(profile.archive.url, archivePath, profile.archive);
    console.log(`${downloaded.cached ? 'Caché verificada' : 'Descarga verificada'}: ${profile.archive.cacheName}`);
    const zip = new AdmZip(archivePath);
    for (const file of profile.files) {
      if (file.url) {
        const cachedPath = path.join(cacheDir, file.cacheName);
        const downloaded = await downloadVerified(file.url, cachedPath, file);
        console.log(`${downloaded.cached ? 'Caché verificada' : 'Descarga verificada'}: ${file.cacheName}`);
        const destination = path.join(payloadDir, ...file.dest.split('/'));
        await fsp.mkdir(path.dirname(destination), { recursive: true });
        await fsp.copyFile(cachedPath, destination, fs.constants.COPYFILE_EXCL);
        await verifyFile(destination, file);
        continue;
      }
      const entryName = `${profile.archive.prefix}${file.source}`;
      const entry = zip.getEntry(entryName);
      if (!entry || entry.isDirectory) throw new SetupError(`Falta ${entryName} en el archivo verificado.`);
      const data = entry.getData();
      if (data.length !== file.size || sha256Buffer(data) !== file.sha256) {
        throw new SetupError(`Hash interno incorrecto para ${entryName}.`);
      }
      await writePayloadFile(payloadDir, file, data);
    }
  } else {
    for (const file of profile.files) {
      const cachedPath = path.join(cacheDir, file.cacheName);
      const downloaded = await downloadVerified(file.url, cachedPath, file);
      console.log(`${downloaded.cached ? 'Caché verificada' : 'Descarga verificada'}: ${file.cacheName}`);
      const destination = path.join(payloadDir, ...file.dest.split('/'));
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      await fsp.copyFile(cachedPath, destination, fs.constants.COPYFILE_EXCL);
      await verifyFile(destination, file);
    }
  }
}

export function instanceReadme(profileId, profile, instance) {
  return `IES Craft - ${instance.id}\n\nPerfil: ${profile.label}\nAPI para plugins: ${profile.pluginApi}\nPuerto privado: 127.0.0.1:${instance.port}\n\n1. Revisa server.properties, plugins y la política de autenticación del centro.\n2. Revisa https://www.minecraft.net/en-us/eula. En Windows, start.bat preguntará en CMD; escribe SI ACEPTO LA EULA solo si la aceptas. Si cancelas, no cambiará nada. También puedes editar eula.txt manualmente.\n3. La whitelist viene DESACTIVADA por defecto. Cuando quieras activarla, en la consola de Paper: primero whitelist add NOMBRE por cada jugador autorizado y después whitelist on. Para desactivarla de nuevo: whitelist off.\n4. En Windows ejecuta start.bat; en Linux/macOS, ./start.sh.\n5. Para detener Paper, escribe stop en su consola.\n\n${profile.experimental ? 'EXPERIMENTAL: no uses este perfil en producción ni lo expongas. Debes probar el plugin concreto, Java, EaglerXServer y la autenticación.' : 'Los plugins deben declarar compatibilidad con Paper/Spigot 1.12.2; una etiqueta 1.8.8 por sí sola no garantiza compatibilidad.'}\n`;
}

export async function verifyInstallation(instanceDir, profile) {
  let verified = 0;
  for (const file of profile.files) {
    if (file.mutable) continue;
    await verifyFile(path.join(instanceDir, ...file.dest.split('/')), file);
    verified += 1;
  }
  return verified;
}
