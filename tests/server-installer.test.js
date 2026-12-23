import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import AdmZip from 'adm-zip';
import { decodeEulaBuffer, parseEulaText, readEula, ensureCanonicalTrue } from '../scripts/eula-tool.js';
import {
  SetupError,
  safeRelative,
  validateManifest,
  sha256Buffer,
  verifyFile,
  serverProperties,
  hardenAuthMeConfig,
  windowsStartScript,
  unixStartScript,
  copyUserPlugins,
  preparePayload,
  verifyInstallation
} from '../src/server-installer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await fsp.readFile(path.join(ROOT, 'network', 'manifest.json'), 'utf8'));
const portalConfig = JSON.parse(await fsp.readFile(path.join(ROOT, 'config', 'servers.json'), 'utf8'));

async function temporaryDirectory(t) {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'ies-craft-installer-'));
  t.after(() => fsp.rm(directory, { recursive: true, force: true }));
  return directory;
}

test('el manifiesto es válido y sus puertos coinciden con el portal', () => {
  validateManifest(manifest);
  for (const instance of manifest.instances) {
    const server = portalConfig.servers.find((item) => item.id === instance.id);
    assert.ok(server, `Falta ${instance.id} en el portal`);
    assert.equal(Number(new URL(server.upstream).port), instance.port);
    assert.equal(server.publicPath, `/gateway/${instance.id}`);
  }
});

test('el manifiesto rechaza rutas de salida inseguras', () => {
  const copy = structuredClone(manifest);
  copy.profiles.paper188.files[0].dest = '../paper.jar';
  assert.throws(() => validateManifest(copy), SetupError);
  assert.throws(() => safeRelative('/tmp/paper.jar'), SetupError);
  assert.throws(() => safeRelative('plugins/../paper.jar'), SetupError);
});

test('el manifiesto admite descargas URL dentro de un perfil con archivo', () => {
  const copy = structuredClone(manifest);
  copy.profiles.paper1122.files.push({
    url: 'https://example.com/Extra.jar',
    cacheName: 'Extra.jar',
    dest: 'plugins/Extra.jar',
    size: 3,
    sha256: 'a'.repeat(64)
  });
  assert.doesNotThrow(() => validateManifest(copy));

  const mixed = structuredClone(copy);
  mixed.profiles.paper1122.files.at(-1).source = 'plugins/Extra.jar';
  assert.throws(() => validateManifest(mixed), SetupError);

  const noCache = structuredClone(copy);
  delete noCache.profiles.paper1122.files.at(-1).cacheName;
  assert.throws(() => validateManifest(noCache), SetupError);
});

test('las propiedades mantienen backends privados, whitelist desactivada y límites conservadores', () => {
  const properties = serverProperties(manifest.instances[0]);
  assert.match(properties, /server-ip=127\.0\.0\.1/);
  assert.match(properties, /server-port=8082/);
  assert.match(properties, /white-list=false/);
  assert.match(properties, /view-distance=4/);
  assert.match(properties, /enable-rcon=false/);
});

test('AuthMe se endurece sin conservar la contraseña de ejemplo', () => {
  const sample = [
    "mySQLPassword: '12345'",
    'maxRegPerIp: 0',
    'maxLoginPerIp: 0',
    'maxJoinPerIp: 0',
    'minPasswordLength: 5',
    'passwordHash: SHA256',
    'displayOtherAccounts: true',
    'useWelcomeMessage: true',
    ''
  ].join('\n');
  const password = 'a'.repeat(48);
  const result = hardenAuthMeConfig(sample, password);
  assert.match(result, /maxRegPerIp: 1/);
  assert.match(result, /maxLoginPerIp: 3/);
  assert.match(result, /maxJoinPerIp: 5/);
  assert.match(result, /minPasswordLength: 10/);
  assert.match(result, /passwordHash: BCRYPT/);
  assert.match(result, /displayOtherAccounts: false/);
  assert.equal(result.includes('12345'), false);
  assert.ok(result.includes(password));
});

test('los arrancadores exigen confirmación EULA y leen UTF-8/UTF-16 sin activar false', async (t) => {
  const instance = manifest.instances[0];
  const windows = windowsStartScript(instance);
  for (const script of [windows, unixStartScript(instance), windowsStartScript(instance, true)]) {
    assert.ok(script.includes('eula=true'));
    assert.equal(script.includes('com.mojang.eula.agree'), false);
    assert.equal(script.includes('-Dcom.mojang.eula'), false);
  }
  assert.ok(windows.includes('node "%EULA_TOOL%" is-true "eula.txt"'));
  assert.ok(windows.includes('scripts\\eula-tool.js'));
  assert.match(windows, /set \/p "EULA_RESPONSE=/);
  assert.ok(windows.includes('if not "%EULA_RESPONSE%"=="SI ACEPTO LA EULA"'));
  assert.ok(windows.includes(':eula_cancelled'));
  assert.ok(windows.includes('eula.txt.before-acceptance'));
  assert.ok(windows.includes('goto start_java'));
  assert.ok(windows.includes('..\\..\\..\\..\\java17\\bin\\java.exe'));
  assert.match(unixStartScript(instance), /grep -qx 'eula=true'/);

  const launcher = await fsp.readFile(path.join(ROOT, 'SERVIDORES-WINDOWS.bat'), 'utf8');
  assert.ok(launcher.includes('call :askprofile paper1122'));
  assert.ok(launcher.includes('call :askprofile paper188'));
  assert.ok(launcher.includes('node "%EULA_TOOL%" is-true'));
  assert.ok(launcher.includes('set /p "EULA_RESPONSE='));
  assert.ok(launcher.includes('SI ACEPTO LA EULA'));
  assert.ok(launcher.includes('Ningun eula.txt se ha modificado'));
  assert.ok(launcher.includes('if "%OP%"=="11" goto eula1122'));
  assert.ok(launcher.includes('if "%OP%"=="12" goto eula188'));
  assert.ok(launcher.includes('if "%OP%"=="13" goto start262'));
  assert.ok(launcher.includes('if "%OP%"=="14" goto bridge262'));
  assert.ok(launcher.includes('if "%OP%"=="10" goto prep262'));
  assert.ok(launcher.includes('10. Preparar servidor 26.2'));
  assert.ok(launcher.includes(':start262'));
  assert.ok(launcher.includes(':bridge262'));
  assert.ok(launcher.includes(':prep262'));
  assert.ok(launcher.includes('server262\\server.jar'));
  assert.ok(launcher.includes('public\\client\\v262\\index.html'));
  const start262 = await fsp.readFile(path.join(ROOT, 'server262', 'start.bat'), 'utf8');
  assert.ok(start262.includes('^(version 26.2^) guardado como server.jar'));
  assert.ok(launcher.includes('ws://IP-del-PC:8081'));
  assert.ok(start262.includes('..\\java25\\bin\\java.exe'));
  assert.ok(launcher.includes('java25\\bin\\java.exe'));
  const block11 = launcher.split(':eula1122')[1]?.split(':eula188')[0] || '';
  const block12 = launcher.split(':eula188')[1]?.split(':verify')[0] || '';
  assert.ok(block11.includes('call :askprofile paper1122'));
  assert.ok(block12.includes('call :askprofile paper188'));
  assert.equal(block11.includes(':startall'), false);
  assert.equal(block12.includes(':startall'), false);
  assert.equal(launcher.includes('com.mojang.eula.agree'), false);

  const temporary = await temporaryDirectory(t);
  const utf8Bom = path.join(temporary, 'utf8-bom.txt');
  await fsp.writeFile(utf8Bom, Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('# comentario\r\neula=false\r\n', 'utf8')
  ]));
  assert.deepEqual(await readEula(utf8Bom), { value: false, canonical: true });

  const utf16False = path.join(temporary, 'utf16-false.txt');
  await fsp.writeFile(utf16False, Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('# comentario\r\n EULA = false \r\n', 'utf16le')
  ]));
  assert.deepEqual(await readEula(utf16False), { value: false, canonical: false });
  const cliFalse = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'eula-tool.js'), 'is-false', utf16False], { encoding: 'utf8' });
  assert.equal(cliFalse.status, 0, cliFalse.stderr);
  const cliTrue = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'eula-tool.js'), 'is-true', utf16False], { encoding: 'utf8' });
  assert.equal(cliTrue.status, 1, cliTrue.stderr);

  const bigEndianBody = Buffer.from('eula=true\r\n', 'utf16le');
  bigEndianBody.swap16();
  const utf16True = path.join(temporary, 'utf16-be-true.txt');
  await fsp.writeFile(utf16True, Buffer.concat([Buffer.from([0xfe, 0xff]), bigEndianBody]));
  assert.deepEqual(await readEula(utf16True), { value: true, canonical: true });
  assert.deepEqual(parseEulaText(' EULA = TRUE '), { value: true, canonical: false });
  assert.throws(() => parseEulaText('eula=false\neula=true'), /exactamente una/);
  assert.throws(() => parseEulaText('eula=yes'), /no reconocida/);

  const noncanonicalTrue = path.join(temporary, 'true-con-espacios.txt');
  await fsp.writeFile(noncanonicalTrue, ' EULA = TRUE \r\n', 'utf8');
  const normalized = await ensureCanonicalTrue(noncanonicalTrue);
  assert.equal(normalized.matches, true);
  assert.equal(normalized.changed, true);
  assert.deepEqual(await readEula(noncanonicalTrue), { value: true, canonical: true });
  assert.match(await fsp.readFile(`${noncanonicalTrue}.before-normalization`, 'utf8'), /TRUE/);

  const falseBefore = await fsp.readFile(utf16False);
  assert.deepEqual(await ensureCanonicalTrue(utf16False), { matches: false, changed: false });
  assert.deepEqual(await fsp.readFile(utf16False), falseBefore);
});

test('la copia de plugins ignora documentos y no sobrescribe componentes base', async (t) => {
  const root = await temporaryDirectory(t);
  const source = path.join(root, 'source');
  const destination = path.join(root, 'destination');
  await fsp.mkdir(source);
  await fsp.writeFile(path.join(source, 'Ejemplo.jar'), 'plugin');
  await fsp.writeFile(path.join(source, 'LEEME.txt'), 'documentación');
  const first = await copyUserPlugins(source, destination, ['EaglerXServer.jar']);
  assert.deepEqual(first.copied, ['Ejemplo.jar']);
  assert.deepEqual(first.ignored, ['LEEME.txt']);
  const second = await copyUserPlugins(source, destination, ['EaglerXServer.jar']);
  assert.deepEqual(second.existing, ['Ejemplo.jar']);
  await fsp.writeFile(path.join(source, 'EaglerXServer.jar'), 'no permitido');
  await assert.rejects(copyUserPlugins(source, destination, ['EaglerXServer.jar']), /reservado/);
});

test('la copia de plugins rechaza una versión distinta ya instalada', async (t) => {
  const root = await temporaryDirectory(t);
  const source = path.join(root, 'source');
  const destination = path.join(root, 'destination');
  await fsp.mkdir(source);
  await fsp.mkdir(destination);
  await fsp.writeFile(path.join(source, 'Ejemplo.jar'), 'nuevo');
  await fsp.writeFile(path.join(destination, 'Ejemplo.jar'), 'anterior');
  await assert.rejects(copyUserPlugins(source, destination), /versión distinta/);
  assert.equal(await fsp.readFile(path.join(destination, 'Ejemplo.jar'), 'utf8'), 'anterior');
});

test('prepara una plantilla ZIP desde caché y verifica cada archivo interno', async (t) => {
  const root = await temporaryDirectory(t);
  const cache = path.join(root, 'cache');
  const payload = path.join(root, 'payload');
  await fsp.mkdir(cache);
  const data = Buffer.from('contenido del plugin de prueba');
  const zip = new AdmZip();
  zip.addFile('paquete/plugins/Ejemplo.jar', data);
  const archive = zip.toBuffer();
  await fsp.writeFile(path.join(cache, 'template.zip'), archive);
  const profile = {
    archive: {
      url: 'https://example.com/template.zip',
      cacheName: 'template.zip',
      prefix: 'paquete/',
      size: archive.length,
      sha256: sha256Buffer(archive)
    },
    files: [{
      source: 'plugins/Ejemplo.jar',
      dest: 'plugins/Ejemplo.jar',
      size: data.length,
      sha256: sha256Buffer(data)
    }]
  };
  await preparePayload(profile, cache, payload);
  assert.deepEqual(await fsp.readFile(path.join(payload, 'plugins', 'Ejemplo.jar')), data);
});

test('preparePayload mezcla archivos del paquete y descargas URL verificadas', async (t) => {
  const root = await temporaryDirectory(t);
  const cache = path.join(root, 'cache');
  const payload = path.join(root, 'payload');
  await fsp.mkdir(cache);
  const data = Buffer.from('contenido del archivo');
  const zip = new AdmZip();
  zip.addFile('paquete/plugins/Base.jar', data);
  const archive = zip.toBuffer();
  await fsp.writeFile(path.join(cache, 'template.zip'), archive);
  const remote = Buffer.from('contenido remoto verificado');
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => new Response(remote);
  const profile = {
    archive: {
      url: 'https://example.com/template.zip',
      cacheName: 'template.zip',
      prefix: 'paquete/',
      size: archive.length,
      sha256: sha256Buffer(archive)
    },
    files: [
      {
        source: 'plugins/Base.jar',
        dest: 'plugins/Base.jar',
        size: data.length,
        sha256: sha256Buffer(data)
      },
      {
        url: 'https://example.com/Extra.jar',
        cacheName: 'Extra.jar',
        dest: 'plugins/Extra.jar',
        size: remote.length,
        sha256: sha256Buffer(remote)
      }
    ]
  };
  await preparePayload(profile, cache, payload);
  assert.deepEqual(await fsp.readFile(path.join(payload, 'plugins', 'Base.jar')), data);
  assert.deepEqual(await fsp.readFile(path.join(payload, 'plugins', 'Extra.jar')), remote);
});

test('verifica tamaño y SHA-256, y omite solo los archivos mutables declarados', async (t) => {
  const root = await temporaryDirectory(t);
  const file = path.join(root, 'paper.jar');
  const data = Buffer.from('paper de prueba');
  await fsp.writeFile(file, data);
  const expected = { size: data.length, sha256: sha256Buffer(data) };
  assert.equal(await verifyFile(file, expected), expected.sha256);
  await fsp.writeFile(file, 'modificado');
  await assert.rejects(verifyFile(file, expected), /Tamaño incorrecto|SHA-256 incorrecto/);

  const instance = path.join(root, 'instancia');
  await fsp.mkdir(instance);
  await fsp.writeFile(path.join(instance, 'paper.jar'), data);
  await fsp.writeFile(path.join(instance, 'config.yml'), 'editable');
  const count = await verifyInstallation(instance, {
    files: [
      { dest: 'paper.jar', ...expected },
      { dest: 'config.yml', size: 999, sha256: '0'.repeat(64), mutable: true }
    ]
  });
  assert.equal(count, 1);
});

test('el menú de Windows ofrece descargar todas las versiones extra (opción 15)', async () => {
  const launcher = await fsp.readFile(path.join(ROOT, 'SERVIDORES-WINDOWS.bat'), 'utf8');
  assert.match(launcher, /15\. Descargar todas las versiones extra/);
  assert.match(launcher, /goto clientesextra/);
  for (const id of ['v152', 'v1122', 'v1122w', 'v188w']) {
    assert.ok(launcher.includes(`--variant ${id}`), id);
  }
});

test('el paquete de la Release instala todas las versiones en el ZIP de Windows', async () => {
  const workflow = await fsp.readFile(path.join(ROOT, '.github', 'workflows', 'paquete-windows.yml'), 'utf8');
  for (const id of ['v152', 'v188w', 'v1122', 'v1122w']) {
    assert.ok(workflow.includes(`--variant ${id}`), id);
    assert.ok(workflow.includes(`public/client/${id}/index.html`), id);
  }
  // Java portable dentro del ZIP: JRE 17/25 de Temurin verificados por SHA-256.
  assert.ok(workflow.includes('api.adoptium.net/v3/assets/feature_releases/'));
  assert.ok(workflow.includes('sha256sum -c'));
  assert.ok(workflow.includes('stage/IES-Craft/java17/bin/java.exe'));
  assert.ok(workflow.includes('stage/IES-Craft/java25/bin/java.exe'));
  assert.ok(workflow.includes('Node y Java incluidos'));
});

test('el respaldo de GitHub Pages publica el HTML de cada versión sin servidor local', async () => {
  const workflow = await fsp.readFile(path.join(ROOT, '.github', 'workflows', 'github-pages.yml'), 'utf8');
  assert.ok(workflow.includes('actions/upload-pages-artifact'));
  assert.ok(workflow.includes('actions/deploy-pages'));
  const htmlPaths = {
    v188: 'public/client/index.html',
    v262: 'public/client/v262/index.html',
    vbv: 'public/client/vbv/index.html',
    v152: 'public/client/v152/index.html',
    v188w: 'public/client/v188w/index.html',
    v1122: 'public/client/v1122/index.html',
    v1122w: 'public/client/v1122w/index.html'
  };
  for (const [id, ruta] of Object.entries(htmlPaths)) {
    assert.ok(workflow.includes(`test -f ${ruta}`), id);
    assert.ok(workflow.includes(`cp ${ruta} _site/${id}/index.html`), id);
  }
  const landing = await fsp.readFile(path.join(ROOT, 'pages', 'index.html'), 'utf8');
  for (const id of ['v188', 'v262', 'vbv', 'v152', 'v188w', 'v1122', 'v1122w']) {
    assert.ok(landing.includes(`href="${id}/"`), id);
    // La URL completa visible en la tarjeta, lista para copiar.
    assert.ok(landing.includes(`https://isacrack.github.io/Quenq-server/${id}/`), id);
  }
  // VBV no va versionado, pero sus mods de ejemplo si (son KB) y el
  // service worker se versiona por commit en cada despliegue.
  assert.ok(workflow.includes('cp public/vbv-mods/*.zip _site/vbv-mods/'), 'Pages publica los mods VBV de ejemplo');
  assert.ok(workflow.includes('pages/sw.js > _site/sw.js'), 'Pages publica el service worker');
  assert.ok(workflow.includes('__IES_CACHE_VERSION__'), 'la cache del SW se versiona por despliegue');
  assert.ok(landing.includes('id="lista-instancias"'), 'la portada crea instancias zeus');
  assert.ok(landing.includes("register('sw.js')"), 'la portada registra el service worker');
});

test('las versiones se listan de la mas nueva a la mas vieja y estan todas', async () => {
  // Portal (/play): el orden lo manda el array clientVariants de server.js.
  const servidor = await fsp.readFile(path.join(ROOT, 'server.js'), 'utf8');
  const bloque = servidor.slice(
    servidor.indexOf('const clientVariants'),
    servidor.indexOf('// LAN al instante')
  );
  const ordenPortal = [...bloque.matchAll(/(?:id: '|ownClientEntry\(')([a-z0-9]+)/g)].map((m) => m[1]);
  assert.deepEqual(
    ordenPortal,
    ['v264', 'v263', 'v262', 'vbv', 'vbedrock', 'v1122w', 'v1122', 'v188w', 'v188', 'quenq', 'v152'],
    'portal: 26.4, 26.3, 26.2, VBV 26.4, Bedrock, 1.12.2, 1.8.8 y 1.5.2 (WASM-GC antes que JS)'
  );
  // Todas las instalables (scripts/download-client.js) estan en el portal.
  for (const id of ['v188', 'v262', 'v263', 'v264', 'vbv', 'vbedrock', 'v152', 'v188w', 'v1122', 'v1122w']) {
    assert.ok(ordenPortal.includes(id), `el portal ofrece ${id}`);
  }
  // Pagina de Pages: mismas tarjetas en el mismo orden (sin la pestana
  // quenq-server, que alli es la misma 1.8.8: lo explica la nota final).
  const landing = await fsp.readFile(path.join(ROOT, 'pages', 'index.html'), 'utf8');
  const ordenPaginas = [...landing.matchAll(/<a class="card" href="(v[0-9a-z]+)\/"/g)].map((m) => m[1]);
  assert.deepEqual(
    ordenPaginas,
    ['v264', 'v263', 'v262', 'vbv', 'vbedrock', 'v1122w', 'v1122', 'v188w', 'v188', 'v152'],
    'Pages: las versiones desplegadas (VBV tras la 26.2), de la mas nueva a la mas vieja'
  );
});
