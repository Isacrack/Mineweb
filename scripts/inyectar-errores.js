// Inserta el copiador de errores (public/errores.js) en una copia del
// cliente Bedrock (cronus) SIN tocar el archivo versionado: la página de
// cronus no tiene <head> (empieza con el <meta charset> y el service
// worker COI), así que el script se pone nada más empezar, antes que
// nada más, para recoger también los errores de arranque (p. ej. si
// cronus-music.zip no carga). Es idempotente: si ya está puesto, no
// duplica.
//
// Lo usan el portal al servir la Bedrock (server.js), el instalador tras
// descargar el cliente prístino (scripts/download-client.js, el SHA-256
// fijado se verifica sobre el archivo original, antes de inyectar) y el
// workflow de Pages sobre su copia en _site.
//
// Uso: node scripts/inyectar-errores.js <archivo> [archivo...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARCA_COPIADOR = '<!-- quenq-errores -->';
// Ruta relativa desde las páginas del cliente (…/client/vbedrock/ o
// …/vbedrock/ en Pages) hasta errores.js en la raíz del sitio.
export const SRC_COPIADOR = '../../errores.js';

export function conCopiador(html, srcScript = SRC_COPIADOR) {
  if (html.includes(MARCA_COPIADOR)) return html;
  const etiqueta = `${MARCA_COPIADOR}<script src="${srcScript}"></script>`;
  const trasMeta = html.replace(/(<meta[^>]*charset[^>]*>)/i, `$1${etiqueta}`);
  if (trasMeta !== html) return trasMeta;
  const trasHead = html.replace(/(<head[^>]*>)/i, `$1${etiqueta}`);
  if (trasHead !== html) return trasHead;
  const trasDoctype = html.replace(/^(<!doctype[^>]*>)/i, `$1${etiqueta}`);
  if (trasDoctype !== html) return trasDoctype;
  return etiqueta + html;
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
  const archivos = process.argv.slice(2);
  if (!archivos.length) {
    console.error('Uso: node scripts/inyectar-errores.js <archivo> [archivo...]');
    process.exit(1);
  }
  for (const archivo of archivos) {
    const html = fs.readFileSync(archivo, 'utf8');
    const nuevo = conCopiador(html);
    if (nuevo !== html) fs.writeFileSync(archivo, nuevo);
    console.log(`${archivo}: ${nuevo !== html ? 'copiador insertado' : 'ya lo tenía'}`);
  }
}
