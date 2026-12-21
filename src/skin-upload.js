// Subida de la skin desde la página del juego (portal /play).
//
// El navegador manda el PNG elegido por el jugador en base64 y aquí se
// valida y se deja en la carpeta del plugin SkinsPersonalizadas como
// <TuNombre>.png; dentro del juego se aplica con el menú /skin.
// Solo plantillas Minecraft 64x64 (o 64x32), máximo 1 MB, usuarios reales
// (nada de Guest_... ni de nombres con rutas).
import fs from 'node:fs';
import path from 'node:path';

export const SKIN_MAX_BYTES = 1_048_576;
const NOMBRE_RE = /^[A-Za-z0-9_]{3,16}$/;
const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10];

/** Null si buffer es una plantilla de skin válida; si no, el motivo. */
export function pngSkinError(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return 'el archivo está vacío';
  if (buf.length > SKIN_MAX_BYTES) return 'el PNG es demasiado grande (máximo 1 MB)';
  if (buf.length < 33 || PNG_MAGIC.some((byte, i) => buf[i] !== byte)) {
    return 'no es una imagen PNG';
  }
  const ancho = buf.readUInt32BE(16);
  const alto = buf.readUInt32BE(20);
  if (ancho !== 64 || (alto !== 64 && alto !== 32)) {
    return `formato no válido: usa una plantilla Minecraft de 64x64 (o 64x32 antigua) y la tuya es ${ancho}x${alto}`;
  }
  return null;
}

/**
 * Valida { nombreUsuario, pngBase64 } y guarda el PNG como
 * <carpetaSkins>/<nombre>.png. Devuelve { ok, status, ... } pensados para
 * responder tal cual en la ruta POST /api/skins/subir.
 */
export function guardarSkinEnCarpeta({ nombreUsuario, pngBase64, carpetaSkins } = {}) {
  const nombre = String(nombreUsuario ?? '').trim();
  if (!NOMBRE_RE.test(nombre)) {
    return { ok: false, status: 400, error: 'Escribe tu nombre de usuario del juego (3-16 letras, números o _).' };
  }
  if (/^guest_/i.test(nombre)) {
    return { ok: false, status: 400, error: 'Los perfiles Guest_... no guardan skin: entra con tu nombre real.' };
  }
  if (typeof pngBase64 !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(pngBase64)) {
    return { ok: false, status: 400, error: 'No llegó ninguna imagen PNG.' };
  }
  const buf = Buffer.from(pngBase64.replace(/\s+/g, ''), 'base64');
  const errorPng = pngSkinError(buf);
  if (errorPng) {
    return { ok: false, status: 400, error: `Esa imagen no vale como skin: ${errorPng}.` };
  }
  fs.mkdirSync(carpetaSkins, { recursive: true });
  const archivo = `${nombre}.png`;
  fs.writeFileSync(path.join(carpetaSkins, archivo), buf);
  return { ok: true, status: 200, archivo, bytes: buf.length };
}

/**
 * Declaración de skin por URL ("como el nombre, al principio"): el jugador
 * pega al entrar la URL directa de su PNG y el puente 26.2 la guarda en
 * skins-enlace.json para inyectarla en los perfiles sin plugin de servidor.
 * URL vacía = quitar la declaración. Archivo: { nombreMinuscula: urlPng }.
 */
export function guardarEnlaceSkin({ nombreUsuario, url, archivoEnlaces } = {}) {
  const nombre = String(nombreUsuario ?? '').trim();
  if (!NOMBRE_RE.test(nombre)) {
    return { ok: false, status: 400, error: 'Escribe tu nombre de usuario del juego (3-16 letras, números o _).' };
  }
  if (/^guest_/i.test(nombre)) {
    return { ok: false, status: 400, error: 'Los perfiles Guest_... no guardan skin: entra con tu nombre real.' };
  }
  const limpia = String(url ?? '').trim();
  let enlaces = {};
  try {
    const leido = JSON.parse(fs.readFileSync(archivoEnlaces, 'utf8'));
    if (leido && typeof leido === 'object' && !Array.isArray(leido)) enlaces = leido;
  } catch {
    enlaces = {};
  }
  const clave = nombre.toLowerCase();
  if (!limpia) {
    delete enlaces[clave];
  } else {
    if (limpia.length > 300 || !/^https?:\/\//i.test(limpia)) {
      return { ok: false, status: 400, error: 'La URL de la skin debe ser http(s) y corta (máximo 300 caracteres).' };
    }
    enlaces[clave] = limpia;
  }
  fs.mkdirSync(path.dirname(archivoEnlaces), { recursive: true });
  fs.writeFileSync(archivoEnlaces, JSON.stringify(enlaces, null, 2) + '\n');
  return { ok: true, status: 200, clave, url: limpia || null };
}
