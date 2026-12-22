// Descarga el servidor Bedrock oficial (BDS) en bedrock-server/, para
// jugar a la Bedrock (cronus) en la LAN: el portal hace de relay
// (__cronus) y el BDS pone el mundo en el puerto UDP 19132.
//
// La página oficial enlaza el zip de la última versión; se localiza con
// una expresión regular y se baja tal cual (Mojang no publica hash
// estable, así que se imprime el SHA-256 de lo descargado). Si la red del
// centro lo impide, descarga a mano el zip desde
// https://www.minecraft.net/en-us/download/server/bedrock y descomprime
// en bedrock-server/. Arrancar con bedrock_server.exe (su ventana debe
// quedar abierta mientras se juegue) y permitir el UDP 19132 en el
// firewall de Windows la primera vez.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'bedrock-server');
const OUT_EXE = path.join(OUT_DIR, 'bedrock_server.exe');
const PAGE_URL = 'https://www.minecraft.net/en-us/download/server/bedrock';
const USER_AGENT = 'Quenq-server/bedrock-lan (https://github.com/Isacrack/Quenq-server)';

function manualHint() {
  console.error(`Descarga manual: ${PAGE_URL} (zip de Windows), descomprimido en bedrock-server/.`);
}

export function findBdsUrl(html) {
  const m = /https:\/\/[^\s"'<>]*bedrock-server-[\d.]+\.zip/i.exec(String(html));
  return m ? m[0] : null;
}

async function descargarEn() {
  const res = await fetch(PAGE_URL, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`La página de BDS respondió HTTP ${res.status}`);
  const url = findBdsUrl(await res.text());
  if (!url) throw new Error('No se encontró el enlace bedrock-server-*.zip en la página oficial');
  console.log(`Servidor Bedrock: ${url}`);
  const respuesta = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!respuesta.ok || !respuesta.body) throw new Error(`La descarga respondió HTTP ${respuesta.status}`);
  const tmp = path.join(OUT_DIR, 'bedrock-server.zip.tmp');
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const stream = fs.createWriteStream(tmp);
  for await (const chunk of respuesta.body) {
    bytes += chunk.length;
    hash.update(chunk);
    stream.write(chunk);
  }
  await new Promise((resolve, reject) => stream.on('finish', resolve).on('error', reject).end());
  console.log(`SHA-256 de la descarga: ${hash.digest('hex')} (${bytes.toLocaleString('es-ES')} bytes).`);
  return tmp;
}

export async function main(argv = process.argv.slice(2)) {
  const force = argv.includes('--force');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (fs.existsSync(OUT_EXE) && !force) {
    console.log(`El BDS ya está instalado en ${OUT_EXE}. Usa --force para re-descargarlo.`);
    return;
  }
  let tmp = null;
  try {
    tmp = await descargarEn();
    // Conservar tu server.properties si ya existía: el zip trae el de fábrica.
    const propiedades = path.join(OUT_DIR, 'server.properties');
    const copiaPrevia = fs.existsSync(propiedades) ? fs.readFileSync(propiedades) : null;
    new AdmZip(tmp).extractAllTo(OUT_DIR, true);
    if (copiaPrevia) fs.writeFileSync(propiedades, copiaPrevia);
    console.log(`Servidor Bedrock instalado en ${OUT_DIR}.`);
    console.log('Arranca con bedrock_server.exe de esa carpeta (deja su ventana abierta) y permite el UDP 19132 en el firewall si lo pregunta.');
    console.log('En el juego (Bedrock): Multijugador -> Añadir servidor -> IP de este PC y puerto 19132.');
  } catch (error) {
    manualHint();
    throw error;
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1])
      && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isMain) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}
