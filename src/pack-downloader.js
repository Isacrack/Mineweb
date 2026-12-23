// Descargador de texture packs desde Modrinth y CurseForge para el portal.
//
// - Modrinth: API pública sin clave (con User-Agent identificativo).
// - CurseForge: necesita clave API en `x-api-key` (CURSEFORGE_API_KEY en el
//   entorno del servidor); sin clave se avisa claramente en la página.
// - La descarga se resuelve SIEMPRE en el servidor desde (fuente, id,
//   versionId) contra las APIs oficiales: el navegador nunca manda URLs
//   arbitrarias que el portal tenga que abrir (sin SSRF).
// - Los ZIP quedan en packs/ del portal y se sirven en /packs/<archivo>
//   para pegarlos donde el juego pide la dirección del pack.
import fs from 'node:fs';
import path from 'node:path';

export const PACK_MAX_BYTES = 100 * 1024 * 1024;
const AGENTE = 'IESCraft-Portal/1.0 (portal educativo en LAN)';

/**
 * Versión del juego por defecto (zeus 26.2) contra la que se marcan los
 * packs compatibles cuando el cliente no pide otra. Cada cliente zeus pide
 * la suya (26.3, 26.4...) con el parámetro `versionObjetivo`.
 */
export const VERSION_JUEGO_OBJETIVO = '26.2';

/** Versión objetivo saneada: texto `N.N` recortado; si no vale, la de defecto. */
export function normalizarVersionObjetivo(versionObjetivo) {
  const s = String(versionObjetivo ?? '').trim();
  return /^\d+\.\d+$/.test(s) ? s : VERSION_JUEGO_OBJETIVO;
}

export function esVersionJuegoCompatible(version, objetivo = VERSION_JUEGO_OBJETIVO) {
  const s = String(version ?? '').trim().toLowerCase();
  const o = String(objetivo ?? '').trim().toLowerCase();
  return !!o && (s === o || s.startsWith(`${o}.`) || s.startsWith(`${o}-`));
}

export function versionCompatibleConObjetivo(juegoVersiones, objetivo = VERSION_JUEGO_OBJETIVO) {
  return (Array.isArray(juegoVersiones) ? juegoVersiones : []).some((v) => esVersionJuegoCompatible(v, objetivo));
}

function errorHttp(status, error) {
  const e = new Error(error);
  e.status = status;
  e.error = error;
  return e;
}

const ERROR_SIN_CLAVE = 'CurseForge necesita una clave API en el servidor (CURSEFORGE_API_KEY). Usa Modrinth mientras tanto.';

async function fetchJson(url, { apiKey = '', fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent': AGENTE,
      Accept: 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {})
    },
    redirect: 'follow'
  });
  if (!res.ok) {
    throw errorHttp(res.status === 404 ? 404 : 502, `El servicio respondió ${res.status}.`);
  }
  return res.json();
}

export async function buscarPacks({ fuente, consulta, versionObjetivo, apiKey = '', fetchImpl = fetch } = {}) {
  const objetivo = normalizarVersionObjetivo(versionObjetivo);
  const q = String(consulta ?? '').trim();
  if (q.length < 2) throw errorHttp(400, 'Escribe al menos 2 letras del nombre del pack.');
  if (fuente === 'curseforge') {
    if (!apiKey) throw errorHttp(503, ERROR_SIN_CLAVE);
    const url = `https://api.curseforge.com/v1/mods/search?gameId=4321&classId=12&searchFilter=${encodeURIComponent(q)}&pageSize=20&sortField=Relevancy&sortOrder=desc`;
    const datos = await fetchJson(url, { apiKey, fetchImpl });
    return (datos?.data ?? []).map((m) => ({
      fuente: 'curseforge',
      id: String(m.id),
      nombre: m.name ?? '(sin nombre)',
      descripcion: m.summary ?? '',
      descargas: m.downloadCount ?? 0,
      icono: m.logo?.url ?? null
    }));
  }
  const facets = encodeURIComponent(JSON.stringify([['project_type:resourcepack']]));
  const url = `https://api.modrinth.com/v2/search?query=${encodeURIComponent(q)}&facets=${facets}&limit=20`;
  const datos = await fetchJson(url, { fetchImpl });
  return (datos?.hits ?? []).map((h) => ({
    fuente: 'modrinth',
    id: h.project_id,
    nombre: h.title ?? '(sin nombre)',
    descripcion: h.description ?? '',
    descargas: h.downloads ?? 0,
    icono: h.icon_url ?? null,
    juegoVersiones: h.versions ?? [],
    compatible26: versionCompatibleConObjetivo(h.versions ?? [], objetivo)
  }));
}

function archivoZip(archivos) {
  const lista = Array.isArray(archivos) ? archivos : [];
  const esZip = (a) => /\.zip$/i.test(a?.filename ?? a?.fileName ?? '');
  return lista.find((a) => a?.primary && esZip(a)) ?? lista.find(esZip) ?? null;
}

export async function versionesPack({ fuente, id, versionObjetivo, apiKey = '', fetchImpl = fetch } = {}) {
  const objetivo = normalizarVersionObjetivo(versionObjetivo);
  if (fuente === 'curseforge') {
    if (!apiKey) throw errorHttp(503, ERROR_SIN_CLAVE);
    const datos = await fetchJson(`https://api.curseforge.com/v1/mods/${encodeURIComponent(id)}/files?pageSize=50`, { apiKey, fetchImpl });
    return (datos?.data ?? [])
      .filter((f) => /\.zip$/i.test(f.fileName ?? '') && f.downloadUrl)
      .map((f) => ({
        versionId: String(f.id),
        nombre: f.displayName ?? f.fileName,
        version: f.fileName,
        juegoVersiones: f.gameVersions ?? [],
        compatible26: versionCompatibleConObjetivo(f.gameVersions ?? [], objetivo),
        tam: f.fileLength ?? null
      }));
  }
  const datos = await fetchJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(id)}/version`, { fetchImpl });
  const salida = [];
  for (const v of (Array.isArray(datos) ? datos : [])) {
    const archivo = archivoZip(v.files);
    if (!archivo) continue;
    salida.push({
      versionId: v.id,
      nombre: v.name ?? v.version_number ?? v.id,
      version: v.version_number ?? '',
      juegoVersiones: v.game_versions ?? [],
      compatible26: versionCompatibleConObjetivo(v.game_versions ?? [], objetivo),
      tam: archivo.size ?? null
    });
  }
  return salida;
}

async function resolverArchivo({ fuente, id, versionId, apiKey = '', fetchImpl = fetch }) {
  if (fuente === 'curseforge') {
    if (!apiKey) throw errorHttp(503, ERROR_SIN_CLAVE);
    const datos = await fetchJson(`https://api.curseforge.com/v1/mods/${encodeURIComponent(id)}/files/${encodeURIComponent(versionId)}`, { apiKey, fetchImpl });
    const f = datos?.data;
    if (!f?.downloadUrl) throw errorHttp(404, 'No encontré ese archivo en CurseForge.');
    return { url: f.downloadUrl, nombreArchivo: f.fileName, nombre: f.displayName ?? f.fileName };
  }
  const datos = await fetchJson(`https://api.modrinth.com/v2/version/${encodeURIComponent(versionId)}`, { fetchImpl });
  const archivo = archivoZip(datos?.files);
  if (!archivo?.url) throw errorHttp(404, 'No encontré el ZIP de esa versión en Modrinth.');
  return { url: archivo.url, nombreArchivo: archivo.filename, nombre: datos.name ?? datos.version_number ?? versionId };
}

/** Nombre de archivo seguro para guardar en packs/ (sin rutas ni rarezas). */
export function nombreSeguroPack(nombreArchivo, id, versionId) {
  const base = String(nombreArchivo ?? '').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_');
  if (/\.zip$/i.test(base) && base.length > 4) return base.slice(0, 120);
  const limpio = (v) => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  return `pack-${limpio(id)}-${limpio(versionId)}.zip`;
}

export async function descargarPack({ fuente, id, versionId, carpetaPacks, apiKey = '', fetchImpl = fetch } = {}) {
  const archivo = await resolverArchivo({ fuente, id, versionId, apiKey, fetchImpl });
  const nombreFinal = nombreSeguroPack(archivo.nombreArchivo, id, versionId);
  fs.mkdirSync(carpetaPacks, { recursive: true });
  const destino = path.join(carpetaPacks, nombreFinal);
  const res = await fetchImpl(archivo.url, { headers: { 'User-Agent': AGENTE }, redirect: 'follow' });
  if (!res.ok) throw errorHttp(502, `La descarga respondió ${res.status}.`);
  const declarado = Number(res.headers?.get?.('content-length') || 0);
  if (declarado > PACK_MAX_BYTES) throw errorHttp(413, 'Ese pack supera los 100 MB.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > PACK_MAX_BYTES) throw errorHttp(413, 'Ese pack supera los 100 MB.');
  if (!(buf[0] === 0x50 && buf[1] === 0x4b)) throw errorHttp(502, 'Lo descargado no es un ZIP válido.');
  fs.writeFileSync(destino, buf);
  return {
    archivo: nombreFinal,
    bytes: buf.length,
    nombre: archivo.nombre,
    url: '/packs/' + encodeURIComponent(nombreFinal)
  };
}

export function listarPacks(carpetaPacks) {
  try {
    return fs.readdirSync(carpetaPacks)
      .filter((n) => /\.zip$/i.test(n))
      .map((n) => ({
        archivo: n,
        bytes: fs.statSync(path.join(carpetaPacks, n)).size,
        url: '/packs/' + encodeURIComponent(n)
      }))
      .sort((a, b) => a.archivo.localeCompare(b.archivo));
  } catch {
    return [];
  }
}
