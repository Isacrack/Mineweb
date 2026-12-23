// Descargador de shader packs desde Modrinth y CurseForge para el portal.
//
// Espejo de src/pack-downloader.js (texture packs), pero para shaders:
// - Modrinth: API pública sin clave (project_type:shader).
// - CurseForge: necesita clave API en `x-api-key` (CURSEFORGE_API_KEY en el
//   entorno del servidor; clase 6552 = Shaders de Minecraft).
// - La descarga se resuelve SIEMPRE en el servidor desde (fuente, id,
//   versionId) contra las APIs oficiales: el navegador nunca manda URLs
//   arbitrarias que el portal tenga que abrir (sin SSRF).
// - Los ZIP quedan en shaders/ del portal y se sirven en /shaders/<archivo>.
//
// OJO: los clientes zeus actuales NO traen motor de shader packs (solo un
// contador de compilación de sus propios shaders internos), así que por
// ahora el shader pack se descarga y queda guardado/enlazado en el portal;
// cuando un cliente lo soporte, se aplicará desde ahí.
import fs from 'node:fs';
import path from 'node:path';

export const SHADER_MAX_BYTES = 100 * 1024 * 1024;
const AGENTE = 'IESCraft-Portal/1.0 (portal educativo en LAN)';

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

export async function buscarShaders({ fuente, consulta, apiKey = '', fetchImpl = fetch } = {}) {
  const q = String(consulta ?? '').trim();
  if (q.length < 2) throw errorHttp(400, 'Escribe al menos 2 letras del nombre del shader pack.');
  if (fuente === 'curseforge') {
    if (!apiKey) throw errorHttp(503, ERROR_SIN_CLAVE);
    const url = `https://api.curseforge.com/v1/mods/search?gameId=4321&classId=6552&searchFilter=${encodeURIComponent(q)}&pageSize=20&sortField=Relevancy&sortOrder=desc`;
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
  const facets = encodeURIComponent(JSON.stringify([['project_type:shader']]));
  const url = `https://api.modrinth.com/v2/search?query=${encodeURIComponent(q)}&facets=${facets}&limit=20`;
  const datos = await fetchJson(url, { fetchImpl });
  return (datos?.hits ?? []).map((h) => ({
    fuente: 'modrinth',
    id: h.project_id,
    nombre: h.title ?? '(sin nombre)',
    descripcion: h.description ?? '',
    descargas: h.downloads ?? 0,
    icono: h.icon_url ?? null,
    juegoVersiones: h.versions ?? []
  }));
}

function archivoZip(archivos) {
  const lista = Array.isArray(archivos) ? archivos : [];
  const esZip = (a) => /\.zip$/i.test(a?.filename ?? a?.fileName ?? '');
  return lista.find((a) => a?.primary && esZip(a)) ?? lista.find(esZip) ?? null;
}

export async function versionesShader({ fuente, id, apiKey = '', fetchImpl = fetch } = {}) {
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

/** Nombre de archivo seguro para guardar en shaders/ (sin rutas ni rarezas). */
export function nombreSeguroShader(nombreArchivo, id, versionId) {
  const base = String(nombreArchivo ?? '').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_');
  if (/\.zip$/i.test(base) && base.length > 4) return base.slice(0, 120);
  const limpio = (v) => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  return `shader-${limpio(id)}-${limpio(versionId)}.zip`;
}

export async function descargarShader({ fuente, id, versionId, carpetaShaders, apiKey = '', fetchImpl = fetch } = {}) {
  const archivo = await resolverArchivo({ fuente, id, versionId, apiKey, fetchImpl });
  const nombreFinal = nombreSeguroShader(archivo.nombreArchivo, id, versionId);
  fs.mkdirSync(carpetaShaders, { recursive: true });
  const destino = path.join(carpetaShaders, nombreFinal);
  const res = await fetchImpl(archivo.url, { headers: { 'User-Agent': AGENTE }, redirect: 'follow' });
  if (!res.ok) throw errorHttp(502, `La descarga respondió ${res.status}.`);
  const declarado = Number(res.headers?.get?.('content-length') || 0);
  if (declarado > SHADER_MAX_BYTES) throw errorHttp(413, 'Ese shader pack supera los 100 MB.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > SHADER_MAX_BYTES) throw errorHttp(413, 'Ese shader pack supera los 100 MB.');
  if (!(buf[0] === 0x50 && buf[1] === 0x4b)) throw errorHttp(502, 'Lo descargado no es un ZIP válido.');
  fs.writeFileSync(destino, buf);
  return {
    archivo: nombreFinal,
    bytes: buf.length,
    nombre: archivo.nombre,
    url: '/shaders/' + encodeURIComponent(nombreFinal)
  };
}

export function listarShaders(carpetaShaders) {
  try {
    return fs.readdirSync(carpetaShaders)
      .filter((n) => /\.zip$/i.test(n))
      .map((n) => ({
        archivo: n,
        bytes: fs.statSync(path.join(carpetaShaders, n)).size,
        url: '/shaders/' + encodeURIComponent(n)
      }))
      .sort((a, b) => a.archivo.localeCompare(b.archivo));
  } catch {
    return [];
  }
}
