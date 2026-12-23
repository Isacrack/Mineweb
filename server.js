import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { attachGateway } from './src/gateway.js';
import { createBedrockRelay } from './src/bedrock-relay.js';
import { conCopiador } from './scripts/inyectar-errores.js';
import { createActivityStore, createAdmin, esPaginaDeVisita, clientIp } from './src/admin.js';
import { createStatusChecker } from './src/status.js';
import { guardarSkinEnCarpeta, guardarEnlaceSkin } from './src/skin-upload.js';
import { buscarPacks, versionesPack, descargarPack, listarPacks, normalizarVersionObjetivo } from './src/pack-downloader.js';
import { buscarShaders, versionesShader, descargarShader, listarShaders } from './src/shader-downloader.js';
import { buildNetworkInfo, detectPublicIp, formatAccessLines } from './src/network.js';
import {
  buildClientOptions,
  getClientConnectSources,
  getZeusBridgeConnectSources,
  getZeusBridgeAddress,
  buildZeusHtml,
  loadConfig,
  serializeForInlineScript,
  toPublicServer
} from './src/config.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Carpeta del plugin SkinsPersonalizadas (Paper 26.2): el PNG subido desde el
// portal queda aqui como <TuNombre>.png, listo para /skin en el juego.
const SKINS_PORTAL_DIR = path.join(ROOT, 'server262', 'plugins', 'SkinsPersonalizadas', 'skins');
// Declaraciones de skin por URL para el puente 26.2 (sin plugin): al entrar
// se pregunta como el nombre y el puente inyecta la textura a los demas.
const SKINS_ENLACE_FILE = path.join(ROOT, 'bridge262', 'skins-enlace.json');
// Texture packs descargados desde Modrinth/CurseForge (carpeta packs/,
// servida en /packs/ para pegarla donde el juego pide la direccion).
const PACKS_DIR = path.join(ROOT, 'packs');
// Shader packs descargados igual (carpeta shaders/, servida en /shaders/).
// Los clientes zeus aún no traen motor de shaders: se guardan y enlazan.
const SHADERS_DIR = path.join(ROOT, 'shaders');
// Versión zeus que pide el cliente al marcar packs compatibles (26.2 por
// defecto; la web de packs y el portal pueden pedir 26.3 o 26.4).
const versionesZeusPacks = ['26.2', '26.3', '26.4'];
function versionObjetivoPeticion(valor) {
  const s = String(valor ?? '').trim();
  return versionesZeusPacks.includes(s) ? s : normalizarVersionObjetivo(valor);
}
const CURSEFORGE_API_KEY = process.env.CURSEFORGE_API_KEY || '';
const configPath = process.env.CONFIG_PATH || path.join(ROOT, 'config', 'servers.json');
const clientPath = process.env.CLIENT_PATH || path.join(ROOT, 'public', 'client', 'index.html');
const config = loadConfig(configPath);
const CLIENT_PLACEHOLDER = '__IES_CRAFT_OPTS__';

if (!fs.existsSync(clientPath)) {
  console.error(`No se encuentra el cliente Eaglercraft en ${clientPath}. Consulta README.md.`);
  process.exit(1);
}
const clientTemplate = fs.readFileSync(clientPath, 'utf8');
if (!clientTemplate.includes(CLIENT_PLACEHOLDER)) {
  console.error(`El cliente no contiene el marcador ${CLIENT_PLACEHOLDER}.`);
  process.exit(1);
}

// Cliente 26.2 (zeus): opcional y fuera de git (57 MB). Se instala en el PC del
// servidor con `npm run client:update:v262`. Al servirlo se le inyectan el
// idioma por defecto, el menu de arranque y la tecla F4 (buildZeusHtml); su
// protocolo no conversa con los Paper 1.8.8 de esta red.
const clientV262Path = process.env.CLIENT_V262_PATH
  || path.join(ROOT, 'public', 'client', 'v262', 'index.html');
let clientV262Html = null;

// La pagina zeus se construye una sola vez al primer uso y se cachea.
function zeusHtml() {
  if (clientV262Html === null && fs.existsSync(clientV262Path)) {
    clientV262Html = buildZeusHtml(fs.readFileSync(clientV262Path, 'utf8'), '26.2');
  }
  return clientV262Html;
}

const clientV264Path = process.env.CLIENT_V264_PATH
  || path.join(ROOT, 'public', 'client', 'v264', 'index.html');
let clientV264Html = null;

// La pagina zeus 26.4 se construye igual que la 26.2 (buildZeusHtml es
// generico: lee los tamanos del propio archivo) y se cachea al primer uso.
function zeusHtml264() {
  if (clientV264Html === null && fs.existsSync(clientV264Path)) {
    clientV264Html = buildZeusHtml(fs.readFileSync(clientV264Path, 'utf8'), '26.4');
  }
  return clientV264Html;
}

const clientV263Path = process.env.CLIENT_V263_PATH
  || path.join(ROOT, 'public', 'client', 'v263', 'index.html');
let clientV263Html = null;

// La pagina zeus 26.3 se construye igual que las demas (buildZeusHtml es
// generico) y se cachea al primer uso. Su empaquetado plano (sin -br)
// tambien lo cubre: la musica externa se anade tras la entrada de
// sounds.epk sin background.
function zeusHtml263() {
  if (clientV263Html === null && fs.existsSync(clientV263Path)) {
    clientV263Html = buildZeusHtml(fs.readFileSync(clientV263Path, 'utf8'), '26.3');
  }
  return clientV263Html;
}

// La Bedrock (cronus) no es un cliente zeus: no lleva buildZeusHtml (su
// shell no tiene eaglercraftXOpts) y se sirve tal cual, pero necesita
// aislamiento entre origenes (COOP/COEP) para SharedArrayBuffer, como la
// Bedrock oficial hospedada en eaglercraft.com. Su inicio de sesion es el
// suyo (cuenta Xbox); el nombre elegido en el portal se sigue avisando al
// panel de administracion por play.js, como con el resto de versiones.
const clientBedrockPath = process.env.CLIENT_VBEDROCK_PATH
  || path.join(ROOT, 'public', 'client', 'vbedrock', 'index.html');
let bedrockHtml = null; // cronus con el copiador ya puesto (se relee al reiniciar)

// VBV (26.4 modificado): cliente de terceros con mods y motor de shader
// packs experimental. Se sirve tal cual (sin buildZeusHtml: su shell es
// un launcher propio) y con las mismas cabeceras COOP/COEP que la
// Bedrock. Se instala con `npm run client:update:vbv` (el HTML unico de
// su release, fijado por hash); en GitHub Pages solo aparecera cuando
// el archivo este versionado en el repo.
const clientVbvPath = process.env.CLIENT_VBV_PATH
  || path.join(ROOT, 'public', 'client', 'vbv', 'index.html');
let vbvHtml = null; // se relee al reiniciar, como la Bedrock
function ownClientEntry(id, label, version, description, stateLabel) {
  return {
    id,
    label,
    version,
    description,
    stateLabel,
    available: fs.existsSync(path.join(ROOT, 'public', 'client', id, 'index.html')),
    path: `/client/${id}/`,
    installCommand: `npm run client:update:${id}`,
    kind: 'own'
  };
}

const clientVariants = [
  // Orden de la pagina del portal: de la version mas nueva a la mas vieja
  // (26.4, 26.2, Bedrock, 1.12.2, 1.8.8 y 1.5.2; a igual numero, primero el
  // build WASM-GC, que rinde mejor). Estan todas las que se pueden instalar
  // (scripts/download-client.js) mas la pestana quenq-server; la que se abre
  // por defecto sigue siendo la 1.8.8 (play.js cae a 'v188').
  {
    id: 'v264',
    label: '26.4',
    version: '26.4',
    description: 'Eaglercraft 26.4 (zeus): menú propio; no entra en los Paper 1.8.8.',
    stateLabel: 'zeus · menú propio',
    available: fs.existsSync(clientV264Path),
    path: '/client/v264/',
    installCommand: 'npm run client:update:v264',
    kind: 'own'
  },
  {
    id: 'v263',
    label: '26.3',
    version: '26.3',
    description: 'Eaglercraft 26.3 (zeus): menú propio; no entra en los Paper 1.8.8.',
    stateLabel: 'zeus · menú propio',
    available: fs.existsSync(clientV263Path),
    path: '/client/v263/',
    installCommand: 'npm run client:update:v263',
    kind: 'own'
  },
  {
    id: 'v262',
    label: '26.2',
    version: '26.2',
    description: 'Eaglercraft 26.2 (zeus): menú propio; no entra en los Paper 1.8.8.',
    stateLabel: 'zeus · menú propio',
    available: fs.existsSync(clientV262Path),
    path: '/client/v262/',
    installCommand: 'npm run client:update:v262',
    kind: 'own'
  },
  {
    id: 'vbv',
    label: '26.4 VBV',
    version: 'vbv',
    description: 'VBV (26.4 modificado): menú propio con mods y motor de shader packs experimental (suelo y agua; en PCs modestos activa Low-End Mode en Modded Settings → Performance); no entra en los Paper 1.8.8.',
    stateLabel: 'menú propio · shaders experimentales',
    available: fs.existsSync(clientVbvPath),
    path: '/client/vbv/',
    installCommand: 'npm run client:update:vbv',
    kind: 'own'
  },
  {
    id: 'vbedrock',
    label: 'Bedrock',
    version: 'bedrock',
    description: 'Bedrock (cronus) en el navegador: menú propio, cuenta Xbox propia y assets desde Internet; no entra en los Paper.',
    stateLabel: 'cuenta Xbox · menú propio',
    available: fs.existsSync(clientBedrockPath),
    path: '/client/vbedrock/',
    installCommand: 'npm run client:update:vbedrock',
    kind: 'own'
  },
  ownClientEntry('v1122w', '1.12.2 WASM-GC', '1.12.2-wasm', 'El 1.12.2 de PeytonPlayz585 en WebAssembly: rinde mejor donde esta soportado.', 'menú propio'),
  ownClientEntry('v1122', '1.12.2', '1.12.2 (JS)', 'Eaglercraft 1.12.2 de PeytonPlayz585 (JS): menu propio; el build JS es lento.', 'menú propio'),
  ownClientEntry('v188w', '1.8.8 WASM-GC', '1.8.8-wasm', 'EaglercraftX 1.8.8 en WebAssembly: menu propio (no usa el gateway del centro).', 'menú propio'),
  {
    id: 'v188',
    label: '1.8.8 · IES Craft',
    version: config.client.version,
    description: 'El de tus redes: entra en Lobby, Supervivencia y Creativa.',
    stateLabel: 'Tus redes del centro',
    available: true,
    path: '/client/',
    kind: 'portal'
  },
  {
    // La version «quenq-server»: el mismo cliente 1.8.8 de siempre, con todo
    // ya conectado a tu servidor cuando eliges red (como la pestana 1.8.8),
    // bajo ese nombre. No necesita archivo propio: reutiliza el cliente de
    // public/client/index.html, asi que viene en el paquete tal cual y la
    // APK lo ve igual (la APK abre este mismo portal).
    id: 'quenq',
    label: 'quenq-server',
    version: config.client.version,
    description: 'El clasico 1.8.8 de Quenq-server: entra solo en tu servidor del centro.',
    stateLabel: 'entra solo en tu PC',
    available: true,
    path: '/client/',
    installCommand: 'npm run client:update:v188',
    kind: 'portal'
  },
  ownClientEntry('v152', '1.5.2', '1.5.2', 'El Eaglercraft original de lax1dude: menu propio, sin las redes del centro.', 'menú propio'),
];

// LAN al instante; la IP pública se rellena en segundo plano tras arrancar.
let networkInfo = buildNetworkInfo(Number(process.env.PORT || 3000));

const app = express();
app.disable('x-powered-by');
const trustProxy = Number(process.env.TRUST_PROXY || 0);
if (Number.isInteger(trustProxy) && trustProxy > 0) app.set('trust proxy', trustProxy);
app.use(compression({ threshold: 1024 * 1024 }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': `camera=(), microphone=${config.client.allowVoice === true ? '(self)' : '()'}, geolocation=(), payment=()`,
    'Cross-Origin-Opener-Policy': 'same-origin'
  });
  if (process.env.ENABLE_FRAME_PROTECTION === 'true') res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});

function setPortalCSP(res) {
  res.set('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; '));
}

// Relays conocidos de mundos compartidos/LAN de la 26.2 (solo para la pestaña
// v262; la 1.8.8 sigue limitada al gateway y a los destinos configurados).
const ZEUS_LAN_RELAY_ORIGINS = [
  'wss://relay.lax1dude.net',
  'wss://relay.deev.is',
  'wss://relay.shhnowisnottheti.me',
  'wss://relay.eaglercraft.net',
  'wss://relay.rohita.workers.dev',
  'wss://relay.webmc.xyz',
  'wss://relay.webmc.fun'
];
// Panel de packs dentro del 26.2: busca/descarga en Modrinth y CurseForge.
const ZEUS_PACK_ORIGINS = [
  'https://api.modrinth.com', 'https://cdn.modrinth.com',
  'https://api.curseforge.com', 'https://media.forgecdn.net'
];

function setClientCSP(req, res, extraConnectSources = []) {
  const connectSources = [...new Set([...getClientConnectSources(req, config), ...extraConnectSources])].join(' ');
  res.set('Content-Security-Policy', [
    "default-src 'self' data: blob:",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
    "style-src 'self' 'unsafe-inline' data: blob:",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    `connect-src 'self' data: blob: ${connectSources}`,
    "worker-src 'self' data: blob:",
    "child-src 'self' data: blob:",
    "frame-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; '));
}

let gateway;
const getStatuses = createStatusChecker(config);

// Panel de administracion (/admin): registra visitas al portal y al juego.
// El historial vive en data/activity.jsonl de este PC (fuera de git).
const activityStore = createActivityStore(
  process.env.ADMIN_DATA_FILE || path.join(ROOT, 'data', 'activity.jsonl')
);
const admin = createAdmin({
  store: activityStore,
  getActivas: () => gateway?.activeConnections() || 0
});
app.use((req, res, next) => {
  if (req.method === 'GET' && esPaginaDeVisita(req.path)) {
    try {
      activityStore.record({
        type: 'visita',
        path: req.path,
        ip: clientIp(req),
        ua: String(req.headers['user-agent'] || '')
      });
    } catch {
      // Registrar visitas nunca debe tumbar el portal.
    }
  }
  next();
});
admin.mount(app);

app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    service: 'ies-craft',
    time: new Date().toISOString(),
    activeConnections: gateway?.activeConnections() || 0
  });
});

app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    school: config.school,
    client: {
      version: config.client.version,
      language: config.client.language,
      allowVoice: config.client.allowVoice === true
    },
    clients: clientVariants,
    network: networkInfo,
    zeusBridgeAddress: getZeusBridgeAddress(req),
    servers: config.servers.map((server) => toPublicServer(req, server))
  });
});

// Subir la skin desde la pagina del juego: el navegador manda el PNG en
// base64 y queda en la carpeta del plugin; en el juego se aplica con el
// menu /skin («Usar mi PNG de la carpeta»). Solo se aceptan plantillas
// 64x64/64x32 de usuarios reales (nada de Guest_... ni rutas raras).
app.post('/api/skins/subir', express.json({ limit: '2mb' }), (req, res) => {
  res.set('Cache-Control', 'no-store');
  const resultado = guardarSkinEnCarpeta({
    nombreUsuario: req.body?.nombreUsuario,
    pngBase64: req.body?.pngBase64,
    carpetaSkins: SKINS_PORTAL_DIR
  });
  if (resultado.ok) {
    res.json({ ok: true, mensaje: 'Skin subida al servidor. En el juego abre /skin y pulsa «Usar mi PNG de la carpeta».' });
  } else {
    res.status(resultado.status).json({ ok: false, error: resultado.error });
  }
});

app.post('/api/skins/enlace', express.json({ limit: '16kb' }), (req, res) => {
  res.set('Cache-Control', 'no-store');
  const resultado = guardarEnlaceSkin({
    nombreUsuario: req.body?.nombreUsuario,
    url: req.body?.url,
    archivoEnlaces: SKINS_ENLACE_FILE
  });
  if (resultado.ok) {
    res.json({ ok: true });
  } else {
    res.status(resultado.status).json({ ok: false, error: resultado.error });
  }
});

app.use('/packs', express.static(PACKS_DIR, {
  setHeaders: (res) => res.set('Access-Control-Allow-Origin', '*')
}));
app.get('/api/packs/buscar', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ resultados: await buscarPacks({ fuente: String(req.query.fuente || 'modrinth'), consulta: String(req.query.q || ''), versionObjetivo: versionObjetivoPeticion(req.query.v), apiKey: CURSEFORGE_API_KEY }) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'Error buscando packs.' });
  }
});
app.get('/api/packs/versiones', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ versiones: await versionesPack({ fuente: String(req.query.fuente || 'modrinth'), id: String(req.query.id || ''), versionObjetivo: versionObjetivoPeticion(req.query.v), apiKey: CURSEFORGE_API_KEY }) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'Error leyendo versiones.' });
  }
});
app.post('/api/packs/descargar', express.json({ limit: '16kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const pack = await descargarPack({ fuente: String(req.body?.fuente || 'modrinth'), id: String(req.body?.id || ''), versionId: String(req.body?.versionId || ''), carpetaPacks: PACKS_DIR, apiKey: CURSEFORGE_API_KEY });
    res.json({ ok: true, ...pack });
  } catch (e) {
    res.status(e.status || 500).json({ ok: false, error: e.error || 'Error descargando el pack.' });
  }
});
app.get('/api/packs/lista', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ packs: listarPacks(PACKS_DIR) });
});

app.use('/shaders', express.static(SHADERS_DIR, {
  setHeaders: (res) => res.set('Access-Control-Allow-Origin', '*')
}));
app.get('/api/shaders/buscar', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ resultados: await buscarShaders({ fuente: String(req.query.fuente || 'modrinth'), consulta: String(req.query.q || ''), apiKey: CURSEFORGE_API_KEY }) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'Error buscando shaders.' });
  }
});
app.get('/api/shaders/versiones', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ versiones: await versionesShader({ fuente: String(req.query.fuente || 'modrinth'), id: String(req.query.id || ''), apiKey: CURSEFORGE_API_KEY }) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.error || 'Error leyendo versiones.' });
  }
});
app.post('/api/shaders/descargar', express.json({ limit: '16kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const pack = await descargarShader({ fuente: String(req.body?.fuente || 'modrinth'), id: String(req.body?.id || ''), versionId: String(req.body?.versionId || ''), carpetaShaders: SHADERS_DIR, apiKey: CURSEFORGE_API_KEY });
    res.json({ ok: true, ...pack });
  } catch (e) {
    res.status(e.status || 500).json({ ok: false, error: e.error || 'Error descargando el shader pack.' });
  }
});
app.get('/api/shaders/lista', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ shaders: listarShaders(SHADERS_DIR) });
});

app.get('/api/status', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ servers: await getStatuses(), checkedAt: new Date().toISOString() });
  } catch (error) {
    next(error);
  }
});

app.get(['/client', '/client/', '/client/index.html'], (req, res, next) => {
  try {
    const requestedServer = typeof req.query.server === 'string' ? req.query.server : null;
    const mayJoin = req.query.join !== '0' && req.query.join !== 'false';
    const selected = requestedServer && config.servers.some((server) => server.id === requestedServer && server.enabled)
      ? requestedServer
      : null;
    const options = buildClientOptions(req, config, mayJoin ? selected : null);
    const html = clientTemplate.replace(CLIENT_PLACEHOLDER, serializeForInlineScript(options));
    setClientCSP(req, res);
    res.set('Cache-Control', 'no-store');
    res.type('html').send(html);
  } catch (error) {
    next(error);
  }
});

app.get(['/client/v262', '/client/v262/', '/client/v262/index.html'], (req, res, next) => {
  if (!fs.existsSync(clientV262Path)) {
    res.status(404).type('text/plain').send(
      'Cliente 26.2 (zeus) no instalado en el servidor.\n'
      + 'En el PC del servidor ejecuta: npm run client:update:v262\n'
      + 'y reinicia con npm start. Mientras tanto, usa la versión 1.8.8.'
    );
    return;
  }
  try {
    setClientCSP(req, res, [...ZEUS_LAN_RELAY_ORIGINS, ...ZEUS_PACK_ORIGINS, ...getZeusBridgeConnectSources(req)]);
    res.set('Cache-Control', 'no-store');
    const html = zeusHtml();
    res.type('html');
    if (html !== null) res.send(html);
    else res.sendFile(clientV262Path);
  } catch (error) {
    next(error);
  }
});

// La musica que buildZeusHtml anade a la 26.3 y la 26.4 (music*.epk
// junto a la pagina) se sirve desde la carpeta de la 26.2, que ya los trae.
app.get(/^\/client\/v26[34]\/(music\d*\.epk)$/, (req, res, next) => {
  const archivo = path.join(ROOT, 'public', 'client', 'v262', req.params[0]);
  if (fs.existsSync(archivo)) res.sendFile(archivo);
  else next();
});

app.get(['/client/v264', '/client/v264/', '/client/v264/index.html'], (req, res, next) => {
  if (!fs.existsSync(clientV264Path)) {
    res.status(404).type('text/plain').send(
      'Cliente 26.4 (zeus) no instalado en el servidor.\n'
      + 'En el PC del servidor ejecuta: npm run client:update:v264\n'
      + 'y reinicia con npm start. Mientras tanto, usa la versión 1.8.8 o la 26.2.'
    );
    return;
  }
  try {
    setClientCSP(req, res, [...ZEUS_LAN_RELAY_ORIGINS, ...ZEUS_PACK_ORIGINS, ...getZeusBridgeConnectSources(req)]);
    res.set('Cache-Control', 'no-store');
    const html = zeusHtml264();
    res.type('html');
    if (html !== null) res.send(html);
    else res.sendFile(clientV264Path);
  } catch (error) {
    next(error);
  }
});

app.get(['/client/v263', '/client/v263/', '/client/v263/index.html'], (req, res, next) => {
  if (!fs.existsSync(clientV263Path)) {
    res.status(404).type('text/plain').send(
      'Cliente 26.3 (zeus) no instalado en el servidor.\n'
      + 'En el PC del servidor ejecuta: npm run client:update:v263\n'
      + 'y reinicia con npm start. Mientras tanto, usa la versión 1.8.8 o la 26.2.'
    );
    return;
  }
  try {
    setClientCSP(req, res, [...ZEUS_LAN_RELAY_ORIGINS, ...ZEUS_PACK_ORIGINS, ...getZeusBridgeConnectSources(req)]);
    res.set('Cache-Control', 'no-store');
    const html = zeusHtml263();
    res.type('html');
    if (html !== null) res.send(html);
    else res.sendFile(clientV263Path);
  } catch (error) {
    next(error);
  }
});

// La Bedrock (cronus) se sirve tal cual (sin buildZeusHtml) pero con las
// cabeceras COOP/COEP que su motor necesita para SharedArrayBuffer y una
// CSP abierta (carga sus assets y su inicio de sesion desde fuera). Su
// service worker COI va en la misma carpeta: en hosts sin cabeceras
// (GitHub Pages) es el quien las pone tras la primera carga.
function setBedrockHeaders(res) {
  res.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.set('Cross-Origin-Embedder-Policy', 'credentialless');
  res.set('Content-Security-Policy', [
    "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:",
    "script-src * 'unsafe-inline' 'unsafe-eval' data: blob:",
    "style-src * 'unsafe-inline' data: blob:",
    "img-src * data: blob:",
    "media-src * data: blob:",
    "font-src * data:",
    "connect-src * data: blob: ws: wss:",
    "worker-src * blob:",
    "child-src * blob: data:",
    "frame-src * data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; '));
  res.set('Cache-Control', 'no-store');
}

app.get(['/client/vbedrock', '/client/vbedrock/', '/client/vbedrock/index.html'], (req, res, next) => {
  if (!fs.existsSync(clientBedrockPath)) {
    res.status(404).type('text/plain').send(
      'Cliente Bedrock (cronus) no instalado en el servidor.\n'
      + 'En el PC del servidor ejecuta: npm run client:update:vbedrock\n'
      + 'y reinicia con npm start. Mientras tanto, usa la versión 1.8.8 o la 26.2.'
    );
    return;
  }
  try {
    setBedrockHeaders(res);
    res.type('html');
    // El copiador de errores va puesto al vuelo (el archivo versionado
    // queda prístino y su SHA-256 fijado no cambia): botones 🐞 en el
    // juego para copiar los errores desde el móvil.
    if (!bedrockHtml) bedrockHtml = conCopiador(fs.readFileSync(clientBedrockPath, 'utf8'));
    res.send(bedrockHtml);
  } catch (error) {
    next(error);
  }
});

app.get('/client/vbedrock/coi-serviceworker.js', (req, res, next) => {
  const archivo = path.join(ROOT, 'public', 'client', 'vbedrock', 'coi-serviceworker.js');
  if (!fs.existsSync(archivo)) {
    res.status(404).type('text/plain').send('coi-serviceworker.js no instalado (npm run client:update:vbedrock).\n');
    return;
  }
  setBedrockHeaders(res);
  res.type('js');
  res.set('Service-Worker-Allowed', '/client/vbedrock/');
  res.sendFile(archivo);
});

// Relay de red de la Bedrock (cronus): DNS, proxy HTTP, WS y tunel UDP de
// las partidas servidos por el propio portal (la base por defecto de
// cronus es su carpeta). Tambien en la raiz por si se abre con ?proxy=.
const bedrockRelay = createBedrockRelay();
app.use('/client/vbedrock/__cronus', bedrockRelay.middleware);
app.use('/__cronus', bedrockRelay.middleware);

// VBV (26.4 con shaders): tal cual, con las cabeceras COOP/COEP y la CSP
// abierta de la Bedrock (sus workers y su launcher tiran de red).
app.get(['/client/vbv', '/client/vbv/', '/client/vbv/index.html'], (req, res, next) => {
  if (!fs.existsSync(clientVbvPath)) {
    res.status(404).type('text/plain').send(
      'Cliente VBV (26.4 con shaders) no instalado en el servidor.\n'
      + 'En el PC del servidor ejecuta: npm run client:update:vbv\n'
      + 'y reinicia con npm start. Mientras tanto, usa la versión 1.8.8 o la 26.2.'
    );
    return;
  }
  try {
    setBedrockHeaders(res);
    res.type('html');
    if (!vbvHtml) vbvHtml = fs.readFileSync(clientVbvPath, 'utf8');
    res.send(vbvHtml);
  } catch (error) {
    next(error);
  }
});

// Resto de clientes por version: un HTML autocontenido por carpeta en
// public/client/<id>/index.html (se instalan con client:update:<id>).
// CSP abierta como la del zeus (ws/wss a cualquier destino: relays y
// servidores publicos de cada cliente).
const staticClientIds = ['v152', 'v1122', 'v1122w', 'v188w'];
for (const id of staticClientIds) {
  app.get([`/client/${id}`, `/client/${id}/`, `/client/${id}/index.html`], (req, res, next) => {
    const file = path.join(ROOT, 'public', 'client', id, 'index.html');
    if (!fs.existsSync(file)) {
      res.status(404).type('text/plain').send(
        `Cliente ${id} no instalado en el servidor.\n`
        + `En el PC del servidor ejecuta: npm run client:update:${id}\n`
        + 'y reinicia con npm start. Mientras tanto, usa la versión 1.8.8, la quenq-server o la 26.2.'
      );
      return;
    }
    try {
      setClientCSP(req, res, [...ZEUS_LAN_RELAY_ORIGINS, ...getZeusBridgeConnectSources(req)]);
      res.set('Cache-Control', 'no-store');
      res.sendFile(file);
    } catch (error) {
      next(error);
    }
  });
}

app.get('/', (req, res) => {
  setPortalCSP(res);
  res.sendFile(path.join(ROOT, 'public', 'index.html'));
});
app.get('/packs.html', (req, res) => {
  // La página de packs busca en Modrinth/CurseForge desde el navegador:
  // su CSP permite inline y esas dos APIs (el resto del portal no cambia).
  res.set('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://cdn.modrinth.com https://media.forgecdn.net",
    "font-src 'self' data:",
    "connect-src 'self' https://api.modrinth.com https://api.curseforge.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; '));
  res.sendFile(path.join(ROOT, 'pages', 'packs.html'));
});
app.get(['/play', '/play/'], (req, res) => {
  setPortalCSP(res);
  res.sendFile(path.join(ROOT, 'public', 'play.html'));
});
app.use(express.static(path.join(ROOT, 'public'), {
  index: false,
  maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
  setHeaders(res, filePath) {
    if (filePath.includes(`${path.sep}client${path.sep}`)) res.set('Cache-Control', 'no-store');
    if (/\.(?:css|js|png|svg)$/.test(filePath)) setPortalCSP(res);
  }
}));

app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Ruta no encontrada.' }));
app.use((req, res) => res.status(404).type('text/plain').send('Página no encontrada.'));
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).type('text/plain').send('No se pudo completar la petición. Revisa la configuración del servidor.');
});

const httpServer = http.createServer(app);
gateway = attachGateway(httpServer, config, {
  onEvent: (event) => admin.registrarEventoGateway(event)
});
httpServer.on('upgrade', (req, socket, head) => bedrockRelay.handleUpgrade(req, socket, head));

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
httpServer.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`El puerto ${port} ya está en uso: ya hay un portal abierto en http://localhost:${port}`);
    console.error('Cierra la otra ventana del portal (Ctrl+C allí) o entra directamente en esa dirección; no hace falta un segundo npm start.');
    process.exit(1);
  }
  console.error(`No se pudo arrancar el portal: ${error.message}`);
  process.exit(1);
});
httpServer.listen(port, host, () => {
  const lookupDisabled = process.env.DISABLE_PUBLIC_IP_LOOKUP === '1';
  networkInfo = buildNetworkInfo(port);
  for (const line of formatAccessLines(port, { publicPending: !lookupDisabled })) console.log(line);
  console.log(`${config.servers.length} redes cargadas · modo configuración: ${config.school.setupMode ? 'sí' : 'no'}`);
  console.log(`Panel de administración: http://localhost:${port}/admin (contraseña: la de ADMIN_PASSWORD)`);
  if (!lookupDisabled) {
    // En segundo plano: si falla (sin Internet, proxy…), el portal sigue igual.
    detectPublicIp()
      .then((publicIp) => {
        networkInfo = buildNetworkInfo(port, { publicIp });
        console.log(publicIp
          ? `IP pública detectada: ${publicIp} → http://${publicIp}:${port} (desde Internet, solo con reenvío de puerto/VPN)`
          : 'IP pública: no detectada (sin salida a Internet o servicio sin respuesta).');
      })
      .catch(() => { /* detectPublicIp no lanza; red de seguridad */ });
  }
});

function shutdown(signal) {
  console.log(`\n${signal}: cerrando IES Craft…`);
  gateway.close();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
