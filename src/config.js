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
//   espanol. Ademas, el EPK del cliente trae el espanol inyectado como
//   en_us (lo sustituye patch-zeus-epk.py), asi que sin mod el juego ya
//   arranca en espanol aunque el perfil guardado sea en_us; en esta build
//   el ingles queda sustituido por espanol (para ingles, cliente oficial).
// - allowBootMenu: true: se mantiene por compatibilidad (en la 1.8.8 si
//   abre su menu de arranque con Edit Profile; en la zeus no tiene lector).
// - Nombre con el que te ven los demas: el shell zeus lee la opcion
//   defaultUsername de eaglercraftXOpts (si falta, genera un Guest_...) y ese
//   es el nombre de perfil con el que el cliente entra al servidor. El script
//   del head lo pregunta SIEMPRE al iniciar, precargado con el ultimo usado
//   (de localStorage, o de ?nombre=TuNombre si viene en la direccion): Enter
//   repite el ultimo, borrar el texto entra como invitado y cancelar usa el
//   ultimo; el nombre valido elegido se guarda como ultimo para la proxima
//   vez. Lo expone como window.__iesCraftNombreZeus; el literal de opciones
//   de este servidor lo pone como defaultUsername y como username. Ademas,
//   al elegir nombre se limpia el Guest_... que pudiera quedar guardado en
//   el localStorage del navegador (plano, JSON o Base64), porque ese nombre
//   guardado tiene prioridad y hacia que "Setting user" siguiera en Guest_.
// - El bootstrap del server-worker (servidor integrado en un Web Worker)
//   lleva los tamanos de assets.epk escritos a fuego (comprimido y raw) y
//   el worker aborta con "inline server asset size mismatch" si no coinciden
//   con el payload reempaquetado: se corrigen desde data-size/data-raw-size.
// - Tecla F4 = perspectiva: un <script> anadido traduce F4 a F5 (la tecla de
//   perspectiva de Minecraft) con eventos sinteticos en canvas, documento y
//   ventana; en pantallas tactiles sin teclado anade un boton "Persp.".
// Si el archivo cambiara y no aparecieran los anclajes, el idioma y el menu
// simplemente no se inyectan; el script de F4 se anade igualmente al final.
export function buildZeusHtml(template) {
  let html = String(template);
  // Idempotente: el HTML versionado en public/client/v262 ya lleva estos
  // cambios metidos en el archivo; al servirlo desde el portal no se duplican.
  // El archivo versionado llevaba la v1 con "es_ES" (formato de la 1.8.8);
  // la zeus busca el locale moderno en minuscula y si no, cae al ingles.
  html = html.replace('lang: "es_ES"', 'lang: "es_es"');
  if (!html.includes('window.eaglercraftXOpts = { lang:')) {
    html = html.replace(
      'window.eaglercraftXOpts = {',
      'window.eaglercraftXOpts = { lang: "es_es",'
    );
  }
  // Nombre elegido como defaultUsername: el script del head lo deja en
  // window.__iesCraftNombreZeus antes de que el shell asigne sus opciones.
  if (!html.includes('defaultUsername: window.__iesCraftNombreZeus')) {
    html = html.replace(
      'window.eaglercraftXOpts = { lang: "es_es",',
      'window.eaglercraftXOpts = { lang: "es_es", defaultUsername: window.__iesCraftNombreZeus || undefined,'
    );
  }
  // El nucleo tambien busca la clave generica "username" en las opciones
  // (constante junto a "[^A-Za-z0-9]" y "Guest_" en el WASM): mismo nombre.
  if (!html.includes('username: window.__iesCraftNombreZeus')) {
    html = html.replace(
      'defaultUsername: window.__iesCraftNombreZeus || undefined,',
      'defaultUsername: window.__iesCraftNombreZeus || undefined, username: window.__iesCraftNombreZeus || undefined,'
    );
  }
  // Tamanos de assets.epk en el bootstrap del server-worker: van escritos a
  // fuego en el codigo del worker y deben coincidir con el payload
  // reempaquetado (data-size = comprimido, data-raw-size = descomprimido).
  const mAssets = html.match(/id="eag-inline-assets-br" data-size="(\d+)" data-raw-size="(\d+)"/);
  if (mAssets) {
    html = html.replace(/base64Bytes\(encoded, \d+, \\"asset\\"\)/,
      'base64Bytes(encoded, ' + mAssets[1] + ', \\"asset\\")');
    html = html.replace(/new Uint8Array\(\d+\)\)\.buffer/,
      'new Uint8Array(' + mAssets[2] + ')).buffer');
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
    "      if (!clave) continue;",
    '      var valor = localStorage.getItem(clave);',
    "      if (valor && valor.length <= 65536 && valor.indexOf('en_us') !== -1) {",
    "        try { localStorage.setItem(clave, valor.replace(/en_us/g, 'es_es')); } catch (e) {}",
    "      }",
    '    }',
    '  } catch (e) {}',
    '  try {',
    "    var esTactil = (navigator.maxTouchPoints || 0) > 0 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;",
    "    if (esTactil && !/[?&]touch=(0|1)(&|$)/.test(window.location.search || '')) {",
    '      try {',
    "        var sepTactil = window.location.search ? '&' : '?';",
    "        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + sepTactil + 'touch=1' + (window.location.hash || ''));",
    '      } catch (e) {}',
    '    }',
    '    if (esTactil) {',
    '      for (var ti = 0; ti < localStorage.length; ti++) {',
    '        var tclave = localStorage.key(ti);',
    '        if (!tclave) continue;',
    '        var tvalor = localStorage.getItem(tclave);',
    '        if (!tvalor || tvalor.length > 65536) continue;',
    "        if (tvalor.indexOf('touchControls') === -1 && tvalor.indexOf('eaglerTouchControls') === -1) continue;",
    '        var tnuevo = tvalor.replace(/[\x22\'](eaglerTouchControls|touchControls)[\x22\'](\\s*:\\s*)false/g, \'\x22$1\x22$2true\').replace(/((?:eaglerTouchControls|touchControls)\\s*=\\s*)false/g, \'$1true\');',
    '        if (tnuevo !== tvalor) { try { localStorage.setItem(tclave, tnuevo); } catch (e) {} }',
    '      }',
    '    }',
    '  } catch (e) {}',
    '  try {',
    '    var nombreElegido = null;',
    '    var candidato = \'\';',
    '    try {',
    "      var paramNombre = new URLSearchParams(window.location.search || '').get('nombre');",
    "      if (paramNombre && /^[A-Za-z0-9_]{3,16}$/.test(paramNombre.trim())) candidato = paramNombre.trim();",
    '    } catch (e) {}',
    '    if (!candidato) {',
    '      try {',
    "        var guardado = localStorage.getItem('iesCraftNombreZeus');",
    "        if (guardado && /^[A-Za-z0-9_]{3,16}$/.test(guardado)) candidato = guardado;",
    '      } catch (e) {}',
    '    }',
    '    // Sin avisos al principio: manda ?nombre= o el ultimo guardado.',
    '    nombreElegido = candidato || null;',
    '    if (nombreElegido) {',
    "      try { localStorage.setItem('iesCraftNombreZeus', nombreElegido); } catch (e) {}",
    "      try { window.__iesCraftNombreZeus = nombreElegido; } catch (e) {}",
    '      try {',
    '        for (var si = localStorage.length - 1; si >= 0; --si) {',
    '          var claveS = localStorage.key(si);',
    "          if (!claveS || claveS === 'iesCraftNombreZeus') continue;",
    '          var valorS = localStorage.getItem(claveS);',
    '          if (!valorS || valorS.length > 8192) continue;',
    '          if (/Guest_\\d+/.test(valorS)) {',
    "            try { localStorage.setItem(claveS, valorS.replace(/Guest_\\d+/, nombreElegido)); } catch (e) {}",
    '            continue;',
    '          }',
    '          try {',
    '            var decS = atob(valorS);',
    "            if (/^[\\x20-\\x7e\\t\\r\\n]*$/.test(decS) && /Guest_\\d+/.test(decS)) {",
    '              localStorage.setItem(claveS, btoa(decS.replace(/Guest_\\d+/, nombreElegido)));',
    '            }',
    '          } catch (e) {}',
    '        }',
    '      } catch (e) {}',
    '    }',
    '  } catch (e) {}',
    '  // Skin por URL sin avisos: se usa la guardada y se avisa al portal',
    '  // en silencio para que el puente la ensene a los demas sin plugin.',
    '  // En GitHub Pages no hay endpoint: se ignora solo.',
    '  try {',
    "    var enlaceGuardado = '';",
    "    try { enlaceGuardado = localStorage.getItem('iesCraftSkinEnlace') || ''; } catch (e) {}",
    "    var enlaceElegido = String(enlaceGuardado || '').trim();",
    "    if (window.__iesCraftNombreZeus && window.fetch) {",
    "      window.fetch('/api/skins/enlace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: window.__iesCraftNombreZeus, url: enlaceElegido }) }).catch(function () {});",
    '    }',
    '  } catch (e) {}',
    '})();',
    '</script>'
  ].join('\n');
  // Botones tactiles estilo Bedrock y editor (v6): joystick izquierdo para
  // moverse (WASD; esprint al empujar al tope hacia arriba), boton grande de
  // saltar abajo a la derecha con agacharse y Persp. (F5) en columna, y los
  // extras (Inv., Soltar) ocultos por defecto. Ademas: capa tactil para
  // romper manteniendo pulsado y colocar con toque rapido, y se ocultan los
  // botones WASD nativos del cliente en partida. El engranaje abre el panel
  // para activar botones, arrastrarlos en modo edicion, cambiar el tamano
  // y restablecer. Se guarda en localStorage.
  const script = [
    '<script>',
    '(function () {',
    '  if (window.__iesCraftF4toF5v6) return;',
    '  window.__iesCraftF4toF5v6 = true;',
    '  var TECLAS = {',
    "    F5: { key: 'F5', code: 'F5', keyCode: 116 },",
    "    E: { key: 'e', code: 'KeyE', keyCode: 69 },",
    "    Q: { key: 'q', code: 'KeyQ', keyCode: 81 },",
    "    Shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },",
    "    Espacio: { key: ' ', code: 'Space', keyCode: 32 },",
    "    W: { key: 'w', code: 'KeyW', keyCode: 87 },",
    "    A: { key: 'a', code: 'KeyA', keyCode: 65 },",
    "    S: { key: 's', code: 'KeyS', keyCode: 83 },",
    "    D: { key: 'd', code: 'KeyD', keyCode: 68 },",
    "    Control: { key: 'Control', code: 'ControlLeft', keyCode: 17 }",
    '  };',
    '  var DEFS = [',
    "    { id: 'joystick', texto: '🕹', nombre: 'Joystick (mover)', tecla: '', mantener: true, visibleDef: true, desdeAbajo: 84 },",
    "    { id: 'saltar', texto: '⬆', nombre: 'Saltar (Espacio)', tecla: 'Espacio', mantener: true, visibleDef: true, desdeAbajo: 84, grande: true },",
    "    { id: 'agachar', texto: '⬇', nombre: 'Agacharse (Shift, mantener)', tecla: 'Shift', mantener: true, visibleDef: true, desdeAbajo: 172 },",
    "    { id: 'persp', texto: 'Persp.', nombre: 'Perspectiva (F5)', tecla: 'F5', mantener: false, visibleDef: true, desdeAbajo: 230 },",
    "    { id: 'inv', texto: 'Inv.', nombre: 'Inventario (E)', tecla: 'E', mantener: false, visibleDef: false, desdeAbajo: 246, derecha: 96 },",
    "    { id: 'soltar', texto: 'Soltar', nombre: 'Soltar objeto (Q)', tecla: 'Q', mantener: false, visibleDef: false, desdeAbajo: 162, derecha: 96 }",
    '  ];',
    "  var CLAVE = 'iesCraftControlsV1';",
    '  var ajustes = { tam: 56, botones: {} };',
    '  try {',
    '    var guardado = localStorage.getItem(CLAVE);',
    '    if (guardado) { var parsed = JSON.parse(guardado); if (parsed && parsed.botones) ajustes = parsed; }',
    '  } catch (e) {}',
    '  function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(ajustes)); } catch (e) {} }',
    '  function estado(def) {',
    '    var est = ajustes.botones[def.id];',
    '    if (!est) { est = { visible: def.visibleDef, x: null, y: null }; ajustes.botones[def.id] = est; }',
    '    return est;',
    '  }',
    '  function crearEvento(tipo, tecla) {',
    '    var t = TECLAS[tecla];',
    "    var evento = new KeyboardEvent(tipo, { key: t.key, code: t.code, keyCode: t.keyCode, which: t.keyCode, bubbles: true, cancelable: true, composed: true });",
    "    try { Object.defineProperty(evento, 'keyCode', { value: t.keyCode }); } catch (e) {}",
    '    return evento;',
    '  }',
    '  function pulsar(tecla, tipo) {',
    "    var destinos = [document.querySelector('canvas'), document.activeElement, document.body, document, window];",
    '    for (var i = 0; i < destinos.length; i++) {',
    '      if (destinos[i]) destinos[i].dispatchEvent(crearEvento(tipo, tecla));',
    '    }',
    '  }',
    '  function tocar(tecla) {',
    "    pulsar(tecla, 'keydown');",
    "    setTimeout(function () { pulsar(tecla, 'keyup'); }, 40);",
    '  }',
    "  window.addEventListener('keydown', function (evento) {",
    "    if (evento.code === 'F4' || evento.key === 'F4' || evento.keyCode === 115) {",
    '      evento.preventDefault();',
    "      tocar('F5');",
    '    }',
    '  }, true);',
    "  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {",
    '    var editando = false;',
    '    var elementos = {};',
    '    function aplicar(def) {',
    '      var est = estado(def);',
    '      var el = elementos[def.id];',
    '      if (!el) return;',
    "      el.style.display = est.visible ? 'flex' : 'none';",
    '      var tam = ajustes.tam || 56;',
    "      if (def.id === 'joystick') {",
    "        if (!est.visible) joySoltarTodo();",
    "        el.style.width = tam * 2 + 'px';",
    "        el.style.height = tam * 2 + 'px';",
    '        return;',
    '      }',
    "      if (def.grande) tam = Math.round(tam * 1.35);",
    "      el.style.width = tam + 'px';",
    "      el.style.height = tam + 'px';",
    "      el.style.fontSize = Math.max(10, Math.round(tam / 4.5)) + 'px';",
    '      if (est.x != null && est.y != null) {',
    "        el.style.left = est.x + 'px';",
    "        el.style.top = est.y + 'px';",
    "        el.style.right = 'auto';",
    "        el.style.bottom = 'auto';",
    '      } else {',
    "        el.style.right = (def.derecha || 14) + 'px';",
    "        el.style.bottom = def.desdeAbajo + 'px';",
    "        el.style.left = 'auto';",
    "        el.style.top = 'auto';",
    '      }',
    '    }',
    '    var joySet = { W: false, A: false, S: false, D: false, Control: false };',
    '    function joyKey(tecla, abajo) {',
    '      if (joySet[tecla] === abajo) return;',
    '      joySet[tecla] = abajo;',
    "      pulsar(tecla, abajo ? 'keydown' : 'keyup');",
    '    }',
    '    function joySoltarTodo() {',
    "      joyKey('W', false);",
    "      joyKey('A', false);",
    "      joyKey('S', false);",
    "      joyKey('D', false);",
    "      joyKey('Control', false);",
    '    }',
    '    function crearJoystick(def) {',
    "      var base = document.createElement('div');",
    "      base.style.cssText = 'position:fixed;left:18px;bottom:84px;width:112px;height:112px;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:rgba(20,26,24,.45);z-index:999997;display:none;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none;';",
    "      base.setAttribute('aria-label', def.nombre);",
    "      base.setAttribute('data-ies-ui', '1');",
    "      var knob = document.createElement('div');",
    "      knob.style.cssText = 'width:56px;height:56px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.8);pointer-events:none;';",
    '      base.appendChild(knob);',
    '      document.body.appendChild(base);',
    '      elementos[def.id] = base;',
    '      aplicar(def);',
    '      var joyId = null;',
    '      function mover(t) {',
    '        var rect = base.getBoundingClientRect();',
    '        var cx = rect.left + rect.width / 2;',
    '        var cy = rect.top + rect.height / 2;',
    '        var dx = t.clientX - cx;',
    '        var dy = t.clientY - cy;',
    '        var radio = rect.width / 2 - 8;',
    '        var mag = Math.sqrt(dx * dx + dy * dy);',
    '        if (mag > radio && mag > 0) { dx = dx / mag * radio; dy = dy / mag * radio; mag = radio; }',
    '        var muerto = radio * 0.22;',
    "        knob.style.transform = 'translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)';",
    "        joyKey('W', dy < -muerto);",
    "        joyKey('S', dy > muerto);",
    "        joyKey('A', dx < -muerto);",
    "        joyKey('D', dx > muerto);",
    "        joyKey('Control', mag > radio * 0.92 && dy < -muerto);",
    '      }',
    "      base.addEventListener('touchstart', function (ev) {",
    '        if (joyId !== null) return;',
    '        var t = ev.changedTouches[0];',
    '        joyId = t.identifier;',
    '        mover(t);',
    '        ev.preventDefault();',
    '      }, { passive: false });',
    "      base.addEventListener('touchmove', function (ev) {",
    '        if (joyId === null) return;',
    '        for (var i = 0; i < ev.changedTouches.length; i++) {',
    '          if (ev.changedTouches[i].identifier === joyId) mover(ev.changedTouches[i]);',
    '        }',
    '        ev.preventDefault();',
    '      }, { passive: false });',
    '      function finJoy(ev) {',
    '        if (joyId === null) return;',
    '        for (var i = 0; i < ev.changedTouches.length; i++) {',
    '          if (ev.changedTouches[i].identifier === joyId) {',
    '            joyId = null;',
    "            knob.style.transform = 'translate(0px,0px)';",
    '            joySoltarTodo();',
    '          }',
    '        }',
    '      }',
    "      base.addEventListener('touchend', finJoy);",
    "      base.addEventListener('touchcancel', finJoy);",
    "      base.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });",
    '    }',
    '    DEFS.forEach(function (def) {',
    "      if (def.id === 'joystick') {",
    '        try { crearJoystick(def); } catch (e) {}',
    '        return;',
    '      }',
    "      var boton = document.createElement('button');",
    "      boton.setAttribute('data-ies-ui', '1');",
    "      boton.type = 'button';",
    '      boton.textContent = def.texto;',
    "      boton.setAttribute('aria-label', def.nombre);",
    "      boton.style.cssText = 'position:fixed;right:14px;bottom:' + def.desdeAbajo + 'px;z-index:999998;display:none;align-items:center;justify-content:center;border-radius:50%;border:2px solid rgba(255,255,255,.7);background:rgba(20,40,30,.75);color:#fff;font-weight:700;touch-action:none;user-select:none;-webkit-user-select:none;';",
    '      var arrastre = null;',
    "      boton.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });",
    "      boton.addEventListener('pointerdown', function (ev) {",
    '        if (editando) {',
    '          arrastre = { dx: ev.clientX - boton.offsetLeft, dy: ev.clientY - boton.offsetTop };',
    '          try { boton.setPointerCapture(ev.pointerId); } catch (e) {}',
    '        } else if (def.mantener) {',
    "          pulsar(def.tecla, 'keydown');",
    '          try { boton.setPointerCapture(ev.pointerId); } catch (e) {}',
    '        } else {',
    '          tocar(def.tecla);',
    '        }',
    '        ev.preventDefault();',
    '      });',
    "      boton.addEventListener('pointermove', function (ev) {",
    '        if (!arrastre) return;',
    '        var x = Math.max(0, Math.min(window.innerWidth - boton.offsetWidth, ev.clientX - arrastre.dx));',
    '        var y = Math.max(0, Math.min(window.innerHeight - boton.offsetHeight, ev.clientY - arrastre.dy));',
    "        boton.style.left = x + 'px';",
    "        boton.style.top = y + 'px';",
    "        boton.style.right = 'auto';",
    "        boton.style.bottom = 'auto';",
    '      });',
    '      function soltar() {',
    '        if (arrastre) {',
    '          var est = estado(def);',
    '          est.x = boton.offsetLeft;',
    '          est.y = boton.offsetTop;',
    '          guardar();',
    '          arrastre = null;',
    '          return;',
    '        }',
    "        if (!editando && def.mantener) pulsar(def.tecla, 'keyup');",
    '      }',
    "      boton.addEventListener('pointerup', soltar);",
    "      boton.addEventListener('pointercancel', soltar);",
    "      boton.addEventListener('lostpointercapture', soltar);",
    '      document.body.appendChild(boton);',
    '      elementos[def.id] = boton;',
    '      aplicar(def);',
    '    });',
    "    var engranaje = document.createElement('button');",
    "    engranaje.type = 'button';",
    "    engranaje.textContent = '⚙';",
    "    engranaje.setAttribute('aria-label', 'Editar controles');",
    "    engranaje.setAttribute('data-ies-ui', '1');",
    "    engranaje.style.cssText = 'position:fixed;left:10px;top:10px;z-index:999999;width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,.7);background:rgba(20,40,30,.75);color:#fff;font-size:22px;line-height:1;touch-action:manipulation;';",
    '    document.body.appendChild(engranaje);',
    "    var panel = document.createElement('div');",
    "    panel.setAttribute('data-ies-ui', '1');",
    "    panel.style.cssText = 'position:fixed;left:10px;top:62px;z-index:999999;width:280px;max-height:72vh;overflow:auto;background:rgba(12,18,16,.94);color:#fff;border:2px solid rgba(255,255,255,.35);border-radius:12px;padding:12px;font-family:sans-serif;font-size:14px;display:none;';",
    "    panel.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });",
    "    var titulo = document.createElement('div');",
    "    titulo.textContent = 'Controles en pantalla';",
    "    titulo.style.cssText = 'font-weight:700;margin-bottom:8px;';",
    '    panel.appendChild(titulo);',
    '    var casillas = [];',
    '    DEFS.forEach(function (def) {',
    "      var fila = document.createElement('label');",
    "      fila.style.cssText = 'display:flex;align-items:center;gap:8px;margin:6px 0;';",
    "      var chk = document.createElement('input');",
    "      chk.type = 'checkbox';",
    '      chk.checked = estado(def).visible;',
    "      chk.addEventListener('change', function () { estado(def).visible = chk.checked; guardar(); aplicar(def); });",
    '      casillas.push(chk);',
    "      var txt = document.createElement('span');",
    '      txt.textContent = def.nombre;',
    '      fila.appendChild(chk);',
    '      fila.appendChild(txt);',
    '      panel.appendChild(fila);',
    '    });',
    "    var filaTam = document.createElement('div');",
    "    filaTam.style.cssText = 'margin:10px 0 4px;';",
    "    var lblTam = document.createElement('div');",
    "    lblTam.textContent = 'Tamaño de los botones';",
    '    filaTam.appendChild(lblTam);',
    "    var rango = document.createElement('input');",
    "    rango.type = 'range';",
    "    rango.min = '40';",
    "    rango.max = '80';",
    "    rango.step = '2';",
    '    rango.value = String(ajustes.tam || 56);',
    "    rango.style.cssText = 'width:100%;';",
    "    rango.addEventListener('input', function () { ajustes.tam = parseInt(rango.value, 10) || 56; guardar(); DEFS.forEach(aplicar); });",
    '    filaTam.appendChild(rango);',
    '    panel.appendChild(filaTam);',
    '    function botonPanel(texto, alPulsar) {',
    "      var b = document.createElement('button');",
    "      b.type = 'button';",
    '      b.textContent = texto;',
    "      b.style.cssText = 'margin:8px 6px 0 0;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.5);background:rgba(50,80,64,.9);color:#fff;font-weight:700;';",
    "      b.addEventListener('click', alPulsar);",
    '      panel.appendChild(b);',
    '      return b;',
    '    }',
    "    var btnEditar = botonPanel('Editar posiciones', function () {",
    '      editando = !editando;',
    "      btnEditar.textContent = editando ? 'Hecho' : 'Editar posiciones';",
    '      DEFS.forEach(function (def) {',
    "        var elEd = elementos[def.id];",
    "        if (elEd) elEd.style.outline = editando ? '3px dashed #ffb02e' : 'none';",
    '      });',
    '    });',
    "    botonPanel('Restablecer', function () {",
    '      ajustes = { tam: 56, botones: {} };',
    '      guardar();',
    '      DEFS.forEach(aplicar);',
    '      for (var i = 0; i < casillas.length; i++) casillas[i].checked = estado(DEFS[i]).visible;',
    "      rango.value = '56';",
    '    });',
    "    botonPanel('Cerrar', function () { panel.style.display = 'none'; });",
    '    document.body.appendChild(panel);',
    "    engranaje.addEventListener('click', function () { panel.style.display = panel.style.display === 'none' ? 'block' : 'none'; });",
    '    // Capa tactil estilo Bedrock: mantener pulsado rompe bloques y',
    '    // tocar rapido coloca. Arrastrar para mirar lo hace el cliente.',
    '    function esUiNuestro(objetivo) {',
    '      var el = objetivo;',
    '      while (el && el !== document && el !== document.body) {',
    "        if (el.getAttribute && el.getAttribute('data-ies-ui')) return true;",
    '        el = el.parentElement;',
    '      }',
    '      return false;',
    '    }',
    '    function raton(tipo, boton, x, y) {',
    '      try {',
    "        var ev = new MouseEvent(tipo, { button: boton, buttons: tipo === 'mousedown' ? (boton === 0 ? 1 : 2) : 0, clientX: x, clientY: y, bubbles: true, cancelable: true });",
    "        (document.querySelector('canvas') || document.body).dispatchEvent(ev);",
    '      } catch (e) {}',
    '    }',
    '    var toqueId = null;',
    '    var toqueDatos = null;',
    "    document.addEventListener('touchstart', function (ev) {",
    '      if (toqueId !== null) return;',
    "      if (panel.style.display !== 'none') return;",
    '      var activo = document.activeElement;',
    "      if (activo && (activo.tagName === 'INPUT' || activo.tagName === 'TEXTAREA')) return;",
    '      var etiqueta = ev.target && ev.target.tagName;',
    "      if (etiqueta === 'BUTTON' || etiqueta === 'INPUT' || etiqueta === 'TEXTAREA' || etiqueta === 'SELECT' || etiqueta === 'A') return;",
    '      if (esUiNuestro(ev.target)) return;',
    '      for (var i = 0; i < ev.changedTouches.length; i++) {',
    '        var t = ev.changedTouches[i];',
    '        if (t.clientX < window.innerWidth * 0.4 && t.clientY > window.innerHeight * 0.45) return;',
    '        if (t.clientX > window.innerWidth * 0.82 && t.clientY > window.innerHeight * 0.78) return;',
    '        toqueId = t.identifier;',
    "        toqueDatos = { x: t.clientX, y: t.clientY, ultimoX: t.clientX, ultimoY: t.clientY, inicio: Date.now(), rompiendo: false, lejos: false, temporizador: null };",
    '        (function (datos, id) {',
    '          datos.temporizador = setTimeout(function () {',
    '            if (toqueId === id && !datos.rompiendo) {',
    '              datos.rompiendo = true;',
    "              raton('mousedown', 0, datos.ultimoX, datos.ultimoY);",
    '            }',
    '          }, 260);',
    '        })(toqueDatos, toqueId);',
    '        ev.preventDefault();',
    '        return;',
    '      }',
    "    }, { passive: false });",
    "    document.addEventListener('touchmove', function (ev) {",
    '      if (toqueId === null || !toqueDatos) return;',
    '      for (var i = 0; i < ev.changedTouches.length; i++) {',
    '        var t = ev.changedTouches[i];',
    '        if (t.identifier !== toqueId) continue;',
    '        toqueDatos.ultimoX = t.clientX;',
    '        toqueDatos.ultimoY = t.clientY;',
    '        if (!toqueDatos.rompiendo) {',
    '          var dxT = t.clientX - toqueDatos.x;',
    '          var dyT = t.clientY - toqueDatos.y;',
    '          if (dxT * dxT + dyT * dyT > 784) {',
    '            clearTimeout(toqueDatos.temporizador);',
    '            toqueDatos.lejos = true;',
    '          }',
    '        } else {',
    '          ev.preventDefault();',
    '        }',
    '      }',
    "    }, { passive: false });",
    '    function finToque(ev) {',
    '      if (toqueId === null || !toqueDatos) return;',
    '      for (var i = 0; i < ev.changedTouches.length; i++) {',
    '        var t = ev.changedTouches[i];',
    '        if (t.identifier !== toqueId) continue;',
    '        clearTimeout(toqueDatos.temporizador);',
    '        if (toqueDatos.rompiendo) {',
    "          raton('mouseup', 0, t.clientX, t.clientY);",
    '        } else if (!toqueDatos.lejos && Date.now() - toqueDatos.inicio < 350) {',
    '          var dxF = t.clientX - toqueDatos.x;',
    '          var dyF = t.clientY - toqueDatos.y;',
    '          if (dxF * dxF + dyF * dyF <= 324) {',
    "            raton('mousedown', 2, t.clientX, t.clientY);",
    "            raton('mouseup', 2, t.clientX, t.clientY);",
    '          }',
    '        }',
    '        toqueId = null;',
    '        toqueDatos = null;',
    '      }',
    '    }',
    "    document.addEventListener('touchend', finToque);",
    "    document.addEventListener('touchcancel', finToque);",
    '    // Oculta los botones WASD nativos del cliente en partida (el',
    '    // movimiento lo hace nuestro joystick); el teclado del chat, con',
    '    // muchas teclas por fila, no se toca.',
    '    function letraWASD(txt) {',
    "      return txt.length === 1 && 'wasdWASD'.indexOf(txt) !== -1;",
    '    }',
    '    function esFilaTeclado(el) {',
    '      var padre = el.parentElement;',
    '      if (!padre) return false;',
    '      var n = 0;',
    '      for (var k = 0; k < padre.children.length; k++) {',
    "        var txtHijo = (padre.children[k].textContent || '').replace(/^\\s+|\\s+$/g, '');",
    "        if (txtHijo.length === 1 && /[a-zA-Z]/.test(txtHijo)) n++;",
    '      }',
    '      return n >= 6;',
    '    }',
    '    function revisarWASD(raiz) {',
    '      try {',
    '        if (!raiz || !raiz.querySelectorAll) return;',
    "        var propio = (raiz.textContent || '').replace(/^\\s+|\\s+$/g, '');",
    "        if (letraWASD(propio) && !esUiNuestro(raiz) && !esFilaTeclado(raiz)) raiz.style.display = 'none';",
    "        var lista = raiz.querySelectorAll('div,button,span');",
    '        for (var i2 = 0; i2 < lista.length; i2++) {',
    '          var elW = lista[i2];',
    "          var txtW = (elW.textContent || '').replace(/^\\s+|\\s+$/g, '');",
    '          if (!letraWASD(txtW)) continue;',
    '          if (esUiNuestro(elW)) continue;',
    '          if (esFilaTeclado(elW)) continue;',
    "          elW.style.display = 'none';",
    '        }',
    '      } catch (e) {}',
    '    }',
    '    revisarWASD(document.body);',
    '    try {',
    '      var obsWASD = new MutationObserver(function (muts) {',
    '        for (var i3 = 0; i3 < muts.length; i3++) {',
    '          var nodos = muts[i3].addedNodes;',
    '          for (var j3 = 0; j3 < nodos.length; j3++) {',
    '            if (nodos[j3].nodeType === 1) revisarWASD(nodos[j3]);',
    '          }',
    '        }',
    '      });',
    '      obsWASD.observe(document.body, { childList: true, subtree: true });',
    '    } catch (e) {}',
    '  }',
    '})();',
    '</script>'
  ].join('\n');
  // Boton flotante a la pagina de texture packs (relativa: sirve igual en
  // GitHub Pages ../packs.html que en el portal /packs.html).
  const packsBtnScript = [
    '<script>',
    '(function () {',
    '  if (window.__iesCraftPacksV1) return;',
    '  window.__iesCraftPacksV1 = true;',
    '  function crearBotonPacks() {',
    "    if (document.getElementById('iesCraftPacksBtn')) return;",
    "    var enlace = document.createElement('a');",
    "    enlace.id = 'iesCraftPacksBtn';",
    "    enlace.href = '../packs.html';",
    "    enlace.target = '_blank';",
    "    enlace.rel = 'noopener';",
    "    enlace.setAttribute('aria-label', 'Texture packs');",
    "    enlace.textContent = '🎨 Packs';",
    "    enlace.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:999990;padding:8px 12px;border-radius:999px;border:2px solid rgba(255,255,255,.7);background:rgba(20,40,30,.85);color:#fff;font:700 13px system-ui,sans-serif;text-decoration:none;';",
    '    document.body.appendChild(enlace);',
    '  }',
    "  if (document.readyState === 'loading') {",
    "    document.addEventListener('DOMContentLoaded', crearBotonPacks);",
    '  } else {',
    '    crearBotonPacks();',
    '  }',
    '})();',
    '</script>'
  ].join('\n');
  const scriptCompleto = script + '\n' + packsBtnScript;
  // Retira los bloques inyectados por versiones anteriores (v1/v2 al final
  // del body; v3 en el head y al final del body) y reinsertar la v3 una sola
  // vez: el HTML versionado se actualiza sin acumular scripts y la funcion
  // sigue siendo idempotente: cada bloque insertado lleva un \n final
  // que la retirada consume, sin tocar el contenido vecino.
  html = html.replace(/<script>\n\(function \(\) \{\n  if \(window\.__iesCraft(?:F4toF5|LangEs|Packs)[\s\S]*?\n<\/script>\n?/g, '');
  let salida = html;
  const hayHead = /<head[^>]*>/i.test(salida);
  let cuerpo = scriptCompleto;
  if (hayHead) {
    if (!salida.includes('__iesCraftLangEsV3')) {
      salida = salida.replace(/<head[^>]*>/i, (m) => m + headScript + '\n');
    }
  } else {
    cuerpo = headScript + '\n' + scriptCompleto;
  }
  if (!salida.includes('__iesCraftF4toF5v3')) {
    const cierre = salida.toLowerCase().lastIndexOf('</body>');
    const bloque = cuerpo + '\n';
    salida = cierre >= 0 ? salida.slice(0, cierre) + bloque + salida.slice(cierre) : salida + bloque;
  }
  return salida;
}
