// Construye public/client/vbedrock/cronus-music.zip para la Bedrock
// (cronus) desde las EPK de música externa de la 26.2 (music*.epk).
//
// Cronus busca ese zip junto a su página (o en la URL de ?music=) y lee de
// él, por rangos, los .ogg que le faltan. Su manifiesto pide cada tema por
// su ruta completa de paquete de recursos
// (assets/assets/resource_packs/vanilla_music/sounds/music/...) y el zip
// se registra con el prefijo `assets/`, asi que el NOMBRE dentro del zip
// debe ser `assets/resource_packs/vanilla_music/sounds/music/...` (sin el
// primer `assets/`). Sin ese prefijo cronus encuentra el zip pero ningun
// tema casa y se queda en silencio. Nuestras EPK traen los temas con
// rutas de Java moderna (1.21+); este script los mapea a las rutas
// Bedrock (relativas a sounds/) y les añade ese prefijo:
////
//   sounds/records/X.ogg              -> sounds/music/game/records/X.ogg
//                                        (pigstep.ogg -> pigstep_master.ogg)
//   sounds/music/menu/<tema>.ogg      -> sounds/music/menu/menuN.ogg (orden)
//   sounds/music/game/creative/<tema> -> .../creative/creativeN.ogg (orden)
//   sounds/music/game/end/alpha.ogg   -> .../end/credits.ogg
//   sounds/music/game/end/the_end.ogg -> .../end/end.ogg
//   sounds/music/game/nether/**       -> .../nether/<tema|netherN>.ogg
//   sounds/music/game/swamp/<tema>    -> .../game/<tema>.ogg
//   sounds/music/game/oxygene.ogg     -> .../game/wet_hands.ogg
//   resto de sounds/music/**          -> tal cual
//   key.ogg (solo Java)               -> se omite
//
// El zip se escribe con método STORE (sin comprimir): los .ogg ya vienen
// comprimidos y cronus lee cada tema por rangos del zip. No se versiona
// en git (ocupa lo mismo que las EPK): lo genera el instalador de la
// Bedrock (`npm run client:update:vbedrock`), este script a mano
// (`npm run music:cronus`) y el workflow de GitHub Pages.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EPKS_MUSICA = ['music.epk', 'music2.epk', 'music3.epk', 'music4.epk'];
export const DIR_EPK_DEFECTO = path.join(ROOT, 'public', 'client', 'v262');
export const SALIDA_DEFECTO = path.join(ROOT, 'public', 'client', 'vbedrock', 'cronus-music.zip');

// Prefijo del nombre dentro del zip: el manifiesto de cronus pide
// `assets/assets/resource_packs/vanilla_music/<ruta>` y sus entradas del
// zip se registran como `assets/<nombre en el zip>`.
export const PREFIJO_ZIP_CRONUS = 'assets/resource_packs/vanilla_music/';

// Nombre completo de la entrada en el zip para una ruta Java, o null.
export function entradaZipDe(rutaJava, ordenes) {
  const destino = rutaBedrockDe(rutaJava, ordenes);
  return destino ? PREFIJO_ZIP_CRONUS + destino : null;
}

// CRC32 (tabla) para el zip y para verificar los FILE del EPK.
const TABLA_CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Lector mínimo de EPK v2 (comp 'G'): devuelve Map ruta -> Buffer (solo .ogg).
export function parsearEpkMusica(rutaArchivo) {
  const data = fs.readFileSync(rutaArchivo);
  if (data.subarray(0, 8).toString('ascii') !== 'EAGPKG$$') {
    throw new Error(`${path.basename(rutaArchivo)}: no es un EPK`);
  }
  let off = 8;
  const u8 = () => data[off++];
  const u16 = () => { const v = data.readUInt16BE(off); off += 2; return v; };
  const u32 = () => { const v = data.readUInt32BE(off); off += 4; return v; };
  const vlen = u8(); off += vlen; // versión
  const nlen = u8(); off += nlen; // nombre
  const clen = u16(); off += clen; // comentario
  off += 8; // timestamp
  u32(); // count
  if (String.fromCharCode(u8()) !== 'G') throw new Error(`${path.basename(rutaArchivo)}: se esperaba comp 'G'`);
  const inner = zlib.gunzipSync(data.subarray(off, data.length - 8));
  const oggs = new Map();
  let o = 0;
  for (;;) {
    const tag = inner.subarray(o, o + 4).toString('ascii');
    o += 4;
    if (tag === 'END$') break;
    if (tag === 'HEAD') {
      o += 1 + inner[o] + 4;
      o += inner.readUInt32BE(o - 4) + 1;
      continue;
    }
    if (tag !== 'FILE') throw new Error(`${rutaArchivo}: registro desconocido ${tag}`);
    const plen = inner[o++];
    const ruta = inner.subarray(o, o + plen).toString('utf-8');
    o += plen;
    const tam = inner.readUInt32BE(o); o += 4;
    const crc = inner.readUInt32BE(o); o += 4;
    const contenido = inner.subarray(o, o + tam - 5);
    if (crc32(contenido) !== crc) throw new Error(`${ruta}: CRC del EPK no coincide`);
    if (ruta.endsWith('.ogg')) oggs.set(ruta, Buffer.from(contenido));
    o += tam - 5 + 2;
  }
  return oggs;
}

// Órdenes 1..N para los temas cuyo nombre Bedrock es correlativo.
export function crearOrdenes(rutas) {
  const asignar = (prefijo) => {
    const mapa = new Map();
    for (const ruta of rutas.filter((r) => r.startsWith(prefijo)).sort()) {
      mapa.set(ruta, mapa.size + 1);
    }
    return mapa;
  };
  const menu = asignar('assets/minecraft/sounds/music/menu/');
  const creative = asignar('assets/minecraft/sounds/music/game/creative/');
  const netherFijos = new Set(['chrysopoeia.ogg', 'rubedo.ogg', 'so_below.ogg']);
  const nether = new Map();
  for (const ruta of rutas
    .filter((r) => r.startsWith('assets/minecraft/sounds/music/game/nether/'))
    .filter((r) => !netherFijos.has(path.posix.basename(r)))
    .sort()) {
    nether.set(ruta, nether.size + 1);
  }
  return { menu, creative, nether };
}

// Ruta Bedrock (nombre dentro del zip) para un .ogg de nuestras EPK, o
// null si no tiene equivalente en la Bedrock.
export function rutaBedrockDe(rutaJava, ordenes) {
  const rel = rutaJava.replace(/^assets\/minecraft\//, '');
  if (!rel.endsWith('.ogg')) return null;
  const base = path.posix.basename(rel);
  if (rel.startsWith('sounds/records/')) {
    return 'sounds/music/game/records/' + (base === 'pigstep.ogg' ? 'pigstep_master.ogg' : base);
  }
  if (rel.startsWith('sounds/music/menu/')) {
    return `sounds/music/menu/menu${ordenes.menu.get(rutaJava)}.ogg`;
  }
  if (rel.startsWith('sounds/music/game/creative/')) {
    return `sounds/music/game/creative/creative${ordenes.creative.get(rutaJava)}.ogg`;
  }
  if (rel === 'sounds/music/game/end/alpha.ogg') return 'sounds/music/game/end/credits.ogg';
  if (rel === 'sounds/music/game/end/the_end.ogg') return 'sounds/music/game/end/end.ogg';
  if (rel.startsWith('sounds/music/game/nether/')) {
    if (ordenes.nether.has(rutaJava)) return `sounds/music/game/nether/nether${ordenes.nether.get(rutaJava)}.ogg`;
    return 'sounds/music/game/nether/' + base;
  }
  if (rel.startsWith('sounds/music/game/swamp/')) return 'sounds/music/game/' + base;
  if (rel === 'sounds/music/game/oxygene.ogg') return 'sounds/music/game/wet_hands.ogg';
  if (rel === 'sounds/music/game/key.ogg') return null;
  if (rel.startsWith('sounds/music/')) return rel;
  return null;
}

// Zip STORE (método 0) con cabeceras locales + directorio central.
export function construirZipStore(entradas) {
  const partes = [];
  const central = [];
  let offset = 0;
  const dosFecha = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const { nombre, datos } of entradas) {
    const nombreBuf = Buffer.from(nombre, 'utf8');
    const crc = crc32(datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(dosFecha, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(datos.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(nombreBuf.length, 26);
    local.writeUInt16LE(0, 28);
    partes.push(local, nombreBuf, datos);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(dosFecha, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(datos.length, 20);
    cen.writeUInt32LE(datos.length, 24);
    cen.writeUInt16LE(nombreBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nombreBuf);
    offset += local.length + nombreBuf.length + datos.length;
  }
  const inicioCentral = offset;
  const cuerpoCentral = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entradas.length, 8);
  eocd.writeUInt16LE(entradas.length, 10);
  eocd.writeUInt32LE(cuerpoCentral.length, 12);
  eocd.writeUInt32LE(inicioCentral, 16);
  return Buffer.concat([...partes, cuerpoCentral, eocd]);
}

export function buildCronusMusic({ directorioEpks = DIR_EPK_DEFECTO, salida = SALIDA_DEFECTO } = {}) {
  const oggs = new Map();
  let encontrados = 0;
  for (const nombre of EPKS_MUSICA) {
    const ruta = path.join(directorioEpks, nombre);
    if (!fs.existsSync(ruta)) continue;
    encontrados++;
    for (const [rutaOgg, datos] of parsearEpkMusica(ruta)) {
      if (!oggs.has(rutaOgg)) oggs.set(rutaOgg, datos);
    }
  }
  if (!encontrados) {
    throw new Error(
      `No hay EPK de música en ${directorioEpks}. Instala antes la 26.2: npm run client:update:v262`
    );
  }
  const ordenes = crearOrdenes([...oggs.keys()]);
  const entradas = [];
  const vistos = new Set();
  for (const [rutaJava, datos] of oggs) {
    const destino = rutaBedrockDe(rutaJava, ordenes);
    if (!destino || vistos.has(destino)) continue;
    vistos.add(destino);
    entradas.push({ nombre: PREFIJO_ZIP_CRONUS + destino, datos });
  }
  entradas.sort((a, b) => a.nombre.localeCompare(b.nombre));
  const zip = construirZipStore(entradas);
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  fs.writeFileSync(salida, zip);
  return { ficheros: entradas.length, bytes: zip.length, destino: salida, origenes: oggs.size };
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
  try {
    const r = buildCronusMusic(process.argv[2] ? { salida: path.resolve(process.argv[2]) } : {});
    console.log(`cronus-music.zip: ${r.ficheros} temas desde ${r.origenes} .ogg de las EPK (${r.bytes.toLocaleString('es-ES')} bytes) en ${r.destino}`);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}
