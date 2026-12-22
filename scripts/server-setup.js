#!/usr/bin/env node
import path from 'node:path';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  SetupError,
  validateManifest,
  preparePayload,
  serverProperties,
  hardenAuthMeConfig,
  windowsStartScript,
  unixStartScript,
  copyUserPlugins,
  instanceReadme,
  verifyInstallation
} from '../src/server-installer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = path.join(ROOT, 'network', 'manifest.json');

function help() {
  console.log(`IES Craft - instalador de backends (no arranca Java ni acepta la EULA)

Uso:
  node scripts/server-setup.js --profile paper1122
  node scripts/server-setup.js --profile paper188 --instance supervivencia
  node scripts/server-setup.js --profile paper188 --plugins-only
  node scripts/server-setup.js --verify
  node scripts/server-setup.js --check

Perfiles:
  paper1122  Paper 1.12.2 + EaglerXServer/Via/AuthMe (recomendado)
  paper188   Paper 1.8.8 + EaglerXServer (experimental)

Opciones:
  --profile ID     Perfil para instalar o copiar plugins (default: paper1122)
  --instance ID    Solo supervivencia
  --output RUTA    Directorio de instancias (default: network/instances)
  --cache RUTA     Caché de descargas (default: network/.cache)
  --plugins-only   Copia JAR nuevos sin descargar ni sobrescribir la base
  --verify         Comprueba hashes de las bases instaladas
  --check          Valida manifiesto, carpetas y lanzadores; no usa red

Las descargas se guardan en la caché. Si la red del centro lo impide, descarga
manualmente la URL del manifiesto con el nombre cacheName indicado y repite.
`);
}

function parseArgs(argv) {
  const options = {
    profile: 'paper1122',
    profileProvided: false,
    instance: null,
    output: path.join(ROOT, 'network', 'instances'),
    cache: path.join(ROOT, 'network', '.cache'),
    check: false,
    verify: false,
    pluginsOnly: false,
    help: false
  };
  const modes = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      index += 1;
      if (index >= argv.length) throw new SetupError(`Falta el valor de ${arg}.`);
      return argv[index];
    };
    if (arg === '--profile') {
      options.profile = value();
      options.profileProvided = true;
    } else if (arg === '--instance') options.instance = value();
    else if (arg === '--output') options.output = path.resolve(ROOT, value());
    else if (arg === '--cache') options.cache = path.resolve(ROOT, value());
    else if (arg === '--check') { options.check = true; modes.add(arg); }
    else if (arg === '--verify') { options.verify = true; modes.add(arg); }
    else if (arg === '--plugins-only') { options.pluginsOnly = true; modes.add(arg); }
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new SetupError(`Opción desconocida: ${arg}`);
  }
  if (modes.size > 1) throw new SetupError('Usa solo un modo: --check, --verify o --plugins-only.');
  return options;
}

async function readManifest() {
  const manifest = JSON.parse(await fsp.readFile(MANIFEST_PATH, 'utf8'));
  return validateManifest(manifest);
}

function selectInstances(manifest, id) {
  if (!id) return manifest.instances;
  const selected = manifest.instances.filter((instance) => instance.id === id);
  if (selected.length !== 1) throw new SetupError(`Instancia desconocida: ${id}`);
  return selected;
}

function selectProfile(manifest, id) {
  const profile = manifest.profiles[id];
  if (!profile) {
    if (id === 'v262' || id === '26.2' || id === 'v264' || id === '26.4') {
      throw new SetupError(
        'Las zeus (26.2/26.4) no tienen server Paper con plugins: EaglerXServer admite '
        + 'clientes 1.5.2/1.8/1.12.2 y la familia zeus usa otro protocolo. '
        + 'Para Supervivencia usa paper1122 o paper188 con el cliente 1.8.8.'
      );
    }
    throw new SetupError(`Perfil desconocido: ${id}. Usa paper1122 o paper188.`);
  }
  return profile;
}

function instanceDir(options, profileId, instanceId) {
  return path.join(options.output, profileId, instanceId);
}

function pluginSource(profile, instanceId) {
  return path.join(ROOT, 'network', 'plugins', profile.pluginFolder, instanceId);
}

function reservedPlugins(profile) {
  return profile.files.filter((file) => file.dest.startsWith('plugins/') && file.dest.toLowerCase().endsWith('.jar'))
    .map((file) => path.basename(file.dest));
}

async function readMarker(directory) {
  try {
    return JSON.parse(await fsp.readFile(path.join(directory, '.ies-craft-instance.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new SetupError(`No se pudo leer el marcador de ${directory}: ${error.message}`);
  }
}

async function checkPackage(manifest) {
  for (const file of ['INICIAR-WINDOWS.bat', 'SERVIDORES-WINDOWS.bat', 'scripts/eula-tool.js']) {
    await fsp.access(path.join(ROOT, file));
  }
  for (const [profileId, profile] of Object.entries(manifest.profiles)) {
    for (const instance of manifest.instances) {
      await fsp.access(pluginSource(profile, instance.id));
    }
    console.log(`- ${profileId}: ${profile.label} · API ${profile.pluginApi}${profile.experimental ? ' · EXPERIMENTAL' : ''}`);
  }
  console.log(`Manifiesto y ${manifest.instances.length * Object.keys(manifest.profiles).length} carpetas de plugins válidos. Sin descargas.`);
}

async function verifyInstalled(manifest, options) {
  const instances = selectInstances(manifest, options.instance);
  const profileEntries = options.profileProvided ? [[options.profile, selectProfile(manifest, options.profile)]] : Object.entries(manifest.profiles);
  let found = 0;
  for (const [profileId, profile] of profileEntries) {
    for (const instance of instances) {
      const directory = instanceDir(options, profileId, instance.id);
      const marker = await readMarker(directory);
      if (!marker) {
        if (options.profileProvided || options.instance) throw new SetupError(`No hay una instalación en ${directory}.`);
        continue;
      }
      if (marker.profile !== profileId) throw new SetupError(`El perfil instalado en ${directory} no coincide con ${profileId}.`);
      const count = await verifyInstallation(directory, profile);
      found += 1;
      console.log(`OK ${profileId}/${instance.id}: ${count} archivos base verificados; los plugins añadidos no están firmados por este manifiesto.`);
    }
  }
  if (!found) throw new SetupError('No se encontraron instalaciones que verificar.');
}

async function copyPlugins(manifest, options) {
  const profile = selectProfile(manifest, options.profile);
  const instances = selectInstances(manifest, options.instance);
  const installations = [];
  for (const instance of instances) {
    const directory = instanceDir(options, options.profile, instance.id);
    const marker = await readMarker(directory);
    if (!marker || marker.profile !== options.profile) {
      throw new SetupError(`Primero instala ${options.profile}/${instance.id}; no se ha copiado nada.`);
    }
    installations.push({ instance, directory });
  }
  for (const { instance, directory } of installations) {
    const result = await copyUserPlugins(pluginSource(profile, instance.id), path.join(directory, 'plugins'), reservedPlugins(profile));
    console.log(`${options.profile}/${instance.id}: ${result.copied.length} copiados, ${result.existing.length} ya idénticos, ${result.ignored.length} ignorados.`);
    if (result.copied.length) console.log(`  Nuevos: ${result.copied.join(', ')}`);
  }
}

const EULA_TEXT = `# IES Craft no activa la EULA sin confirmación expresa.
# Lee https://www.minecraft.net/en-us/eula y la política de tu centro.
# En Windows, start.bat o SERVIDORES-WINDOWS.bat te preguntarán en CMD.
# Escribe SI ACEPTO LA EULA solo si eres responsable autorizado y la aceptas.
# Si cancelas, este archivo no se modificará. También puedes editarlo manualmente.
eula=false
`;

const SECURITY_TEXT = `REVISIÓN DE SEGURIDAD OBLIGATORIA

- Este backend escucha en 127.0.0.1 y la whitelist viene DESACTIVADA por defecto. No lo expongas a Internet sin activarla y revisar la autenticación.
- online-mode=false forma parte de la arquitectura Eaglercraft; no lo cambies sin revisar todo el sistema de autenticación.
- La whitelist por sí sola NO sustituye autenticación, SSO ni controles del centro.
- Revisa AuthMe y sus límites si están instalados. En el perfil 1.8.8 no se instala AuthMe automáticamente.
- Whitelist: viene desactivada. Autoriza con whitelist add NOMBRE y actívala con whitelist on solo cuando quieras cerrarlo a esos jugadores.
- Prueba cada plugin en una copia aislada. Revisa licencia, dependencias, permisos, servicios externos y datos personales.
- Haz copias de mundos y bases de datos antes de actualizar. No uses el puerto 8082 en dos perfiles a la vez.
`;

async function writeNew(file, content, mode) {
  await fsp.writeFile(file, content, { flag: 'wx', mode });
}

async function prepareInstance(staging, payload, profileId, profile, instance) {
  await fsp.cp(payload, staging, { recursive: true, force: false, errorOnExist: true });
  const authMeConfig = path.join(staging, 'plugins', 'AuthMe', 'config.yml');
  try {
    const original = await fsp.readFile(authMeConfig, 'utf8');
    const hardened = hardenAuthMeConfig(original, crypto.randomBytes(24).toString('hex'));
    await fsp.writeFile(authMeConfig, hardened);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  await writeNew(path.join(staging, 'server.properties'), serverProperties(instance));
  await writeNew(path.join(staging, 'eula.txt'), EULA_TEXT);
  for (const file of ['whitelist.json', 'ops.json', 'banned-players.json', 'banned-ips.json']) {
    await writeNew(path.join(staging, file), '[]\n');
  }
  await writeNew(path.join(staging, 'start.bat'), windowsStartScript(instance, profile.experimental));
  await writeNew(path.join(staging, 'start.sh'), unixStartScript(instance, profile.experimental), 0o755);
  await writeNew(path.join(staging, 'LEEME.txt'), instanceReadme(profileId, profile, instance));
  await writeNew(path.join(staging, 'SEGURIDAD.txt'), SECURITY_TEXT);
  await writeNew(path.join(staging, 'plugins', 'LEEME.txt'),
    `Plugins para ${profile.pluginApi}.\nCopia los JAR y sus dependencias en network/plugins/${profile.pluginFolder}/${instance.id}/ y ejecuta:\nnode scripts/server-setup.js --profile ${profileId} --plugins-only --instance ${instance.id}\nTambién puedes copiarlos aquí directamente con el servidor detenido. Una etiqueta de Modrinth no garantiza compatibilidad.\n`);

  const result = await copyUserPlugins(pluginSource(profile, instance.id), path.join(staging, 'plugins'), reservedPlugins(profile));
  if (result.copied.length) console.log(`Plugins iniciales de ${instance.id}: ${result.copied.join(', ')}`);
  await writeNew(path.join(staging, '.ies-craft-instance.json'), `${JSON.stringify({
    profile: profileId,
    minecraftVersion: profile.minecraftVersion,
    pluginApi: profile.pluginApi,
    instance: instance.id,
    port: instance.port
  }, null, 2)}\n`);
}

async function install(manifest, options) {
  const profile = selectProfile(manifest, options.profile);
  const instances = selectInstances(manifest, options.instance);
  for (const instance of instances) {
    const destination = instanceDir(options, options.profile, instance.id);
    try {
      await fsp.access(destination);
      throw new SetupError(`Ya existe ${destination}. No se sobrescribe; usa --plugins-only o haz una copia y retíralo manualmente.`);
    } catch (error) {
      if (error instanceof SetupError) throw error;
      if (error.code !== 'ENOENT') throw error;
    }
  }

  await fsp.mkdir(options.output, { recursive: true });
  await fsp.mkdir(options.cache, { recursive: true });
  const stagingRoot = await fsp.mkdtemp(path.join(options.output, '.setup-'));
  try {
    const payload = path.join(stagingRoot, 'payload');
    console.log(`Preparando ${profile.label}. Se descargarán solo los artefactos fijados en network/manifest.json.`);
    await preparePayload(profile, options.cache, payload);
    for (const instance of instances) {
      const staging = path.join(stagingRoot, instance.id);
      await prepareInstance(staging, payload, options.profile, profile, instance);
    }
    const profileRoot = path.join(options.output, options.profile);
    await fsp.mkdir(profileRoot, { recursive: true });
    for (const instance of instances) {
      const destination = instanceDir(options, options.profile, instance.id);
      await fsp.rename(path.join(stagingRoot, instance.id), destination);
      console.log(`Instalado ${options.profile}/${instance.id} en ${destination}`);
    }
  } finally {
    await fsp.rm(stagingRoot, { recursive: true, force: true });
  }

  console.log('\nSiguiente paso: revisa SEGURIDAD.txt, server.properties y https://www.minecraft.net/en-us/eula.');
  console.log('La EULA sigue en false y la whitelist desactivada: actívala con whitelist on cuando autorices jugadores. El instalador no ha arrancado Java.');
  console.log('En Windows, start.bat/SERVIDORES-WINDOWS.bat preguntarán en CMD; Enter cancela sin cambios.');
  console.log('Para detener Paper escribe stop en su consola.');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    help();
    return;
  }
  const manifest = await readManifest();
  if (options.check) await checkPackage(manifest);
  else if (options.verify) await verifyInstalled(manifest, options);
  else if (options.pluginsOnly) await copyPlugins(manifest, options);
  else await install(manifest, options);
}

main().catch((error) => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
});
