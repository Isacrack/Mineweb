import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareProfile, verifyProfile, copyPlugins, sha256Buffer, renderServerProperties, gamemodeForServer } from '../src/server-installer.js';
import { parseEula } from '../src/eula.js';

const silent = { warn() {}, log() {}, error() {} };

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'quenq-installer-'));
}

function fixtureConfig() {
  return {
    servers: [
      { id: 'lobby', name: 'Lobby', gamemode: 'Exploración', capacity: 80, publicPath: '/ws/lobby', upstream: 'ws://127.0.0.1:8081/' },
      { id: 'supervivencia', name: 'Supervivencia', gamemode: 'Supervivencia', capacity: 40, publicPath: '/ws/supervivencia', upstream: 'ws://127.0.0.1:8082/' },
    ],
  };
}

function fixtureManifest(root) {
  const paperBytes = Buffer.from('PAPER-FIXTURE');
  const pluginBytes = Buffer.from('EAGLER-FIXTURE');
  const paperSrc = join(root, 'paper-src.jar');
  const pluginSrc = join(root, 'eagler-src.jar');
  writeFileSync(paperSrc, paperBytes);
  writeFileSync(pluginSrc, pluginBytes);
  return {
    profiles: {
      paper1122: {
        label: 'Test',
        artifacts: [
          { name: 'paper.jar', url: pathToFileURL(paperSrc).href, sha256: sha256Buffer(paperBytes), dest: 'paper.jar' },
          { name: 'EaglerXServer.jar', url: pathToFileURL(pluginSrc).href, sha256: sha256Buffer(pluginBytes), dest: 'plugins/EaglerXServer.jar' },
        ],
      },
    },
  };
}

test('prepareProfile crea instancias con eula=true automática y scripts ensure', async () => {
  const root = tempRoot();
  const manifest = fixtureManifest(root);
  const result = await prepareProfile('paper1122', { rootDir: root, config: fixtureConfig(), manifest, logger: silent });
  assert.equal(result.autoAcceptEula, true);
  assert.equal(result.instances.length, 2);
  for (const instance of result.instances) {
    const eula = readFileSync(join(instance.dir, 'eula.txt'), 'utf8');
    assert.deepEqual(parseEula(eula), { recognized: true, accepted: true, value: 'true' });
    assert.equal(readFileSync(join(instance.dir, 'paper.jar'), 'utf8'), 'PAPER-FIXTURE');
    assert.equal(readFileSync(join(instance.dir, 'plugins', 'EaglerXServer.jar'), 'utf8'), 'EAGLER-FIXTURE');
    const startBat = readFileSync(join(instance.dir, 'start.bat'), 'utf8');
    const startSh = readFileSync(join(instance.dir, 'start.sh'), 'utf8');
    assert.ok(!startBat.includes('eula=true'), 'start.bat no escribe la EULA a mano: delega en ensure');
    assert.ok(!startSh.includes('eula=true'), 'start.sh no escribe la EULA a mano: delega en ensure');
    assert.ok(!startBat.includes('com.mojang.eula.agree'), 'sin flag automágico de EULA');
    assert.ok(startBat.includes('eula-tool.js') && startBat.includes('ensure'), 'start.bat debe ejecutar eula-tool ensure');
    assert.ok(startSh.includes('eula-tool.js') && startSh.includes('ensure'), 'start.sh debe ejecutar eula-tool ensure');
    const props = readFileSync(join(instance.dir, 'server.properties'), 'utf8');
    assert.match(props, /online-mode=false/);
    assert.match(props, /enable-rcon=false/);
    assert.match(props, /enable-query=false/);
  }
  assert.ok(result.artifacts.every((a) => a.verified));
});

test('modo manual (autoAcceptEula=false en config) deja eula=false', async () => {
  const root = tempRoot();
  const manifest = fixtureManifest(root);
  const config = fixtureConfig();
  config.autoAcceptEula = false;
  const result = await prepareProfile('paper1122', { rootDir: root, config, manifest, logger: silent });
  assert.equal(result.autoAcceptEula, false);
  for (const instance of result.instances) {
    const eula = readFileSync(join(instance.dir, 'eula.txt'), 'utf8');
    assert.deepEqual(parseEula(eula), { recognized: true, accepted: false, value: 'false' });
  }
});

test('al re-preparar en modo automático, una instancia manual existente pasa a eula=true', async () => {
  const root = tempRoot();
  const manifest = fixtureManifest(root);
  const manualConfig = fixtureConfig();
  manualConfig.autoAcceptEula = false;
  const first = await prepareProfile('paper1122', { rootDir: root, config: manualConfig, manifest, logger: silent, autoAcceptEula: false });
  const lobbyDir = first.instances[0].dir;
  // Simula un start.bat de la versión anterior (solo comprobaba, no aceptaba).
  writeFileSync(join(lobbyDir, 'start.bat'), 'rem version antigua con check\r\n');

  const second = await prepareProfile('paper1122', {
    rootDir: root, config: fixtureConfig(), manifest, logger: silent, autoAcceptEula: true,
  });
  assert.equal(second.autoAcceptEula, true);
  const eula = readFileSync(join(lobbyDir, 'eula.txt'), 'utf8');
  assert.deepEqual(parseEula(eula), { recognized: true, accepted: true, value: 'true' });
  assert.ok(existsSync(join(lobbyDir, 'eula.txt.before-acceptance')), 'debe guardar el respaldo del false anterior');
  const startBat = readFileSync(join(lobbyDir, 'start.bat'), 'utf8');
  assert.ok(startBat.includes('ensure'), 'el start.bat generado se regenera con ensure');
  assert.ok(!startBat.includes('version antigua'));
});

test('resolveAutoAcceptEula: QUENQ_MANUAL_EULA=1 fuerza manual salvo opción explícita', async () => {
  const { resolveAutoAcceptEula } = await import('../src/server-installer.js');
  const previous = process.env.QUENQ_MANUAL_EULA;
  process.env.QUENQ_MANUAL_EULA = '1';
  try {
    assert.equal(resolveAutoAcceptEula({ autoAcceptEula: true }), false);
    assert.equal(resolveAutoAcceptEula({ autoAcceptEula: true }, true), true);
    assert.equal(resolveAutoAcceptEula({ autoAcceptEula: false }, true), true);
  } finally {
    if (previous === undefined) delete process.env.QUENQ_MANUAL_EULA;
    else process.env.QUENQ_MANUAL_EULA = previous;
  }
  assert.equal(resolveAutoAcceptEula({}), true);
  assert.equal(resolveAutoAcceptEula({ autoAcceptEula: false }), false);
});

test('prepareProfile rechaza un artefacto cuyo SHA-256 no coincide', async () => {
  const root = tempRoot();
  const manifest = fixtureManifest(root);
  manifest.profiles.paper1122.artifacts[0].sha256 = '0'.repeat(64);
  await assert.rejects(
    prepareProfile('paper1122', { rootDir: root, config: fixtureConfig(), manifest, logger: silent }),
    /SHA-256 no coincide/,
  );
});

test('verifyProfile detecta ok y missing', async () => {
  const root = tempRoot();
  const manifest = fixtureManifest(root);
  const config = fixtureConfig();
  await prepareProfile('paper1122', { rootDir: root, config, manifest, logger: silent });
  const { rows } = await verifyProfile('paper1122', { rootDir: root, config, manifest });
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.status === 'ok'));
});

test('copyPlugins no sobrescribe versiones distintas ni acepta symlinks', async () => {
  const root = tempRoot();
  const manifest = fixtureManifest(root);
  const config = fixtureConfig();
  await prepareProfile('paper1122', { rootDir: root, config, manifest, logger: silent });

  const srcDir = join(root, 'src-plugins');
  mkdirSync(srcDir);
  writeFileSync(join(srcDir, 'EaglerXServer.jar'), 'VERSION-NUEVA');
  writeFileSync(join(srcDir, 'AuthMe.jar'), 'AUTHME');

  const summary = await copyPlugins('paper1122', srcDir, { rootDir: root, config, manifest, serverId: 'lobby' });
  assert.deepEqual(summary.copied, ['lobby/AuthMe.jar']);
  assert.equal(summary.skippedDifferentVersion.length, 1);
  const pluginsDir = join(root, 'network', 'instances', 'paper1122', 'lobby', 'plugins');
  assert.equal(readFileSync(join(pluginsDir, 'EaglerXServer.jar'), 'utf8'), 'EAGLER-FIXTURE', 'no debe sobrescribir');
  assert.equal(readFileSync(join(pluginsDir, 'AuthMe.jar'), 'utf8'), 'AUTHME');

  // Copia idéntica: se omite sin error.
  const again = await copyPlugins('paper1122', srcDir, { rootDir: root, config, manifest, serverId: 'lobby' });
  assert.equal(again.skippedIdentical.length, 1);

  // Symlink: se rechaza antes de copiar nada nuevo.
  const linkDir = join(root, 'src-link');
  mkdirSync(linkDir);
  writeFileSync(join(linkDir, 'Original.jar'), 'X');
  symlinkSync(join(linkDir, 'Original.jar'), join(linkDir, 'Enlace.jar'));
  await assert.rejects(
    copyPlugins('paper1122', linkDir, { rootDir: root, config, manifest, serverId: 'lobby' }),
    /simbólico/,
  );
  assert.ok(!existsSync(join(pluginsDir, 'Original.jar')));
});

test('renderServerProperties fija puerto Paper y datos básicos', () => {
  const props = renderServerProperties(
    { id: 'creativa', name: 'Creativa', gamemode: 'Creativa', capacity: 40, upstream: 'ws://127.0.0.1:8083/' },
    2,
  );
  assert.match(props, /server-port=25567/);
  assert.match(props, /max-players=40/);
  assert.match(props, /8083/);
});

test('cada mundo tiene su modo real: Lobby aventura, Supervivencia 0, Creativa 1 + plano', () => {
  assert.deepEqual(gamemodeForServer({ id: 'lobby', gamemode: 'Exploración' }), { value: 2, label: 'Aventura (Lobby)' });
  assert.deepEqual(gamemodeForServer({ id: 'supervivencia', gamemode: 'Supervivencia' }), { value: 0, label: 'Supervivencia' });
  assert.deepEqual(gamemodeForServer({ id: 'creativa', gamemode: 'Creativa' }), { value: 1, label: 'Creativa' });
  assert.deepEqual(gamemodeForServer({ id: 'minijuegos' }), { value: 0, label: 'Supervivencia' });

  const lobby = renderServerProperties({ id: 'lobby', name: 'Lobby', gamemode: 'Exploración', capacity: 80, upstream: 'ws://127.0.0.1:8081/' }, 0);
  assert.match(lobby, /^gamemode=2$/m);
  assert.match(lobby, /^level-name=lobby$/m);
  assert.ok(!/^level-type=/m.test(lobby));

  const creative = renderServerProperties({ id: 'creativa', name: 'Creativa', gamemode: 'Creativa', capacity: 40, upstream: 'ws://127.0.0.1:8083/' }, 2);
  assert.match(creative, /^gamemode=1$/m);
  assert.match(creative, /^level-type=FLAT$/m);
});
