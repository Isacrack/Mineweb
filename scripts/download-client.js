#!/usr/bin/env node
// Descarga/instala un cliente oficial de eaglercraft.com/downloads con Node.
//
//   node scripts/download-client.js [--variant v188|v262|v263|v264|vbedrock|vbv|v152|v188w|v1122|v1122w] [--zip RUTA] [--sha256 HASH]
//
// v188: EaglercraftX 1.8.8 JS con los gateways del centro (hash fijado; se
//       prepara con scripts/prepare_client.py, que busca python3/python/py).
// v262: Eaglercraft 26.2 (zeus, ~57 MB), tal cual, sin Python. SHA-256 fijado
//       (fc4acefb…, verificado contra la descarga oficial); --sha256 lo exige otro.
// v152/v188w/v1122/v1122w: builds oficiales de eaglercraft.com/downloads (un
//       HTML por ZIP, SHA-256 fijado y verificado contra el CDN oficial).
// --zip instala desde un ZIP ya descargado (si el centro bloquea el CDN).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const VARIANTS = {
  v188: {
    label: 'EaglercraftX 1.8.8 (JS)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.8.8/1.8.8-b22437bf.zip',
    pinnedSha256: 'b22437bf55e714ee05035afe052d867b65451fa8b5e84385364e37d7bffb6cf5',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'index.html'),
    prepare: true
  },
  v262: {
    label: 'Eaglercraft 26.2 (zeus)',
    url: 'https://cdn.eaglercraft.net/objects/dl/26.2/eaglercraft-26.2-fc4acefb.zip',
    // Verificado en la descarga oficial (el nombre fc4acefb es su prefijo).
    pinnedSha256: 'fc4acefba9a8290ca8783ed9373f433709394e4e6c74e1f19d28346fc25a8ddf',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'v262', 'index.html'),
    prepare: false
  },
  // 26.3 (zeus): todavia sin ZIP oficial en eaglercraft.com/downloads; el
  // HTML directo se baja de un espejo publico fijado por commit (el mismo
  // SHA-256 aparecio en un segundo espejo independiente, verificado al
  // fijarlo). Viene empaquetado en plano (bloque eag-inline-assets con
  // EPK 'G', sin el -br de la 26.2/26.4): scripts/patch-zeus-epk.py ya
  // cubre ese empaquetado (variante v263) y buildZeusHtml anade la musica
  // externa igual. El archivo versionado va horneado, como los de la
  // 26.2/26.4; este instalador deja el HTML crudo verificado.
  v263: {
    label: 'Eaglercraft 26.3 (zeus)',
    url: 'https://raw.githubusercontent.com/WestDakota13/Eaglercraft-26.3/18830e2f6fd3364fad220b30cf41db3a25602c9b/index.html',
    pinnedSha256: '6d3b6c3419f1da310e51edd8bc071813d17119d1b1e20db44fb5561fabb27866',
    directHtml: true,
    output: path.join(ROOT, 'public', 'client', 'v263', 'index.html'),
    prepare: false
  },
  // 26.4 (zeus): todavia sin ZIP oficial en eaglercraft.com/downloads; el
  // HTML directo se baja de un repo publico fijado por commit (el SHA-256
  // de abajo es el del HTML tal cual, verificado al fijarlo). El archivo
  // versionado en git va ademas horneado (patch-zeus-epk.py v264 +
  // buildZeusHtml), como el de la 26.2; este instalador deja el HTML
  // crudo verificado y el portal lo rehornea al servirlo.
  v264: {
    label: 'Eaglercraft 26.4 (zeus)',
    url: 'https://raw.githubusercontent.com/boingusling/eaglercraft-26.4/584a03dd82175947708899a0a6005ad528e616a6/Eaglercraft%2026.4.html',
    pinnedSha256: '36d1b23dfad46bb2f18a69452e52cd539ace3f4ffa526665f29516c4d8997c65',
    directHtml: true,
    output: path.join(ROOT, 'public', 'client', 'v264', 'index.html'),
    prepare: false
  },
  // Bedrock en el navegador ("cronus"): puerto de terceros de la edicion
  // Bedrock, todavia sin descarga oficial (la oficial corre solo hospedada
  // en eaglercraft.com, con cabeceras COOP/COEP). HTML directo fijado por
  // commit + SHA-256; necesita siempre su coi-serviceworker.js al lado
  // (SharedArrayBuffer) y carga sus assets (cronus.pak) de un host
  // externo, asi que sin internet no arranca el juego.
  vbedrock: {
    label: 'Bedrock (cronus)',
    url: 'https://raw.githubusercontent.com/r-2b/Eaglercraft-Bedrock-/889588bcf390443df43e8bbd4124109e622da9f2/index.html',
    pinnedSha256: '477ef135ed8cefdb6ec6d9f1896157bbbf9e7bcba8efef703c3d13fd082f7ffe',
    directHtml: true,
    output: path.join(ROOT, 'public', 'client', 'vbedrock', 'index.html'),
    prepare: false,
    extraFiles: [{
      name: 'coi-serviceworker.js',
      url: 'https://raw.githubusercontent.com/r-2b/Eaglercraft-Bedrock-/889588bcf390443df43e8bbd4124109e622da9f2/coi-serviceworker.js',
      pinnedSha256: 'd12bd536e27e39a773d7dc7adb1a1167d24002293e97ac81c995fb00cf8d4d5a'
    }]
  },
  // VBV (26.4 modificado por melonman106, GPL-3.0): cliente de terceros
  // con mods y motor de shader packs experimental (dibuja el terreno y
  // el agua del Overworld; el resto lo sigue dibujando el juego). El HTML
  // unico de su release de GitHub, fijado por el SHA-256 de su digest
  // oficial. Se deja crudo, como la Bedrock: sin hornear en espanol (su
  // interfaz viene en ingles) y todavia sin verificar en este portal.
  vbv: {
    label: 'VBV 26.4 (con shaders)',
    url: 'https://github.com/melonman106/Eagler-26.2-Client/releases/download/v3.1.0/vbv-client-v-3-1-0.html',
    pinnedSha256: 'bac4eed7cd90b362e538e47a8062326fef6972d5c8a402cd980149d6b3b957a5',
    directHtml: true,
    output: path.join(ROOT, 'public', 'client', 'vbv', 'index.html'),
    prepare: false
  },
  // 1.5.2: ZIP oficial. El archivo versionado va horneado con el español
  // inyectado en su EPK (scripts/patch-lang-epk.py v152, desde
  // lang-es/v152-es_ES.lang); tras client:update hay que re-aplicarlo o
  // esta pestaña vuelve a salir en inglés (solo trae en_US.lang).
  v152: {
    label: 'Eaglercraft 1.5.2 (original)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.5.2/Eaglercraft_1.5.2-sp2.01_Offline.zip',
    pinnedSha256: '85d77967522db1a6cb9a23911ce0d90c9674f4c7ee539e88ba06cc6fd1ed30bd',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'v152', 'index.html'),
    prepare: false
  },
  v188w: {
    label: 'EaglercraftX 1.8.8 (WASM-GC)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.8.8-wasm/1.8.8-wasm-4f737b4a.zip',
    pinnedSha256: '4f737b4a68a75b746423600b72730d14111483ab19495b3ffe13b571276dffbd',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'v188w', 'index.html'),
    prepare: false
  },
  // 1.12.2 (JS): ZIP oficial. El archivo versionado va horneado con el
  // español inyectado en su EPK (scripts/patch-lang-epk.py v1122, desde
  // lang-es/v1122-es_es.lang, y lang: "es_es" en eaglercraftXOpts);
  // tras client:update hay que re-aplicarlo o vuelve a salir en inglés
  // (solo trae en_us.lang). El WASM-GC comparte motor pero su contenedor
  // EAG$WASM no se parchea (ver README).
  v1122: {
    label: 'Eaglercraft 1.12.2 (JS, PeytonPlayz585)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.12.2/1.12.2-8c509c77.zip',
    pinnedSha256: '8c509c775eee5899fac308681cde523d2f2ab16d59d981ed975977ca433022cc',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'v1122', 'index.html'),
    prepare: false
  },
  v1122w: {
    label: 'Eaglercraft 1.12.2 (WASM-GC, PeytonPlayz585)',
    url: 'https://cdn.eaglercraft.net/objects/dl/1.12.2-wasm/1.12.2-wasm-69d4729c.zip',
    pinnedSha256: '69d4729cfd19fdf02ae2fd266472709e898a6fdbc16884bea8222d27ed81fb8b',
    envSha256: null,
    output: path.join(ROOT, 'public', 'client', 'v1122w', 'index.html'),
    prepare: false
  },
};

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function expectedSha256(variant, { cliSha256 = null, env = process.env } = {}) {
  const fromCli = typeof cliSha256 === 'string' ? cliSha256.trim().toLowerCase() : '';
  if (fromCli) return fromCli;
  if (variant.pinnedSha256) return variant.pinnedSha256;
  if (variant.envSha256) return (env[variant.envSha256] || '').trim().toLowerCase() || null;
  return null;
}

// El ZIP oficial de la 26.2 trae más de un HTML (cliente + algún auxiliar).
// Se elige el que parece el cliente: opciones de lanzamiento EaglercraftX,
// título Eaglercraft y tamaño; se penalizan readme/servidor/instalador.
export function selectClientHtml(zipBuffer) {
  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries()
    .filter((entry) => !entry.isDirectory && entry.entryName.toLowerCase().endsWith('.html'));
  if (entries.length === 0) throw new Error('El ZIP no contiene ningún HTML.');
  if (entries.length === 1) {
    return { name: entries[0].entryName, data: entries[0].getData(), count: 1 };
  }
  const scored = entries.map((entry) => {
    const data = entry.getData();
    const text = data.toString('utf8').toLowerCase();
    const name = entry.entryName.toLowerCase();
    let score = 0;
    if (text.includes('eaglercraftxopts')) score += 40;
    if (text.includes('launch options')) score += 20;
    if (text.includes('<title>eaglercraft')) score += 10;
    if (/(readme|how.to|instructions|server|installer)/.test(name)) score -= 30;
    return { name: entry.entryName, data, score, count: entries.length };
  });
  scored.sort((a, b) => (b.score - a.score) || (b.data.length - a.data.length));
  return scored[0];
}

export function extractClientHtml(zipBuffer) {
  return selectClientHtml(zipBuffer).data;
}

// Compatibilidad: ahora elige el cliente aunque el ZIP traiga varios HTML.
export function extractSingleHtml(zipBuffer) {
  return extractClientHtml(zipBuffer);
}

function parseArgs(argv) {
  const args = { variant: 'v188', zip: null, sha256: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--variant') args.variant = argv[++i];
    else if (arg === '--zip') args.zip = argv[++i];
    else if (arg === '--sha256') args.sha256 = argv[++i];
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`Argumento no reconocido: ${arg}`);
  }
  if (!VARIANTS[args.variant]) throw new Error(`Variante no válida: ${args.variant} (usa ${Object.keys(VARIANTS).join(', ')}).`);
  return args;
}

async function fetchPayload(variant, zipPath) {
  if (zipPath) return fs.readFileSync(zipPath);
  const response = await fetch(variant.url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://eaglercraft.com/downloads' },
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(180000) : undefined
  });
  if (!response.ok) throw new Error(`La descarga respondió HTTP ${response.status}. Prueba --zip con el archivo descargado a mano.`);
  return Buffer.from(await response.arrayBuffer());
}

// La 1.8.8 necesita prepare_client.py. En Windows no existe `python3`:
// se intenta PYTHON, python3, python y el lanzador `py -3`, en ese orden.
function runPrepare(sourcePath, outputPath) {
  const script = path.join(ROOT, 'scripts', 'prepare_client.py');
  const candidates = [];
  if (process.env.PYTHON) candidates.push([process.env.PYTHON, []]);
  candidates.push(['python3', []], ['python', []], ['py', ['-3']]);
  for (const [command, prefix] of candidates) {
    const result = spawnSync(command, [...prefix, script, sourcePath, outputPath], { stdio: 'inherit' });
    if (result.error?.code === 'ENOENT') continue;
    if (result.status === 0) return true;
    throw new Error(`prepare_client.py falló con ${command} (código ${result.status}).`);
  }
  throw new Error(
    'No se encontró Python 3 (python3/python/py) para preparar la 1.8.8. '
    + 'Instala Python 3 y repite el comando. (La 26.2 no lo necesita.)'
  );
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log('Uso: node scripts/download-client.js [--variant v188|v262|v263|v264|vbedrock|vbv|v152|v188w|v1122|v1122w] [--zip RUTA] [--sha256 HASH]');
    return;
  }
  const variant = VARIANTS[args.variant];
  const payload = await fetchPayload(variant, args.zip);
  const digest = sha256Hex(payload);
  const expected = expectedSha256(variant, { cliSha256: args.sha256 });
  if (expected && digest !== expected) {
    throw new Error(`Hash inesperado: ${digest} (esperado ${expected}). No se instala el archivo.`);
  }
  if (!variant.pinnedSha256 && !args.sha256) {
    console.log(`SHA-256 de la descarga: ${digest}`);
    console.log('Guárdalo y pídelo con --sha256 <hash> la próxima vez si quieres exigirlo.');
  }

  const selected = variant.directHtml
    ? { name: path.basename(variant.output), count: 1, data: payload }
    : selectClientHtml(payload);
  let html = selected.data;
  if (args.variant === 'vbedrock') {
    // El SHA fijado se ha verificado arriba sobre el archivo original;
    // ahora se le pone el copiador de errores (public/errores.js) para
    // que en el móvil se puedan copiar los fallos del juego.
    const { conCopiador } = await import('./inyectar-errores.js');
    html = Buffer.from(conCopiador(html.toString('utf8')));
  }
  if (selected.count > 1) {
    console.log(`El ZIP trae ${selected.count} HTML; se instala como cliente: ${selected.name}`);
  }
  const output = variant.output;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  if (variant.prepare) {
    const source = path.join(path.dirname(output), 'source.html');
    fs.writeFileSync(source, html);
    try {
      runPrepare(source, output);
    } finally {
      fs.rmSync(source, { force: true });
    }
  } else {
    fs.writeFileSync(output, html);
  }
  // Ficheros extra junto al cliente (por ejemplo el service worker COI de
  // la Bedrock): se bajan de su URL fijada y se verifica su hash. Si la
  // descarga falla se avisa pero el cliente queda instalado, porque el
  // portal ya pone las cabeceras COOP/COEP al servir la Bedrock.
  for (const extra of variant.extraFiles || []) {
    const destinoExtra = path.join(path.dirname(output), extra.name);
    try {
      const payloadExtra = await fetchPayload({ url: extra.url }, null);
      const digestExtra = sha256Hex(payloadExtra);
      if (extra.pinnedSha256 && digestExtra !== extra.pinnedSha256) {
        throw new Error(`hash ${digestExtra} (esperado ${extra.pinnedSha256})`);
      }
      fs.writeFileSync(destinoExtra, payloadExtra);
      console.log(`Fichero extra ${extra.name} instalado (${payloadExtra.length.toLocaleString('es-ES')} bytes).`);
    } catch (error) {
      console.log(`AVISO: no se pudo instalar ${extra.name} (${error.message}).`);
      console.log(`Descargalo a mano en ${destinoExtra} desde ${extra.url}`);
    }
  }
  if (args.variant === 'vbedrock') {
    // La música de la Bedrock (cronus-music.zip) se construye desde las
    // EPK de la 26.2 ya instaladas; si faltan, solo se avisa.
    try {
      const { buildCronusMusic } = await import('./build-cronus-music.js');
      const musica = buildCronusMusic();
      console.log(`Música Bedrock lista: ${musica.destino} (${musica.ficheros} temas, ${musica.bytes.toLocaleString('es-ES')} bytes).`);
    } catch (error) {
      console.log(`AVISO: no se pudo construir cronus-music.zip (${error.message}).`);
      console.log('Instala antes la 26.2 (npm run client:update:v262) y ejecuta: node scripts/build-cronus-music.js');
    }
  }
  console.log(`${variant.label} instalado en ${output} (${html.length.toLocaleString('es-ES')} bytes).`);
  console.log('Reinicia el portal (npm start) para que el cliente quede activo.');
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1])
      && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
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
