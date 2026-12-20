import fs from 'node:fs';
import os from 'node:os';

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

function assert(condition, message) {
  if (!condition) throw new ConfigError(message);
}

function asString(value, label, max = 200) {
  assert(typeof value === 'string' && value.trim().length > 0, `${label} debe ser un texto no vacío.`);
  assert(value.length <= max, `${label} supera los ${max} caracteres.`);
  return value.trim();
}

function parseUrl(value, label, protocols) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${label} no es una URL válida.`);
  }
  assert(protocols.includes(url.protocol), `${label} debe usar ${protocols.join(' o ')}.`);
  assert(Boolean(url.hostname), `${label} debe incluir un host.`);
  assert(!url.username && !url.password, `${label} no debe incluir credenciales.`);
  return url;
}

function normalizeOrigin(value, label, protocols = ['http:', 'https:']) {
  const url = parseUrl(value, label, protocols);
  assert(url.pathname === '/' && !url.search && !url.hash, `${label} debe ser solo un origen, sin ruta ni consulta.`);
  return url.origin;
}

export function validateConfig(config) {
  assert(config && typeof config === 'object', 'La configuración debe ser un objeto JSON.');
  assert(config.school && typeof config.school === 'object', 'Falta el bloque school.');
  asString(config.school.name, 'school.name', 80);
  asString(config.school.shortName, 'school.shortName', 16);
  asString(config.school.tagline, 'school.tagline', 120);
  assert(typeof config.school.setupMode === 'boolean', 'school.setupMode debe ser true o false.');

  assert(config.gateway && typeof config.gateway === 'object', 'Falta el bloque gateway.');
  assert(Number.isInteger(config.gateway.maxConnections) && config.gateway.maxConnections > 0, 'gateway.maxConnections debe ser un entero positivo.');
  assert(Number.isInteger(config.gateway.maxConnectionsPerIp) && config.gateway.maxConnectionsPerIp > 0, 'gateway.maxConnectionsPerIp debe ser un entero positivo.');
  assert(config.gateway.maxConnectionsPerIp <= config.gateway.maxConnections, 'El límite por IP no puede superar el límite global.');
  assert(typeof config.gateway.allowNullOrigin === 'boolean', 'gateway.allowNullOrigin debe ser true o false.');
  assert(Array.isArray(config.gateway.allowedOrigins), 'gateway.allowedOrigins debe ser una lista.');
  config.gateway.allowedOrigins = config.gateway.allowedOrigins.map((origin, index) =>
    normalizeOrigin(origin, `gateway.allowedOrigins[${index}]`)
  );

  assert(config.client && typeof config.client === 'object', 'Falta el bloque client.');
  asString(config.client.version, 'client.version', 30);
  asString(config.client.language, 'client.language', 20);
  asString(config.client.worldsDB, 'client.worldsDB', 80);
  asString(config.client.resourcePacksDB, 'client.resourcePacksDB', 80);
  assert(typeof config.client.allowVoice === 'boolean', 'client.allowVoice debe ser true o false.');
  assert(Array.isArray(config.client.relays), 'client.relays debe ser una lista.');
  config.client.relays = config.client.relays.map((relay, index) => {
    asString(relay.addr, `client.relays[${index}].addr`, 500);
    parseUrl(relay.addr, `client.relays[${index}].addr`, ['ws:', 'wss:']);
    return {
      addr: relay.addr,
      comment: typeof relay.comment === 'string' ? relay.comment.slice(0, 120) : 'Relay autorizado',
      primary: relay.primary === true
    };
  });
  assert(Array.isArray(config.client.additionalConnectSources), 'client.additionalConnectSources debe ser una lista.');
  config.client.additionalConnectSources = config.client.additionalConnectSources.map((source, index) =>
    normalizeOrigin(source, `client.additionalConnectSources[${index}]`, ['http:', 'https:', 'ws:', 'wss:'])
  );

  assert(Array.isArray(config.servers) && config.servers.length > 0, 'Debe existir al menos un servidor.');
  assert(config.servers.length <= 50, 'No se pueden configurar más de 50 servidores.');
  const ids = new Set();
  for (const [index, server] of config.servers.entries()) {
    const label = `servers[${index}]`;
    asString(server.id, `${label}.id`, 40);
    assert(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(server.id), `${label}.id solo admite minúsculas, números y guiones.`);
    assert(!ids.has(server.id), `El id ${server.id} está duplicado.`);
    ids.add(server.id);
    asString(server.name, `${label}.name`, 80);
    asString(server.category, `${label}.category`, 80);
    asString(server.shortDescription, `${label}.shortDescription`, 180);
    asString(server.description, `${label}.description`, 800);
    assert(['lobby', 'survival', 'creative', 'server', 'game'].includes(server.icon), `${label}.icon no es válido.`);
    assert(['lime', 'orange', 'blue'].includes(server.accent), `${label}.accent no es válido.`);
    assert(typeof server.enabled === 'boolean', `${label}.enabled debe ser true o false.`);
    assert(server.publicPath === `/gateway/${server.id}`, `${label}.publicPath debe ser /gateway/${server.id}.`);
    parseUrl(server.upstream, `${label}.upstream`, ['ws:', 'wss:']);
    assert(Number.isInteger(server.capacity) && server.capacity > 0 && server.capacity <= 5000, `${label}.capacity debe estar entre 1 y 5000.`);
    assert(Array.isArray(server.rules) && server.rules.every((rule) => typeof rule === 'string'), `${label}.rules debe ser una lista de textos.`);
  }
  return config;
}

export function loadConfig(filePath) {
  let config;
  try {
    config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ConfigError(`No se pudo leer ${filePath}: ${error.message}`);
  }
  return validateConfig(config);
}

function firstHeader(value) {
  return typeof value === 'string' ? value.split(',')[0].trim() : '';
}

export function getRequestOrigin(req) {
  const configured = process.env.PUBLIC_BASE_URL;
  if (configured) {
    const url = parseUrl(configured, 'PUBLIC_BASE_URL', ['http:', 'https:']);
    return new URL(url.origin);
  }

  const host = firstHeader(req.headers['x-forwarded-host']) || firstHeader(req.headers.host);
  assert(/^[a-zA-Z0-9.-]+(?::\d{1,5})?$|^\[[0-9a-fA-F:]+\](?::\d{1,5})?$/.test(host), 'El host de la petición no es válido.');
  const forwardedProtocol = firstHeader(req.headers['x-forwarded-proto']);
  const protocol = forwardedProtocol === 'https' || req.protocol === 'https' ? 'https:' : 'http:';
  return new URL(`${protocol}//${host}`);
}

export function toWebSocketUrl(url) {
  const result = new URL(url);
  if (result.protocol === 'https:') result.protocol = 'wss:';
  else if (result.protocol === 'http:') result.protocol = 'ws:';
  assert(result.protocol === 'ws:' || result.protocol === 'wss:', 'La URL pública debe ser HTTP(S) o WS(S).');
  return result.toString();
}

export function getPublicAddress(req, server) {
  return toWebSocketUrl(new URL(server.publicPath, getRequestOrigin(req)));
}

export function toPublicServer(req, server) {
  return {
    id: server.id,
    name: server.name,
    category: server.category,
    shortDescription: server.shortDescription,
    description: server.description,
    icon: server.icon,
    accent: server.accent,
    enabled: server.enabled,
    capacity: server.capacity,
    rules: server.rules,
    publicPath: server.publicPath,
    publicAddress: getPublicAddress(req, server)
  };
}

export function buildClientOptions(req, config, joinServerId = null) {
  const origin = getRequestOrigin(req);
  const enabledServers = config.servers.filter((server) => server.enabled);
  const servers = enabledServers.map((server) => ({
    name: server.name,
    addr: toWebSocketUrl(new URL(server.publicPath, origin))
  }));
  const selected = joinServerId ? enabledServers.find((server) => server.id === joinServerId) : null;

  const options = {
    container: 'game_frame',
    worldsDB: config.client.worldsDB,
    resourcePacksDB: config.client.resourcePacksDB,
    lang: config.client.language,
    servers,
    relays: config.client.relays,
    launchSkipCountdown: true,
    allowUpdateSvc: false,
    allowUpdateDL: false,
    allowVoiceClient: config.client.allowVoice === true,
    allowFNAWSkins: true,
    enableServerCookies: false,
    allowServerRedirects: false,
    enableDownloadOfflineButton: false,
    checkRelaysForUpdates: false,
    allowBootMenu: false,
    forceProfanityFilter: true,
    enableMinceraft: false,
    html5CursorSupport: true,
    localStorageNamespace: '_iesCraft',
    crashOnUncaughtExceptions: true
  };
  if (selected) options.joinServer = toWebSocketUrl(new URL(selected.publicPath, origin));
  return options;
}

export function getClientConnectSources(req, config) {
  const origin = getRequestOrigin(req);
  const socketOrigin = new URL(origin);
  socketOrigin.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
  const sources = [socketOrigin.origin];
  for (const relay of config.client.relays) {
    const url = parseUrl(relay.addr, 'client relay', ['ws:', 'wss:']);
    sources.push(url.origin);
  }
  sources.push(...config.client.additionalConnectSources);
  return [...new Set(sources)];
}

export const ZEUS_BRIDGE_WS_PORT = 8081;
export const ZEUS_BRIDGE_WSS_PORT = 8082;

// Origenes del puente 26.2 propio (carpeta bridge262) en el mismo host desde el
// que se sirve el portal: quien abre /play por la IP de la LAN obtiene
// ws://<esa-ip>:8081 y en localhost, ws://localhost:8081. Solo se usan en la CSP
// de /client/v262/ (la 1.8.8 no los incluye). El puerto WSS es el segundo
// listener opcional del puente si algun dia se arranca con WSS=1.
export function getZeusBridgeConnectSources(req) {
  try {
    const { hostname } = new URL(getRequestOrigin(req));
    const bare = hostname.replace(/^\[(.*)\]$/, '$1');
    const host = bare.includes(':') ? `[${bare}]` : bare;
    // Además, cualquier host/puerto ws/wss: quien abre el portal por un túnel
    // (Pinggy) usa para el juego la dirección del segundo túnel (otro host y
    // puerto aleatorio), y quien entra por la IP pública no coincide con el
    // host del portal. Estos comodines solo se añaden a la CSP de /client/v262/.
    return [`ws://${host}:${ZEUS_BRIDGE_WS_PORT}`, `wss://${host}:${ZEUS_BRIDGE_WSS_PORT}`, 'ws://*:*', 'wss://*:*'];
  } catch {
    return [];
  }
}

function isPrivateIPv4(address) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address || '');
  if (!m) return false;
  const a = Number(m[1]); const b = Number(m[2]);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function firstPrivateIPv4(interfaces) {
  for (const list of Object.values(interfaces || {})) {
    for (const entry of list || []) {
      if ((entry.family === 'IPv4' || entry.family === 4) && !entry.internal && isPrivateIPv4(entry.address)) return entry.address;
    }
  }
  return null;
}

// Direccion del puente 26.2 de ESTE PC, para mostrarla ya calculada en el
// portal (como las redes de la 1.8.8): mismo PC -> localhost; portal abierto
// por la IP de la LAN -> esa misma IP; portal abierto por un nombre publico o
// tunel -> la primera IPv4 privada de este equipo (la del tunel del juego se
// sigue poniendo a mano; la CSP ya admite cualquier direccion ws/wss).
export function getZeusBridgeAddress(req, interfaces = os.networkInterfaces()) {
  try {
    const { hostname } = new URL(getRequestOrigin(req));
    const bare = hostname.replace(/^\[(.*)\]$/, '$1');
    if (bare === 'localhost' || bare === '127.0.0.1' || bare === '::1') {
      return `ws://localhost:${ZEUS_BRIDGE_WS_PORT}`;
    }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) return `ws://${bare}:${ZEUS_BRIDGE_WS_PORT}`;
    if (bare.includes(':')) return `ws://[${bare}]:${ZEUS_BRIDGE_WS_PORT}`;
    return `ws://${firstPrivateIPv4(interfaces) || bare}:${ZEUS_BRIDGE_WS_PORT}`;
  } catch {
    return null;
  }
}

export function serializeForInlineScript(value) {
  return JSON.stringify(value)
    .replaceAll('&', '\\u0026')
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

// Pagina del cliente 26.2 (zeus) con los ajustes del portal inyectados al
// servirla (el archivo en disco no se toca):
// - lang "es_es" (formato moderno de Minecraft): la zeus es un cliente nuevo
//   (Java/WASM) y su arranque no lee allowBootMenu ni trae el menu de
//   perfiles de la 1.8.8, asi que el idioma se fuerza por opts y por
//   navigator.language en es-ES, para que el Locale del juego nazca en
//   espanol. Si el navegador ya guardo otro idioma en los ajustes del
//   juego, ese guardado manda: cambiarlo una vez en Options -> Language.
// - allowBootMenu: true: se mantiene por compatibilidad (en la 1.8.8 si
//   abre su menu de arranque con Edit Profile; en la zeus no tiene lector).
// - Tecla F4 = perspectiva: un <script> anadido traduce F4 a F5 (la tecla de
//   perspectiva de Minecraft) con eventos sinteticos en canvas, documento y
//   ventana; en pantallas tactiles sin teclado anade un boton "Persp.".
// Si el archivo cambiara y no aparecieran los anclajes, el idioma y el menu
// simplemente no se inyectan; el script de F4 se anade igualmente al final.
export function buildZeusHtml(template) {
  let html = String(template);
  // Idempotente: el HTML versionado en public/client/v262 ya lleva estos
  // cambios metidos en el archivo; al servirlo desde el portal no se duplican.
  if (!html.includes('window.eaglercraftXOpts = { lang:')) {
    html = html.replace(
      'window.eaglercraftXOpts = {',
      'window.eaglercraftXOpts = { lang: "es_es",'
    );
  } else {
    // El archivo versionado llevaba la v1 con "es_ES" (formato de la 1.8.8);
    // la zeus busca el locale moderno en minuscula y si no, cae al ingles.
    html = html.replace('lang: "es_ES"', 'lang: "es_es"');
  }
  html = html.replace(/\ballowBootMenu\s*:\s*false\b/, 'allowBootMenu: true');
  // El idioma hay que forzarlo en el <head>, antes de que arranque el cliente
  // (WASM): al final del body ya ha decidido el locale y sale en ingles. Se
  // fuerza navigator/Intl a es-ES y se parchea una preferencia en_us ya
  // guardada en localStorage (opciones de sesiones anteriores), si la hay.
  const headScript = [
    '<script>',
    '(function () {',
    '  if (window.__iesCraftLangEsV3) return;',
    '  window.__iesCraftLangEsV3 = true;',
    '  try {',
    "    Object.defineProperty(window.navigator, 'language', { value: 'es-ES', configurable: true });",
    "    Object.defineProperty(window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });",
    "    Object.defineProperty(window.navigator, 'userLanguage', { value: 'es-ES', configurable: true });",
    '  } catch (e) {}',
    "  try { document.documentElement.lang = 'es-ES'; } catch (e) {}",
    '  try {',
    '    var fmt = window.Intl && window.Intl.DateTimeFormat;',
    '    if (fmt && !fmt.__iesCraft) {',
    '      var parche = function (locale, opciones) {',
    "        try { return new fmt('es-ES', opciones); } catch (e2) { return new fmt(locale, opciones); }",
    '      };',
    '      parche.supportedLocalesOf = function (locales, opciones) {',
    "        try { return fmt.supportedLocalesOf('es-ES', opciones); } catch (e3) { return fmt.supportedLocalesOf(locales, opciones); }",
    '      };',
    '      parche.__iesCraft = true;',
    '      window.Intl.DateTimeFormat = parche;',
    '    }',
    '  } catch (e) {}',
    '  try {',
    '    for (var i = 0; i < localStorage.length; i++) {',
    '      var clave = localStorage.key(i);',
    "      if (!clave || !/opcion|option|lang|config|eagler/i.test(clave)) continue;",
    '      var valor = localStorage.getItem(clave);',
    "      if (valor && valor.indexOf('en_us') !== -1) localStorage.setItem(clave, valor.replace(/en_us/g, 'es_es'));",
    '    }',
    '  } catch (e) {}',
    '})();',
    '</script>'
  ].join('\n');
  const script = [
    '<script>',
    '(function () {',
    '  if (window.__iesCraftF4toF5v3) return;',
    '  window.__iesCraftF4toF5v3 = true;',
    '  function crearEvento(tipo) {',
    "    var evento = new KeyboardEvent(tipo, { key: 'F5', code: 'F5', keyCode: 116, which: 116, bubbles: true, cancelable: true, composed: true });",
    "    try { Object.defineProperty(evento, 'keyCode', { value: 116 }); } catch (e) {}",
    '    return evento;',
    '  }',
    '  function teclaF5(tipo) {',
    "    var destinos = [document.querySelector('canvas'), document.activeElement, document.body, document, window];",
    '    for (var i = 0; i < destinos.length; i++) {',
    '      if (destinos[i]) destinos[i].dispatchEvent(crearEvento(tipo));',
    '    }',
    '  }',
    '  function perspectiva() {',
    "    teclaF5('keydown');",
    "    setTimeout(function () { teclaF5('keyup'); }, 40);",
    '  }',
    '  window.addEventListener(\'keydown\', function (evento) {',
    '    if (evento.code === \'F4\' || evento.key === \'F4\' || evento.keyCode === 115) {',
    '      evento.preventDefault();',
    '      perspectiva();',
    '    }',
    '  }, true);',
    "  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {",
    "    var boton = document.createElement('button');",
    "    boton.type = 'button';",
    "    boton.textContent = 'Persp.';",
    "    boton.setAttribute('aria-label', 'Cambiar perspectiva');",
    "    boton.style.cssText = 'position:fixed;right:14px;bottom:230px;z-index:999999;width:56px;height:56px;border-radius:50%;border:2px solid rgba(255,255,255,.7);background:rgba(20,40,30,.75);color:#fff;font-size:12px;font-weight:700;touch-action:manipulation;';",
    "    boton.addEventListener('touchstart', function (e) { e.preventDefault(); perspectiva(); }, { passive: false });",
    "    boton.addEventListener('click', function () { perspectiva(); });",
    '    document.body.appendChild(boton);',
    '  }',
    '})();',
    '</script>'
  ].join('\n');
  // Retira los bloques inyectados por versiones anteriores (v1/v2 al final
  // del body; v3 en el head y al final del body) y reinsertar la v3 una sola
  // vez: el HTML versionado se actualiza sin acumular scripts y la funcion
  // sigue siendo idempotente: cada bloque insertado lleva un \n final
  // que la retirada consume, sin tocar el contenido vecino.
  html = html.replace(/<script>\n\(function \(\) \{\n  if \(window\.__iesCraft(?:F4toF5|LangEs)[\s\S]*?\n<\/script>\n?/g, '');
  let salida = html;
  const hayHead = /<head[^>]*>/i.test(salida);
  let cuerpo = script;
  if (hayHead) {
    if (!salida.includes('__iesCraftLangEsV3')) {
      salida = salida.replace(/<head[^>]*>/i, (m) => m + headScript + '\n');
    }
  } else {
    cuerpo = headScript + '\n' + script;
  }
  if (!salida.includes('__iesCraftF4toF5v3')) {
    const cierre = salida.toLowerCase().lastIndexOf('</body>');
    const bloque = cuerpo + '\n';
    salida = cierre >= 0 ? salida.slice(0, cierre) + bloque + salida.slice(cierre) : salida + bloque;
  }
  return salida;
}
