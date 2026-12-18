#!/usr/bin/env node
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config.js';
import { prepareProfile, verifyProfile, copyPlugins, loadManifest } from '../src/server-installer.js';

const USAGE = [
  'Uso:',
  '  node scripts/server-setup.js prepare <perfil>          # paper1122 | paper188 (no arranca Java; EULA automática salvo modo manual)',
  '  node scripts/server-setup.js verify <perfil>           # comprueba hashes de la caché e instancias',
  '  node scripts/server-setup.js plugins <perfil> <carpetaJars> [servidor|all]',
].join('\n');

export async function runCli(argv = process.argv.slice(2), io = console) {
  const [command, profileName, ...rest] = argv;
  const config = loadConfig();
  const manifest = loadManifest();

  try {
    if (command === 'prepare') {
      if (!profileName) { io.log(USAGE); return 1; }
      const result = await prepareProfile(profileName, { config, manifest, logger: io });
      io.log(`Perfil "${result.label}" preparado:`);
      for (const instance of result.instances) io.log(`  ${instance.id}: ${instance.dir} (EULA: ${instance.eula})`);
      for (const artifact of result.artifacts) {
        io.log(`  Artefacto ${artifact.name}: sha256=${artifact.sha256} verificado=${artifact.verified}`);
      }
      if (result.autoAcceptEula) {
        io.log('EULA aceptada automáticamente (autoAcceptEula=true). La persona responsable debe haber leído https://aka.ms/MinecraftEULA antes de arrancar.');
        io.log('Para volver a manual: "autoAcceptEula": false en config/servers.json o QUENQ_MANUAL_EULA=1.');
      } else {
        io.log('Siguiente paso manual: leer la EULA y aceptarla con el menú 11/12 de SERVIDORES-WINDOWS.bat (o scripts/eula-tool.js accept).');
      }
      return 0;
    }

    if (command === 'verify') {
      if (!profileName) { io.log(USAGE); return 1; }
      const { rows } = await verifyProfile(profileName, { config, manifest });
      let bad = false;
      for (const row of rows) {
        if (row.status === 'mismatch') bad = true;
        io.log(`  ${row.artifact} [${row.where}]: ${row.status}${row.sha256 ? ` sha256=${row.sha256}` : ''}`);
      }
      return bad ? 1 : 0;
    }

    if (command === 'plugins') {
      const [sourceDir, serverId = 'all'] = rest;
      if (!profileName || !sourceDir) { io.log(USAGE); return 1; }
      const summary = await copyPlugins(profileName, resolve(sourceDir), { config, manifest, serverId });
      io.log(`Copiados: ${summary.copied.length}`);
      io.log(`Omitidos (idénticos): ${summary.skippedIdentical.length}`);
      io.log(`Omitidos (versión distinta ya instalada, NO sobrescritos): ${summary.skippedDifferentVersion.length}`);
      for (const item of summary.skippedDifferentVersion) io.log(`  ⚠ ${item}`);
      return 0;
    }

    io.log(USAGE);
    return 1;
  } catch (error) {
    io.error?.(`Error: ${error.message}`);
    return 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) runCli().then((code) => process.exit(code));
