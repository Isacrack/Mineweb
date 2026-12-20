// Descarga el jar de Paper 26.2 (build estable mas reciente) en server262/server.jar,
// verificando el SHA-256 que la propia URL de PaperMC (fill) incluye en su ruta.
// API: https://fill.papermc.io/v3/projects/paper/versions/26.2/builds (requiere User-Agent).
// Si la API cambia o la red del centro lo impide, descarga a mano desde
// https://papermc.io/downloads/paper (version 26.2) guardado como server262/server.jar.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(ROOT, '..', 'server262');
const OUT_JAR = path.join(OUT_DIR, 'server.jar');
const VERSION = '26.2';
const API_URL = `https://fill.papermc.io/v3/projects/paper/versions/${VERSION}/builds`;
const USER_AGENT = 'Quenq-server/server262-setup (https://github.com/Isacrack/Quenq-server)';

function manualHint() {
  console.error('Descarga manual: https://papermc.io/downloads/paper (versión 26.2), guardado como server262/server.jar.');
}

async function latestStableJarUrl() {
  const res = await fetch(API_URL, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`La API de PaperMC respondió HTTP ${res.status}`);
  const builds = await res.json();
  if (!Array.isArray(builds)) throw new Error('Respuesta inesperada de la API de PaperMC (no es una lista de builds)');
  const build = builds.find((item) => item.channel === 'STABLE' && item.downloads?.['server:default']?.url);
  if (!build) throw new Error(`Sin build estable de Paper ${VERSION} en la respuesta de PaperMC`);
  return { url: build.downloads['server:default'].url, build: build.id ?? build.build ?? '?' };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { url, build } = await latestStableJarUrl();
  console.log(`Paper ${VERSION} build ${build}: ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok || !res.body) throw new Error(`La descarga respondió HTTP ${res.status}`);

  const tmpJar = `${OUT_JAR}.tmp`;
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const stream = fs.createWriteStream(tmpJar);
  for await (const chunk of res.body) {
    bytes += chunk.length;
    hash.update(chunk);
    stream.write(chunk);
  }
  await new Promise((resolve, reject) => stream.end((err) => (err ? reject(err) : resolve())));

  const sha256 = hash.digest('hex');
  const expected = url.match(/\/objects\/([0-9a-f]{64})\//i)?.[1];
  if (expected && expected.toLowerCase() !== sha256) {
    fs.rmSync(tmpJar, { force: true });
    throw new Error(`SHA-256 no coincide (esperado ${expected}, obtenido ${sha256}); descarga descartada`);
  }
  if (fs.existsSync(OUT_JAR)) fs.copyFileSync(OUT_JAR, `${OUT_JAR}.prev`);
  fs.renameSync(tmpJar, OUT_JAR);
  console.log(`Guardado ${OUT_JAR} (${(bytes / 1024 / 1024).toFixed(1)} MB, SHA-256 ${sha256}${expected ? ' verificado' : ''}).`);
  console.log('Siguiente paso: server262\\start.bat con Java 25 (portable java25\\ del paquete o IES_CRAFT_JAVA), aceptar la EULA la primera vez.');
}

main().catch((error) => {
  console.error(`No se pudo descargar Paper ${VERSION}: ${error.message}`);
  manualHint();
  process.exit(1);
});
