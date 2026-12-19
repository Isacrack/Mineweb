import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync,
  readdirSync, lstatSync, renameSync, rmSync, createReadStream, chmodSync,
} from 'node:fs';
import { join, dirname, resolve, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAcceptedEula, ensureUnacceptedEula } from './eula.js';

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_MANIFEST_PATH = join(ROOT_DIR, 'network', 'manifest.json');

export function loadManifest(manifestPath = DEFAULT_MANIFEST_PATH) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!manifest?.profiles || typeof manifest.profiles !== 'object') {
    throw new Error('manifest inválido: faltan profiles');
  }
  return manifest;
}

export function getProfile(manifest, profileName) {
  const profile = manifest.profiles[profileName];
  if (!profile) {
    throw new Error(`Perfil desconocido: ${profileName}. Disponibles: ${Object.keys(manifest.profiles).join(', ')}`);
  }
  return profile;
}

export function sha256File(path) {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', rejectPromise);
    stream.on('end', () => resolvePromise(hash.digest('hex')));
  });
}

export function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function assertInside(parentDir, targetPath) {
  const rel = relative(resolve(parentDir), resolve(targetPath));
  if (rel.startsWith('..') || rel.startsWith('/') || rel === '') {
    throw new Error(`Ruta fuera del destino permitido: ${targetPath}`);
  }
}

function cacheKeyFor(artifact) {
  const safe = String(artifact.name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return artifact.sha256 ? `${artifact.sha256.slice(0, 12)}-${safe}` : `unverified-${safe}`;
}

export function getInstanceDir(rootDir, profileName, serverId) {
  return join(rootDir, 'network', 'instances', profileName, serverId);
}

async function writeFromUrl(url, tempPath, fetchImpl) {
  const parsed = new URL(url);
  if (parsed.protocol === 'file:') {
    copyFileSync(fileURLToPath(parsed), tempPath);
    return;
  }
  const isLocalhost = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalhost) {
    throw new Error(`URL no permitida (usa https://): ${url}`);
  }
  const response = await fetchImpl(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Descarga fallida (${response.status}) para ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(tempPath, buffer);
}

/**
 * Descarga un artefacto a la caché network/.cache/<perfil>/ verificando
 * tamaño implícito por SHA-256 cuando el manifiesto fija hash.
 * Devuelve { path, verified, sha256 }.
 */
export async function downloadToCache(artifact, cacheDir, { fetchImpl = globalThis.fetch, logger = console } = {}) {
  mkdirSync(cacheDir, { recursive: true });
  const dest = join(cacheDir, cacheKeyFor(artifact));
  if (existsSync(dest)) {
    const actual = await sha256File(dest);
    if (!artifact.sha256 || artifact.sha256 === actual) {
      return { path: dest, verified: Boolean(artifact.sha256), sha256: actual, fromCache: true };
    }
    logger.warn?.(`[installer] La caché de ${artifact.name} no coincide con el hash fijado; se vuelve a descargar.`);
    rmSync(dest);
  }

  const tempPath = join(cacheDir, `.tmp-${randomUUID()}`);
  try {
    await writeFromUrl(artifact.url, tempPath, fetchImpl);
    const actual = await sha256File(tempPath);
    if (artifact.sha256 && artifact.sha256 !== actual) {
      rmSync(tempPath, { force: true });
      throw new Error(`SHA-256 no coincide para ${artifact.name}: esperado ${artifact.sha256}, obtenido ${actual}`);
    }
    if (!artifact.sha256) {
      logger.warn?.(`[installer] OJO: ${artifact.name} no tiene hash fijado en el manifiesto (sha256=null); verifica el artefacto por tu cuenta antes de usarlo. SHA-256 obtenido: ${actual}`);
    }
    renameSync(tempPath, dest);
    return { path: dest, verified: Boolean(artifact.sha256), sha256: actual, fromCache: false };
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

/**
 * Modo de juego real de cada mundo (server.properties gamemode):
 * 0 supervivencia · 1 creativa · 2 aventura (spawn protegido del Lobby).
 * Se deduce del id/nombre del servidor en config/servers.json; un servidor
 * nuevo que no sea lobby/creativa sale en supervivencia.
 */
export function gamemodeForServer(server) {
  const key = `${server?.id ?? ''} ${server?.gamemode ?? ''}`.toLowerCase();
  if (key.includes('creativ')) return { value: 1, label: 'Creativa' };
  if (key.includes('lobby') || key.includes('exploraci')) return { value: 2, label: 'Aventura (Lobby)' };
  return { value: 0, label: 'Supervivencia' };
}

export function renderServerProperties(server, index) {
  const upstreamPort = new URL(server.upstream).port;
  const mode = gamemodeForServer(server);
  const lines = [
    `# Generado por Quenq-server para ${server.id}. EaglerXServer debe escuchar en el puerto ${upstreamPort}.`,
    `# Modo de juego: ${mode.label} (${mode.value}). Cada servidor es un mundo/proceso independiente.`,
    `motd=${server.name} - Quenq Server (${server.gamemode ?? mode.label})`,
    'server-ip=127.0.0.1',
    `server-port=${25565 + index}`,
    `max-players=${server.capacity}`,
    `level-name=${server.id}`,
    `gamemode=${mode.value}`,
    'difficulty=1',
    'pvp=false',
    'spawn-protection=16',
    'view-distance=4',
    'online-mode=false',
    'white-list=false',
    'enable-rcon=false',
    'enable-query=false',
    'network-compression-threshold=256',
    'max-world-size=1000',
    'allow-flight=true',
  ];
  // La Creativa del portal se anuncia como mundo plano para construir.
  if (mode.value === 1) lines.push('level-type=FLAT');
  lines.push('');
  return lines.join('\n');
}

export function renderInstanceReadme(server, profile, { autoAcceptEula = true } = {}) {
  const upstreamPort = new URL(server.upstream).port;
  const eulaLines = autoAcceptEula
    ? [
        '1. La EULA está aceptada automáticamente (autoAcceptEula=true en config/servers.json).',
        '   La persona responsable debe haber leído https://aka.ms/MinecraftEULA antes de',
        '   preparar/arrancar este servidor. Para volver a manual: autoAcceptEula=false o',
        '   QUENQ_MANUAL_EULA=1 y aceptar con scripts/eula-tool.js accept "..."',
        '   (frase exacta: SI ACEPTO LA EULA).',
      ]
    : [
        '1. Lee y acepta la EULA de Mojang SOLO si eres la persona responsable, con el menú',
        '   11/12 de SERVIDORES-WINDOWS.bat (o scripts/eula-tool.js accept con la frase exacta).',
        '   Estás en modo manual (autoAcceptEula=false): la EULA no se activa sola.',
      ];
  return [
    `Instancia ${server.id} — ${profile.label}`,
    '==========================================',
    '',
    ...eulaLines,
    `2. Arranca el servidor con start.bat / start.sh. El puerto WebSocket de EaglerXServer`,
    `   debe ser ${upstreamPort} (configúralo en plugins/EaglerXServer/config.yml, que el`,
    '   plugin genera en su primer arranque).',
    `3. El portal/gateway espera este backend en ${server.upstream} (ruta pública ${server.publicPath}).`,
    '4. white-list=false a propósito: con la lista vacía y activada nadie podría entrar.',
    '   online-mode=false es parte de la arquitectura Eaglercraft actual; protege el acceso',
    '   con el gateway y revisa autenticación de servidor antes de producción.',
    '',
  ].join('\n');
}

export function renderStartBat() {
  return [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'rem EULA automatica: ensure la acepta sola si autoAcceptEula=true; en modo manual solo comprueba.',
    'node "%~dp0..\\..\\..\\..\\scripts\\eula-tool.js" ensure "%~dp0."',
    'if errorlevel 1 (',
    '  echo La EULA no esta aceptada y el modo manual esta activo. Lee https://aka.ms/MinecraftEULA',
    '  echo y aceptala con la opcion 11/12 de SERVIDORES-WINDOWS.bat o scripts/eula-tool.js accept.',
    '  pause',
    '  exit /b 1',
    ')',
    'if not exist paper.jar (',
    '  echo Falta paper.jar. Prepara el perfil con SERVIDORES-WINDOWS.bat opciones 1/2.',
    '  pause',
    '  exit /b 1',
    ')',
    'java -Xms512M -Xmx1024M -jar paper.jar nogui',
    'pause',
    '',
  ].join('\r\n');
}

export function renderStartSh() {
  return [
    '#!/bin/sh',
    'set -eu',
    'cd "$(dirname "$0")"',
    '# EULA automatica: ensure la acepta sola si autoAcceptEula=true; en modo manual solo comprueba.',
    'ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"',
    'if ! node "$ROOT/scripts/eula-tool.js" ensure "$PWD"; then',
    '  echo "La EULA no esta aceptada y el modo manual esta activo. Lee https://aka.ms/MinecraftEULA"',
    '  echo "y aceptala con: node scripts/eula-tool.js accept <instancia> \\"SI ACEPTO LA EULA\\""',
    '  exit 1',
    'fi',
    'if [ ! -f paper.jar ]; then',
    '  echo "Falta paper.jar. Prepara el perfil con: npm run setup:backends"',
    '  exit 1',
    'fi',
    'exec java -Xms512M -Xmx1024M -jar paper.jar nogui',
    '',
  ].join('\n');
}

function writeIfMissing(path, content) {
  if (existsSync(path)) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
  if (path.endsWith('.sh')) {
    try { chmodSync(path, 0o755); } catch { /* Windows: sin chmod */ }
  }
  return true;
}

/** Archivos generados (start.bat/start.sh): se regeneran siempre al preparar. */
function writeGenerated(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
  if (path.endsWith('.sh')) {
    try { chmodSync(path, 0o755); } catch { /* Windows: sin chmod */ }
  }
  return true;
}

/**
 * Resuelve el modo EULA: opción explícita > QUENQ_MANUAL_EULA=1 >
 * config.autoAcceptEula > true (automática, pedido expreso del operador).
 */
export function resolveAutoAcceptEula(config, autoAcceptEula) {
  if (autoAcceptEula !== undefined) return Boolean(autoAcceptEula);
  if (process.env.QUENQ_MANUAL_EULA === '1') return false;
  return config?.autoAcceptEula !== false;
}

/**
 * Prepara las instancias de un perfil SIN arrancar Java.
 * Descarga artefactos a la caché verificando SHA-256 cuando está fijado.
 * La EULA se acepta automáticamente salvo modo manual (ver resolveAutoAcceptEula).
 */
export async function prepareProfile(profileName, {
  rootDir = ROOT_DIR,
  config,
  manifest = loadManifest(),
  fetchImpl = globalThis.fetch,
  logger = console,
  autoAcceptEula,
} = {}) {
  if (!config?.servers?.length) throw new Error('prepareProfile: falta config con servers');
  const resolvedAutoAcceptEula = resolveAutoAcceptEula(config, autoAcceptEula);
  const profile = getProfile(manifest, profileName);
  const cacheDir = join(rootDir, 'network', '.cache', profileName);
  const instances = [];

  const downloaded = [];
  for (const artifact of profile.artifacts ?? []) {
    downloaded.push({ artifact, result: await downloadToCache(artifact, cacheDir, { fetchImpl, logger }) });
  }

  config.servers.forEach((server, index) => {
    const dir = getInstanceDir(rootDir, profileName, server.id);
    mkdirSync(join(dir, 'plugins'), { recursive: true });
    writeIfMissing(join(dir, 'server.properties'), renderServerProperties(server, index));
    writeIfMissing(join(dir, 'README-INSTANCE.txt'), renderInstanceReadme(server, profile, { autoAcceptEula: resolvedAutoAcceptEula }));
    // Los lanzadores generados se regeneran siempre (p. ej. check -> ensure).
    writeGenerated(join(dir, 'start.bat'), renderStartBat());
    writeGenerated(join(dir, 'start.sh'), renderStartSh());
    if (resolvedAutoAcceptEula) ensureAcceptedEula(dir);
    else ensureUnacceptedEula(dir);
    for (const { artifact, result } of downloaded) {
      const dest = join(dir, artifact.dest);
      assertInside(dir, dest);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(result.path, dest);
    }
    instances.push({
      id: server.id,
      dir,
      eula: resolvedAutoAcceptEula ? 'true (automática)' : 'false (manual, sin aceptar)',
    });
  });

  return {
    profile: profileName,
    label: profile.label,
    autoAcceptEula: resolvedAutoAcceptEula,
    instances,
    artifacts: downloaded.map(({ artifact, result }) => ({ name: artifact.name, verified: result.verified, sha256: result.sha256 })),
  };
}

function collectJarFiles(sourceDir) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) throw new Error(`Enlace simbólico rechazado en plugins: ${full}`);
      if (stat.isDirectory()) walk(full);
      else if (stat.isFile() && entry.toLowerCase().endsWith('.jar')) files.push(full);
    }
  };
  walk(sourceDir);
  return files;
}

/**
 * Copia JARs de servidor a las instancias sin sobrescribir jamás un archivo
 * existente distinto (si el hash difiere, se omite y se informa).
 */
export async function copyPlugins(profileName, sourceDir, {
  rootDir = ROOT_DIR,
  config,
  manifest = loadManifest(),
  serverId = 'all',
} = {}) {
  getProfile(manifest, profileName); // valida el perfil
  if (!existsSync(sourceDir)) throw new Error(`No existe la carpeta de plugins: ${sourceDir}`);
  const jars = collectJarFiles(sourceDir); // valida symlinks antes de copiar nada
  const targets = serverId === 'all' ? config.servers.map((s) => s.id) : [serverId];
  const summary = { copied: [], skippedIdentical: [], skippedDifferentVersion: [] };

  for (const targetId of targets) {
    const pluginsDir = join(getInstanceDir(rootDir, profileName, targetId), 'plugins');
    mkdirSync(pluginsDir, { recursive: true });
    for (const jar of jars) {
      // basename() y no split('/'): en Windows la ruta del JAR usa '\' y el
      // split no encontraba separador, pegando la ruta absoluta al destino.
      const dest = join(pluginsDir, basename(jar));
      assertInside(pluginsDir, dest);
      if (!existsSync(dest)) {
        copyFileSync(jar, dest);
        summary.copied.push(`${targetId}/${basename(dest)}`);
        continue;
      }
      const same = (await sha256File(jar)) === (await sha256File(dest));
      const key = targetId === 'all' ? 'x' : null;
      if (same) summary.skippedIdentical.push(`${targetId}/${basename(dest)}`);
      else summary.skippedDifferentVersion.push(`${targetId}/${basename(dest)}`);
      void key;
    }
  }
  return summary;
}

export async function verifyProfile(profileName, {
  rootDir = ROOT_DIR,
  config,
  manifest = loadManifest(),
} = {}) {
  const profile = getProfile(manifest, profileName);
  const rows = [];
  for (const artifact of profile.artifacts ?? []) {
    const cacheFile = join(rootDir, 'network', '.cache', profileName, cacheKeyFor(artifact));
    if (existsSync(cacheFile)) {
      const actual = await sha256File(cacheFile);
      rows.push({
        artifact: artifact.name, where: 'cache',
        status: !artifact.sha256 ? 'unverified' : (actual === artifact.sha256 ? 'ok' : 'mismatch'),
        sha256: actual,
      });
    } else {
      rows.push({ artifact: artifact.name, where: 'cache', status: 'missing', sha256: null });
    }
    for (const server of config.servers) {
      const dest = join(getInstanceDir(rootDir, profileName, server.id), artifact.dest);
      if (!existsSync(dest)) {
        rows.push({ artifact: artifact.name, where: server.id, status: 'missing', sha256: null });
      } else {
        const actual = await sha256File(dest);
        rows.push({
          artifact: artifact.name, where: server.id,
          status: !artifact.sha256 ? 'unverified' : (actual === artifact.sha256 ? 'ok' : 'mismatch'),
          sha256: actual,
        });
      }
    }
  }
  return { profile: profileName, rows };
}
