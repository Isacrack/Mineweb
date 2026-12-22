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
//   espanol. Ademas, el EPK del cliente trae el espanol completo como
//   es_es (lo inserta patch-zeus-epk.py) y el en_us queda con el ingles
//   real original, asi que elegir English en el selector funciona; el
//   arranque es en espanol por el lang es_es de las opciones.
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
  // Musica oficial: EPKs externos junto a la pagina (music.epk, music2.epk,
  // music3.epk; ver scripts/build-musica.py). Sin ellos el cliente trae los
  // efectos pero no la musica: desactiva la musica de fondo y los discos
  // («Optional music pack is not installed») y music.menu suena vacio cada
  // poco. Se anaden a assetsURI tras sounds.epk, en segundo plano
  // (background), como los EPK del cliente oficial. Idempotente.
  if (!html.includes('"music.epk"')) {
    html = html.replace(
      /(\{\s*url:\s*"sounds\.epk[^"]*",\s*path:\s*"",\s*background:\s*true\s*\})/,
      '$1,\n\t\t\t\t{ url: "music.epk", path: "", background: true },\n\t\t\t\t{ url: "music2.epk", path: "", background: true },\n\t\t\t\t{ url: "music3.epk", path: "", background: true }'
    );
  }
  // El idioma de arranque hay que fijarlo en el <head>, antes de que
  // arranque el cliente (WASM): al final del body ya ha decidido el locale
  // y sale en ingles. Se fuerza navigator/Intl a es-ES para nacer en
  // espanol (el idioma por defecto es es_es en las opciones). Lo que el
  // jugador elija despues en el selector de idioma se respeta tal cual:
  // nada de reescribir claves guardadas (antes se cambiaba en_us a es_es
  // en localStorage y elegir ingles no funcionaba).
  const headScript = [
    '<script>',
    '(function () {',
    '  if (window.__iesCraftLangEsV3) return;',
    '  window.__iesCraftLangEsV3 = true;',
    '  // Recoge TODOS los errores (propios y del juego) en __iesCraftErrores,',
    '  // los ensena en consola con prefijo [IESCraft] y permite copiarlos de',
    '  // una vez: boton Errores del panel de packs o __iesCraftCopiarErrores().',
    '  try {',
    '    var listaErrores = window.__iesCraftErrores || (window.__iesCraftErrores = []);',
    '    var errOrig = (window.console && console.error) ? console.error.bind(window.console) : function () {};',
    '    var warnOrig = (window.console && console.warn) ? console.warn.bind(window.console) : function () {};',
    '    function textoDeArg(a) {',
    '      try {',
    '        if (a && a.stack) return String(a.stack);',
    '        if (a && a.message) return String(a.message);',
    '        return String(a);',
    '      } catch (e2) { return \'<?>\'; }',
    '    }',
    '    function empujarError(linea) { if (listaErrores.length < 300) listaErrores.push(linea); }',
    '    // Ruido conocido sin accion: el cliente zeus no trae el pack de',
    '    // musica opcional y avisa cada vez que intenta sonar music.menu.',
    '    // Se sigue viendo en consola, pero no ensucia la lista copiable.',
    '    function esRuidoConocido(texto) {',
    '      return texto.indexOf("Unable to play empty soundEvent") !== -1',
    '        || texto.indexOf("Optional music pack is not installed") !== -1;',
    '    }',
    '    function registrarError(origen, texto) {',
    '      var linea = \'[IESCraft][\' + origen + \'] \' + texto;',
    '      if (!esRuidoConocido(texto)) empujarError(linea);',
    '      try { errOrig(linea); } catch (e2) {}',
    '    }',
    '    window.__iesCraftRegistrarError = registrarError;',
    '    window.addEventListener(\'error\', function (ev) {',
    '      var t = ev && ev.message ? ev.message : \'error sin mensaje\';',
    '      var donde = ev && ev.filename ? \' @ \' + ev.filename + \':\' + (ev.lineno || \'?\') + \':\' + (ev.colno || \'?\') : \'\';',
    '      var pila = ev && ev.error && ev.error.stack ? \' | \' + ev.error.stack : \'\';',
    '      registrarError(\'window\', t + donde + pila);',
    '    });',
    '    window.addEventListener(\'unhandledrejection\', function (ev) {',
    '      registrarError(\'rejection\', textoDeArg(ev && ev.reason));',
    '    });',
    '    if (window.console && console.error) {',
    '      console.error = function () {',
    '        var partes = [];',
    '        for (var i = 0; i < arguments.length; i++) partes.push(textoDeArg(arguments[i]));',
    '        var textoE = partes.join(\' \');',
    '        if (!esRuidoConocido(textoE)) empujarError(\'[IESCraft][console] \' + textoE);',
    '        return errOrig.apply(null, arguments);',
    '      };',
    '    }',
    '    if (window.console && console.warn) {',
    '      console.warn = function () {',
    '        var partesW = [];',
    '        for (var j = 0; j < arguments.length; j++) partesW.push(textoDeArg(arguments[j]));',
    '        var textoW = partesW.join(\' \');',
    '        if (!esRuidoConocido(textoW)) empujarError(\'[IESCraft][warn] \' + textoW);',
    '        return warnOrig.apply(null, arguments);',
    '      };',
    '    }',
    '    window.__iesCraftCopiarErrores = function () {',
    '      var partes = [];',
    '      partes.push(\'=== IES Craft: errores recogidos (\' + listaErrores.length + \') ===\');',
    '      try { partes.push(\'URL: \' + window.location.href); } catch (e2) {}',
    '      try { partes.push(\'Fecha: \' + new Date().toISOString()); } catch (e2) {}',
    '      if (window.__err) partes.push(\'__err: \' + window.__err);',
    '      if (window.__winErrStacks) window.__winErrStacks.forEach(function (s, i) { partes.push(\'WINERRSTACK[\' + i + \']: \' + s); });',
    '      listaErrores.forEach(function (l) { partes.push(l); });',
    '      if (window.__log && window.__log.length) {',
    '        partes.push(\'--- ultimas 200 lineas del log del juego (__log) ---\');',
    '        window.__log.slice(-200).forEach(function (l) { partes.push(l); });',
    '      }',
    '      var texto = partes.join(\'\\n\');',
    '      try { errOrig(texto); } catch (e2) {}',
    '      var prom = null;',
    '      try {',
    '        if (window.navigator && navigator.clipboard && navigator.clipboard.writeText) prom = navigator.clipboard.writeText(texto);',
    '      } catch (e2) {}',
    '      if (prom && prom.then) {',
    '        return prom.then(function () { return texto; }).catch(function () {',
    '          try { window.prompt(\'Copia los errores y pegalos en el chat:\', texto); } catch (e2) {}',
    '          return texto;',
    '        });',
    '      }',
    '      try { window.prompt(\'Copia los errores y pegalos en el chat:\', texto); } catch (e2) {}',
    '      return Promise.resolve(texto);',
    '    };',
    '  } catch (e) {}',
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
    "    if (window.__iesCraftNombreZeus && window.fetch && window.location.hostname.slice(-10) !== '.github.io') {",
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
  // Panel de texture packs DENTRO del juego: busca en Modrinth/CurseForge,
  // descarga el ZIP, lo descomprime y lo instala solo escribiendo los
  // archivos en la IndexedDB resourcePacks del cliente (almacen filesystem,
  // carpeta resourcepacks), que es donde el juego los descubre. La pagina
  // packs.html queda como respaldo sin entrar al juego.
  const packsPanelScript = [
    '<script>',
    '(function () {',
    '  if (window.__iesCraftPacksV4) return;',
    '  window.__iesCraftPacksV4 = true;',
    '',
    '  var PREFIJO_DB = \'_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_\';',
    '',
    '  function peticion(req) {',
    '    return new Promise(function (resolve, reject) {',
    '      req.onsuccess = function () { resolve(req.result); };',
    '      req.onerror = function () { reject(req.error || new Error(\'IndexedDB\')); };',
    '    });',
    '  }',
    '',
    '  function finTx(tx) {',
    '    return new Promise(function (resolve, reject) {',
    '      tx.oncomplete = function () { resolve(); };',
    '      tx.onerror = function () { reject(tx.error || new Error(\'La transacción falló\')); };',
    '      tx.onabort = function () { reject(tx.error || new Error(\'Transacción abortada\')); };',
    '    });',
    '  }',
    '',
    '  function abrirDB(nombre, asegurarTienda) {',
    '    return new Promise(function (resolve, reject) {',
    '      function unaVez(version, reintento) {',
    '        var req = version ? indexedDB.open(nombre, version) : indexedDB.open(nombre);',
    '        req.onupgradeneeded = function () {',
    '          var db = req.result;',
    '          if (asegurarTienda && !db.objectStoreNames.contains(\'filesystem\')) {',
    '            db.createObjectStore(\'filesystem\', { keyPath: \'path\' });',
    '          }',
    '        };',
    '        req.onsuccess = function () {',
    '          var db = req.result;',
    '          if (asegurarTienda && !db.objectStoreNames.contains(\'filesystem\')) {',
    '            try { db.close(); } catch (e) {}',
    '            if (reintento) { reject(new Error(\'Sin tienda filesystem en \' + nombre)); return; }',
    '            unaVez((db.version || 1) + 1, true);',
    '            return;',
    '          }',
    '          resolve(db);',
    '        };',
    '        req.onerror = function () { reject(req.error || new Error(\'IndexedDB: \' + nombre)); };',
    '      }',
    '      unaVez(null, false);',
    '    });',
    '  }',
    '',
    '  function infoTienda(db) {',
    '    var tienda = db.transaction(\'filesystem\', \'readonly\').objectStore(\'filesystem\');',
    '    var kp = tienda.keyPath;',
    '    return { keyPath: kp, arrayKeys: Array.isArray(kp) };',
    '  }',
    '',
    '  // Clave en la tienda filesystem: con keyPath manda la propia tienda',
    '  // (string si la clave es path, [path] si es compuesta); sin keyPath,',
    '  // las claves de Zeus son [path] (su glue usa delete([prefix])). Si ya',
    '  // hay claves, info.keyFor se fija mirando la primera (detectarFormato).',
    '  function rutaDe(info, path) {',
    '    if (info.keyFor) return info.keyFor(path);',
    '    if (info.keyPath) return info.arrayKeys ? [path] : path;',
    '    return [path];',
    '  }',
    '  function detectarFormato(info, claves) {',
    '    if (info.keyPath || !claves || !claves.length) return;',
    '    info.keyFor = Array.isArray(claves[0])',
    '      ? function (p) { return [p]; }',
    '      : function (p) { return p; };',
    '  }',
    '  function rutaDeClave(info, clave) { return Array.isArray(clave) ? clave[0] : clave; }',
    '',
    '  function leerRutas(db, info) {',
    '    return peticion(db.transaction(\'filesystem\', \'readonly\').objectStore(\'filesystem\').getAllKeys());',
    '  }',
    '',
    '  function leerFila(db, info, path) {',
    '    return peticion(db.transaction(\'filesystem\', \'readonly\').objectStore(\'filesystem\').get(rutaDe(info, path)));',
    '  }',
    '',
    '  function escribirFila(db, info, path, datosU8) {',
    '    var tx = db.transaction(\'filesystem\', \'readwrite\');',
    '    var tienda = tx.objectStore(\'filesystem\');',
    '    var fin = finTx(tx);',
    '    var ab = datosU8.buffer.slice(datosU8.byteOffset, datosU8.byteOffset + datosU8.byteLength);',
    '    var clave = rutaDe(info, path);',
    '    if (info.keyPath) tienda.put({ path: path, data: ab });',
    '    else tienda.put({ path: path, data: ab }, clave);',
    '    return fin;',
    '  }',
    '',
    '  function aTexto(data) {',
    '    if (!data) return \'\';',
    '    var u8 = data instanceof Uint8Array ? data : new Uint8Array(data);',
    '    return new TextDecoder(\'utf-8\').decode(u8);',
    '  }',
    '',
    '  function detectarRoots(db, info) {',
    '    return leerRutas(db, info).then(function (claves) {',
    '      var rutas = claves.map(function (c) { return rutaDeClave(info, c); });',
    '      var raices = [];',
    '      for (var i = 0; i < rutas.length; i++) {',
    '        var p = rutas[i];',
    '        if (p === \'pack.mcmeta\' || p.slice(-12) === \'/pack.mcmeta\') {',
    '          var sin = p.slice(0, p.length - \'pack.mcmeta\'.length);',
    '          var idx = sin.lastIndexOf(\'/\', sin.length - 2);',
    '          var root = idx >= 0 ? sin.slice(0, idx + 1) : \'\';',
    '          if (raices.indexOf(root) < 0) raices.push(root);',
    '        }',
    '      }',
    '      if (raices.indexOf(\'resourcepacks/\') >= 0) return { roots: [\'resourcepacks/\'], precedente: true };',
    '      if (raices.indexOf(\'/resourcepacks/\') >= 0) return { roots: [\'/resourcepacks/\'], precedente: true };',
    '      if (raices.length) {',
    '        raices.sort(function (a, b) { return a.length - b.length; });',
    '        return { roots: [raices[0]], precedente: true };',
    '      }',
    '      for (var j = 0; j < rutas.length; j++) {',
    '        if (rutas[j].indexOf(\'resourcepacks/\') === 0) return { roots: [\'resourcepacks/\'], precedente: false };',
    '        if (rutas[j].indexOf(\'/resourcepacks/\') === 0) return { roots: [\'/resourcepacks/\'], precedente: false };',
    '      }',
    '      return { roots: [\'resourcepacks/\', \'/resourcepacks/\', \'\'], precedente: false };',
    '    });',
    '  }',
    '  function reemplazarCarpeta(db, info, claves, root, carpeta, archivos, raizPack, bufZip) {',
    '    detectarFormato(info, claves);',
    '    var prefijo = root + carpeta;',
    '    var tx = db.transaction(\'filesystem\', \'readwrite\');',
    '    var tienda = tx.objectStore(\'filesystem\');',
    '    var fin = finTx(tx);',
    '    for (var i = 0; i < claves.length; i++) {',
    '      var p = rutaDeClave(info, claves[i]);',
    '      if (p === prefijo + \'.zip\' || p.indexOf(prefijo + \'/\') === 0) tienda.delete(claves[i]);',
    '    }',
    '    archivos.forEach(function (datos, nombre) {',
    '      if (nombre.indexOf(raizPack) !== 0) return;',
    '      var rel = nombre.slice(raizPack.length);',
    '      if (!rel || rel.charAt(rel.length - 1) === \'/\') return;',
    '      if (rel.indexOf(\'__MACOSX/\') === 0) return;',
    '      var base = rel.slice(rel.lastIndexOf(\'/\') + 1);',
    '      if (base === \'.DS_Store\') return;',
    '      var ruta = prefijo + \'/\' + rel;',
    '      var ab = datos.buffer.slice(datos.byteOffset, datos.byteOffset + datos.byteLength);',
    '      if (info.keyPath) tienda.put({ path: ruta, data: ab });',
    '      else tienda.put({ path: ruta, data: ab }, rutaDe(info, ruta));',
    '    });',
    '    // Y también el ZIP entero como un solo fichero (<carpeta>.zip): hay',
    '    // clientes que montan los packs desde la entrada .zip en vez de la',
    '    // carpeta expandida; con ambas escritas, una de las dos vale.',
    '    if (bufZip) {',
    '      var rutaZip = prefijo + \'.zip\';',
    '      var abZip = bufZip.buffer.slice(bufZip.byteOffset, bufZip.byteOffset + bufZip.byteLength);',
    '      if (info.keyPath) tienda.put({ path: rutaZip, data: abZip });',
    '      else tienda.put({ path: rutaZip, data: abZip }, rutaDe(info, rutaZip));',
    '    }',
    '    return fin;',
    '  }',
    '',
    '  function carpetaSegura(nombreArchivo) {',
    '    var nombre = String(nombreArchivo || \'pack\').split(/[\\\\/]/).pop().replace(/\\.zip$/i, \'\');',
    '    nombre = nombre.replace(/[^A-Za-z0-9._ +()-]/g, \'_\').trim().replace(/[. ]+$/, \'\');',
    '    if (!nombre) nombre = \'pack\';',
    '    return nombre.slice(0, 80);',
    '  }',
    '',
    '  function inflar(comp) {',
    '    if (typeof DecompressionStream !== \'function\') {',
    '      return Promise.reject(new Error(\'Tu navegador no puede descomprimir ZIP aquí dentro; usa la página de packs.\'));',
    '    }',
    '    var ds = new DecompressionStream(\'deflate-raw\');',
    '    var flujo;',
    '    try { flujo = new Blob([comp]).stream(); } catch (e) { flujo = new Response(comp).body; }',
    '    var respuesta = new Response(flujo.pipeThrough(ds));',
    '    return respuesta.arrayBuffer().then(function (buf) { return new Uint8Array(buf); });',
    '  }',
    '',
    '  function leerZip(buf) {',
    '    var bytes = new Uint8Array(buf);',
    '    var dv = new DataView(buf);',
    '    var eocd = -1;',
    '    var inicio = Math.max(0, bytes.length - 65557);',
    '    for (var i = bytes.length - 22; i >= inicio; i--) {',
    '      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }',
    '    }',
    '    if (eocd < 0) return Promise.reject(new Error(\'ZIP no válido (sin índice).\'));',
    '    var total = dv.getUint16(eocd + 10, true);',
    '    var off = dv.getUint32(eocd + 16, true);',
    '    var entradas = [];',
    '    for (var n = 0; n < total; n++) {',
    '      if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) break;',
    '      var metodo = dv.getUint16(off + 10, true);',
    '      var comp = dv.getUint32(off + 20, true);',
    '      var nombreLen = dv.getUint16(off + 28, true);',
    '      var extraLen = dv.getUint16(off + 30, true);',
    '      var comentarioLen = dv.getUint16(off + 32, true);',
    '      var localOff = dv.getUint32(off + 42, true);',
    '      var nombre = new TextDecoder(\'utf-8\').decode(bytes.subarray(off + 46, off + 46 + nombreLen));',
    '      entradas.push({ nombre: nombre, metodo: metodo, comp: comp, localOff: localOff });',
    '      off += 46 + nombreLen + extraLen + comentarioLen;',
    '    }',
    '    var archivos = new Map();',
    '    var cadena = Promise.resolve();',
    '    entradas.forEach(function (e) {',
    '      cadena = cadena.then(function () {',
    '        if (e.nombre.charAt(e.nombre.length - 1) === \'/\') return null;',
    '        var nl = dv.getUint16(e.localOff + 26, true);',
    '        var xl = dv.getUint16(e.localOff + 28, true);',
    '        var desde = e.localOff + 30 + nl + xl;',
    '        var datosComp = bytes.subarray(desde, desde + e.comp);',
    '        if (e.metodo === 0) { archivos.set(e.nombre, datosComp); return null; }',
    '        if (e.metodo === 8) {',
    '          return inflar(datosComp).then(function (datos) { archivos.set(e.nombre, datos); });',
    '        }',
    '        throw new Error(\'Método ZIP no soportado (\' + e.metodo + \') en \' + e.nombre);',
    '      });',
    '    });',
    '    return cadena.then(function () { return archivos; });',
    '  }',
    '',
    '  function activarEnTxt(texto, ids) {',
    '    var lineas = texto.split(\'\\n\');',
    '    for (var i = 0; i < lineas.length; i++) {',
    '      if (lineas[i].indexOf(\'resourcePacks:\') === 0) {',
    '        var arr;',
    '        try { arr = JSON.parse(lineas[i].slice(\'resourcePacks:\'.length)); } catch (e) { return null; }',
    '        if (!Array.isArray(arr)) return null;',
    '        var cambio = false;',
    '        ids.forEach(function (id) { if (arr.indexOf(id) < 0) { arr.push(id); cambio = true; } });',
    '        if (!cambio) return texto;',
    '        lineas[i] = \'resourcePacks:\' + JSON.stringify(arr);',
    '        return lineas.join(\'\\n\');',
    '      }',
    '    }',
    '    return null;',
    '  }',
    '',
    '  function activarEnJson(texto, ids) {',
    '    if (!texto || texto.length > 500000) return null;',
    '    var obj;',
    '    try { obj = JSON.parse(texto); } catch (e) { return null; }',
    '    var arr = Array.isArray(obj) ? obj : obj && obj.resourcePacks;',
    '    if (!Array.isArray(arr)) return null;',
    '    var cambio = false;',
    '    ids.forEach(function (id) { if (arr.indexOf(id) < 0) { arr.push(id); cambio = true; } });',
    '    if (!cambio) return texto;',
    '    return JSON.stringify(obj);',
    '  }',
    '',
    '  function intentarActivar(carpeta, nombres) {',
    '    var ids = [\'file/\' + carpeta];',
    '    var hecho = false;',
    '    function enDB(nombre, existentes) {',
    '      if (existentes && !existentes.some(function (d) { return d && d.name === nombre; })) {',
    '        return Promise.resolve(false);',
    '      }',
    '      return abrirDB(nombre, false).then(function (db) {',
    '        var cadena = Promise.resolve(false);',
    '        try {',
    '          if (!db.objectStoreNames.contains(\'filesystem\')) { db.close(); return false; }',
    '          var info = infoTienda(db);',
    '          cadena = leerRutas(db, info).then(function (claves) {',
    '            detectarFormato(info, claves);',
    '            var paso = Promise.resolve(false);',
    '            claves.forEach(function (clave) {',
    '              paso = paso.then(function (ya) {',
    '                var p = rutaDeClave(info, clave);',
    '                var esTxt = p === \'options.txt\' || p.slice(-13) === \'/options.txt\';',
    '                var esJson = p === \'options.json\' || p.slice(-14) === \'/options.json\';',
    '                if (!esTxt && !esJson) return ya;',
    '                return leerFila(db, info, p).then(function (fila) {',
    '                  if (!fila || fila.data == null) return ya;',
    '                  var texto = aTexto(fila.data);',
    '                  var nuevo = esTxt ? activarEnTxt(texto, ids) : activarEnJson(texto, ids);',
    '                  if (nuevo !== null && nuevo !== texto) {',
    '                    return escribirFila(db, info, p, new TextEncoder().encode(nuevo)).then(function () { return true; });',
    '                  }',
    '                  return ya;',
    '                });',
    '              });',
    '            });',
    '            return paso;',
    '          });',
    '        } catch (e) {',
    '          cadena = Promise.resolve(false);',
    '        }',
    '        return cadena.then(function (r) { try { db.close(); } catch (e) {} return r; });',
    '      }).catch(function () { return false; });',
    '    }',
    '    var lista = candidatos(\'worlds\', nombres);',
    '    candidatos(\'resourcePacks\', nombres).forEach(function (n) { if (lista.indexOf(n) < 0) lista.push(n); });',
    '    var existentes = nombres ? nombres.map(function (n) { return { name: n }; }) : null;',
    '    var cadena = Promise.resolve(false);',
    '    lista.forEach(function (nombre) {',
    '      cadena = cadena.then(function (ya) {',
    '        return enDB(nombre, existentes).then(function (r) { return ya || r; });',
    '      });',
    '    });',
    '    return cadena.then(function (r) {',
    '      hecho = !!r;',
    '      try {',
    '        for (var k = 0; k < localStorage.length; k++) {',
    '          var clave = localStorage.key(k);',
    '          var valor = clave ? localStorage.getItem(clave) : null;',
    '          if (valor && valor.indexOf(\'resourcePacks\') >= 0) {',
    '            var nuevo2 = activarEnJson(valor, ids);',
    '            if (nuevo2 !== null && nuevo2 !== valor) { localStorage.setItem(clave, nuevo2); hecho = true; }',
    '          }',
    '        }',
    '      } catch (e) {}',
    '      return hecho;',
    '    });',
    '  }',
    '  function nombresBases() {',
    '    var prom = Promise.resolve(null);',
    '    try {',
    '      if (typeof indexedDB !== \'undefined\' && indexedDB.databases) {',
    '        prom = indexedDB.databases().catch(function () { return null; });',
    '      }',
    '    } catch (e) {}',
    '    return prom.then(function (lista) {',
    '      return lista ? lista.map(function (d) { return d && d.name; }).filter(Boolean) : null;',
    '    });',
    '  }',
    '',
    '  // El juego monta las bases como PREFIJO_DB + sufijo de las opciones',
    '  // (..._1_8_8_worlds, ..._1_8_8_resourcePacks), no con el nombre literal.',
    '  function candidatos(sufijo, nombres) {',
    '    var out = [];',
    '    var real = PREFIJO_DB + sufijo;',
    '    if (!nombres || nombres.indexOf(real) >= 0) out.push(real);',
    '    if (nombres) {',
    '      nombres.forEach(function (n) {',
    '        if (n.indexOf(sufijo) >= 0 && out.indexOf(n) < 0) out.push(n);',
    '      });',
    '    }',
    '    if (out.indexOf(sufijo) < 0) out.push(sufijo);',
    '    return out;',
    '  }',
    '',
    '  function abrirSiExiste(nombre, nombres) {',
    '    if (nombres && nombres.indexOf(nombre) < 0) return Promise.resolve(null);',
    '    return abrirDB(nombre, false).then(function (db) {',
    '      if (!db.objectStoreNames.contains(\'filesystem\')) { try { db.close(); } catch (e) {} return null; }',
    '      return db;',
    '    }).catch(function () { return null; });',
    '  }',
    '',
    '  function instalarEnBase(db, info, roots, carpeta, archivos, raizPack, bufZip) {',
    '    var cadena = Promise.resolve();',
    '    roots.forEach(function (root) {',
    '      cadena = cadena.then(function () {',
    '        return leerRutas(db, info).then(function (claves) {',
    '          return reemplazarCarpeta(db, info, claves, root, carpeta, archivos, raizPack, bufZip);',
    '        });',
    '      });',
    '    });',
    '    return cadena;',
    '  }',
    '',
    '  function instalarDesdeBytes(buf, nombreArchivo) {',
    '    if (!buf || !buf.byteLength) return Promise.reject(new Error(\'El archivo está vacío.\'));',
    '    var bytesZip = buf instanceof Uint8Array ? buf : new Uint8Array(buf);',
    '    return leerZip(buf).then(function (archivos) {',
    '      var raizPack = null;',
    '      var profMin = 1e9;',
    '      archivos.forEach(function (datos, p) {',
    '        if (p === \'pack.mcmeta\' || p.slice(-12) === \'/pack.mcmeta\') {',
    '          var prof = p.split(\'/\').length;',
    '          if (prof < profMin) { profMin = prof; raizPack = p.slice(0, p.length - \'pack.mcmeta\'.length); }',
    '        }',
    '      });',
    '      if (raizPack === null) {',
    '        throw new Error(\'Ese ZIP no es un texture pack válido: falta pack.mcmeta en su raíz.\');',
    '      }',
    '      var carpeta = carpetaSegura(nombreArchivo);',
    '      return nombresBases().then(function (nombres) {',
    '        var candPacks = candidatos(\'resourcePacks\', nombres);',
    '        var candWorlds = candidatos(\'worlds\', nombres);',
    '        var conPrecedente = [];',
    '        var escaneo = Promise.resolve();',
    '        candPacks.concat(candWorlds).forEach(function (nombre) {',
    '          escaneo = escaneo.then(function () {',
    '            return abrirSiExiste(nombre, nombres).then(function (db) {',
    '              if (!db) return null;',
    '              var info = infoTienda(db);',
    '              return detectarRoots(db, info).then(function (det) {',
    '                if (det.precedente) conPrecedente.push({ nombre: nombre, db: db, info: info, roots: det.roots });',
    '                else { try { db.close(); } catch (e) {} }',
    '                return null;',
    '              });',
    '            });',
    '          });',
    '        });',
    '        return escaneo.then(function () {',
    '          var bases = [];',
    '          var prom;',
    '          if (conPrecedente.length) {',
    '            prom = Promise.resolve();',
    '            conPrecedente.forEach(function (b) {',
    '              prom = prom.then(function () {',
    '                return instalarEnBase(b.db, b.info, b.roots, carpeta, archivos, raizPack, bytesZip).then(function () {',
    '                  bases.push({ db: b.nombre, roots: b.roots });',
    '                });',
    '              });',
    '            });',
    '            prom = prom.then(function () {',
    '              conPrecedente.forEach(function (b) { try { b.db.close(); } catch (e) {} });',
    '            });',
    '          } else {',
    '            var primario = candPacks[0];',
    '            var rootsDef = [\'resourcepacks/\', \'/resourcepacks/\', \'\'];',
    '            prom = abrirDB(primario, true).then(function (db) {',
    '              var info = infoTienda(db);',
    '              return instalarEnBase(db, info, rootsDef, carpeta, archivos, raizPack, bytesZip).then(function () {',
    '                bases.push({ db: primario, roots: rootsDef });',
    '                try { db.close(); } catch (e) {}',
    '                var worldExistente = null;',
    '                if (nombres) {',
    '                  for (var wi = 0; wi < candWorlds.length; wi++) {',
    '                    if (nombres.indexOf(candWorlds[wi]) >= 0) { worldExistente = candWorlds[wi]; break; }',
    '                  }',
    '                }',
    '                if (!worldExistente) return null;',
    '                return abrirSiExiste(worldExistente, nombres).then(function (db2) {',
    '                  if (!db2) return null;',
    '                  return instalarEnBase(db2, infoTienda(db2), [\'resourcepacks/\'], carpeta, archivos, raizPack, bytesZip).then(function () {',
    '                    bases.push({ db: worldExistente, roots: [\'resourcepacks/\'] });',
    '                    try { db2.close(); } catch (e) {}',
    '                  });',
    '                });',
    '              });',
    '            });',
    '          }',
    '          return prom.then(function () {',
    '            return intentarActivar(carpeta, nombres).catch(function () { return false; }).then(function (activado) {',
    '              return { carpeta: carpeta, roots: bases.length ? bases[0].roots : [], bases: bases, activado: !!activado, archivos: archivos.size };',
    '            });',
    '          });',
    '        });',
    '      });',
    '    });',
    '  }',
    '  window.__iesCraftInstalarPackDesdeBytes = instalarDesdeBytes;',
    '',
    '  function registrarErrorPack(texto) {',
    '    try { if (window.__iesCraftRegistrarError) window.__iesCraftRegistrarError(\'packs\', texto); } catch (e) {}',
    '  }',
    '',
    '  function tamTexto(bytes) {',
    '    var n = Number(bytes) || 0;',
    '    return n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + \' MB\' : Math.max(1, Math.round(n / 1024)) + \' KB\';',
    '  }',
    '',
    '  function nombreArchivoDeUrl(url) {',
    '    try {',
    '      var limpio = String(url).split(/[?#]/)[0];',
    '      var ultimo = limpio.split(\'/\').pop() || \'\';',
    '      return decodeURIComponent(ultimo);',
    '    } catch (e) { return \'\'; }',
    '  }',
    '',
    '  function crear(tag, texto) {',
    '    var el = document.createElement(tag);',
    '    if (texto != null) el.textContent = texto;',
    '    return el;',
    '  }',
    '',
    '  function estilo(el, css) { el.style.cssText = css; return el; }',
    '',
    '  var boton = null;',
    '  var panel = null;',
    '  var inputQ = null;',
    '  var selectFuente = null;',
    '  var filaClave = null;',
    '  var inputCf = null;',
    '  var cajaEstado = null;',
    '  var cajaResultados = null;',
    '  var cajaVersiones = null;',
    '  var tituloVersiones = null;',
    '',
    '  function estado(msg) { if (cajaEstado) cajaEstado.textContent = msg || \'\'; }',
    '',
    '  function limpiarNodos(el) {',
    '    while (el.firstChild) el.removeChild(el.firstChild);',
    '  }',
    '',
    '  function limpiarVersiones() {',
    '    if (cajaVersiones) limpiarNodos(cajaVersiones);',
    '    if (tituloVersiones) tituloVersiones.style.display = \'none\';',
    '  }',
    '',
    '  function alternarPanel(abrir) {',
    '    if (!panel) return;',
    '    var mostrar = abrir != null ? abrir : panel.style.display === \'none\';',
    '    panel.style.display = mostrar ? \'block\' : \'none\';',
    '    if (mostrar) {',
    '      // Sin pointer lock el juego no se queda con el raton ni las teclas:',
    '      // el panel necesita el teclado para escribir la busqueda.',
    '      try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {}',
    '      if (inputQ) {',
    '        try { inputQ.focus(); } catch (e) {}',
    '        setTimeout(function () { try { inputQ.focus(); } catch (e) {} }, 60);',
    '      }',
    '    }',
    '  }',
    '',
    '  function filaItem(nombre, meta, botones) {',
    '    var fila = estilo(crear(\'div\'), \'display:flex;align-items:center;gap:10px;padding:10px 12px;margin:6px 0;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.05);\');',
    '    var info = crear(\'div\');',
    '    estilo(info, \'flex:1;min-width:0;\');',
    '    var nom = estilo(crear(\'div\', nombre), \'font-weight:700;color:#fff;\');',
    '    var met = estilo(crear(\'div\', meta), \'color:rgba(255,255,255,.65);font-size:12px;\');',
    '    info.appendChild(nom);',
    '    info.appendChild(met);',
    '    fila.appendChild(info);',
    '    botones.forEach(function (b) { fila.appendChild(b); });',
    '    return fila;',
    '  }',
    '',
    '  function botonAccion(texto, primario) {',
    '    var b = crear(\'button\', texto);',
    '    b.type = \'button\';',
    '    estilo(b, \'padding:9px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.3);font:700 13px system-ui,sans-serif;cursor:pointer;color:#fff;\' + (primario ? \'background:#175c3a;\' : \'background:rgba(0,0,0,.4);\'));',
    '    return b;',
    '  }',
    '',
    '  function pintarResultados(lista) {',
    '    limpiarNodos(cajaResultados);',
    '    lista.forEach(function (r) {',
    '      var b = botonAccion(\'Versiones\', true);',
    '      b.addEventListener(\'click\', function () { verVersiones(r); });',
    '      cajaResultados.appendChild(filaItem(r.nombre, Number(r.descargas || 0).toLocaleString(\'es-ES\') + \' descargas\', [b]));',
    '    });',
    '  }',
    '',
    '  function pintarVersiones(lista, pack) {',
    '    limpiarNodos(cajaVersiones);',
    '    tituloVersiones.style.display = lista.length ? \'block\' : \'none\';',
    '    if (!lista.length) {',
    '      cajaVersiones.appendChild(estilo(crear(\'div\', \'Este pack no tiene versiones ZIP.\'), \'color:rgba(255,255,255,.65);font-size:13px;\'));',
    '      return;',
    '    }',
    '    lista.slice(0, 30).forEach(function (v) {',
    '      var b = botonAccion(\'Instalar solo\', true);',
    '      b.addEventListener(\'click\', function () { instalarVersion(v, pack.nombre, b); });',
    '      cajaVersiones.appendChild(filaItem(v.nombre, (v.tam ? tamTexto(v.tam) + \' · \' : \'\') + (v.version || \'\'), [b]));',
    '    });',
    '  }',
    '',
    '  function instalarVersion(v, nombrePack, botonEl) {',
    '    if (botonEl) botonEl.disabled = true;',
    '    estado(\'Descargando «\' + v.nombre + \'»…\');',
    '    fetch(v.url).then(function (res) {',
    '      if (!res.ok) throw new Error(\'Descarga: HTTP \' + res.status);',
    '      return res.arrayBuffer();',
    '    }).then(function (buf) {',
    '      estado(\'Instalando «\' + nombrePack + \'» en el juego…\');',
    '      return instalarDesdeBytes(buf, nombreArchivoDeUrl(v.url) || (nombrePack + \'.zip\'));',
    '    }).then(function (r) {',
    '      estado(\'✓ «\' + nombrePack + \'» instalado solo dentro del juego (carpeta \' + r.carpeta + \'). \' + (r.activado',
    '        ? \'Quedará activado al reiniciar el juego; si ya estás jugando, actívalo en Opciones → Packs y pulsa F3+T para aplicarlo ya.\'',
    '        : \'Ábrelo en Opciones → Packs dentro del juego, muévelo arriba y pulsa Hecho para aplicarlo.\'));',
    '    }).catch(function (e) {',
    '      registrarErrorPack(\'instalar: \' + (e && e.message ? e.message : e));',
    '      estado(\'No se pudo instalar: \' + (e && e.message ? e.message : e));',
    '    }).then(function () {',
    '      if (botonEl) botonEl.disabled = false;',
    '    });',
    '  }',
    '',
    '  function buscarModrinth(texto) {',
    '    var facets = encodeURIComponent(\'[["project_type:resourcepack"]]\');',
    '    return fetch(\'https://api.modrinth.com/v2/search?query=\' + encodeURIComponent(texto) + \'&facets=\' + facets + \'&limit=20\')',
    '      .then(function (res) {',
    '        if (!res.ok) throw new Error(\'Modrinth respondió \' + res.status);',
    '        return res.json();',
    '      })',
    '      .then(function (datos) {',
    '        return (datos.hits || []).map(function (h) {',
    '          return { fuente: \'modrinth\', id: h.project_id, nombre: h.title, descargas: h.downloads };',
    '        });',
    '      });',
    '  }',
    '',
    '  function buscarCF(texto) {',
    '    var clave = inputCf ? inputCf.value.trim() : \'\';',
    '    if (!clave) throw new Error(\'Pega tu clave API de CurseForge en la casilla de arriba (se guarda solo en tu navegador) o usa Modrinth.\');',
    '    return fetch(\'https://api.curseforge.com/v1/mods/search?gameId=4321&classId=12&searchFilter=\' + encodeURIComponent(texto) + \'&pageSize=20&sortField=Relevancy&sortOrder=desc\', { headers: { \'x-api-key\': clave } })',
    '      .then(function (res) {',
    '        if (!res.ok) throw new Error(\'CurseForge respondió \' + res.status);',
    '        return res.json();',
    '      })',
    '      .then(function (datos) {',
    '        return (datos.data || []).map(function (m) {',
    '          return { fuente: \'curseforge\', id: String(m.id), nombre: m.name, descargas: m.downloadCount };',
    '        });',
    '      });',
    '  }',
    '',
    '  function buscar() {',
    '    var texto = inputQ.value.trim();',
    '    limpiarVersiones();',
    '    limpiarNodos(cajaResultados);',
    '    if (texto.length < 2) { estado(\'Escribe al menos 2 letras del nombre.\'); return; }',
    '    estado(\'Buscando…\');',
    '    var prom = selectFuente.value === \'curseforge\' ? buscarCF(texto) : buscarModrinth(texto);',
    '    prom.then(function (lista) {',
    '      pintarResultados(lista);',
    '      estado(lista.length ? \'\' : \'Sin resultados. Prueba otro nombre.\');',
    '    }).catch(function (e) {',
    '      registrarErrorPack(\'buscar: \' + (e && e.message ? e.message : e));',
    '      estado(\'No pude buscar: \' + (e && e.message ? e.message : e) + (selectFuente.value === \'curseforge\' ? \' CurseForge suele bloquear el navegador: usa Modrinth.\' : \'\'));',
    '    });',
    '  }',
    '',
    '  function verVersiones(pack) {',
    '    limpiarNodos(cajaVersiones);',
    '    tituloVersiones.style.display = \'block\';',
    '    cajaVersiones.appendChild(estilo(crear(\'div\', \'Cargando versiones…\'), \'color:rgba(255,255,255,.65);font-size:13px;\'));',
    '    var prom;',
    '    if (pack.fuente === \'curseforge\') {',
    '      var clave = inputCf ? inputCf.value.trim() : \'\';',
    '      prom = fetch(\'https://api.curseforge.com/v1/mods/\' + encodeURIComponent(pack.id) + \'/files?pageSize=50\', { headers: { \'x-api-key\': clave } })',
    '        .then(function (res) {',
    '          if (!res.ok) throw new Error(\'CurseForge respondió \' + res.status);',
    '          return res.json();',
    '        })',
    '        .then(function (datos) {',
    '          return (datos.data || []).filter(function (f) { return /\\.zip$/i.test(f.fileName || \'\') && f.downloadUrl; }).map(function (f) {',
    '            return { nombre: f.displayName || f.fileName, version: f.fileName, tam: f.fileLength, url: f.downloadUrl };',
    '          });',
    '        });',
    '    } else {',
    '      prom = fetch(\'https://api.modrinth.com/v2/project/\' + encodeURIComponent(pack.id) + \'/version\')',
    '        .then(function (res) {',
    '          if (!res.ok) throw new Error(\'Modrinth respondió \' + res.status);',
    '          return res.json();',
    '        })',
    '        .then(function (datos) {',
    '          var lista = [];',
    '          (Array.isArray(datos) ? datos : []).forEach(function (v) {',
    '            var archivos = Array.isArray(v.files) ? v.files : [];',
    '            var zip = null;',
    '            for (var i = 0; i < archivos.length && !zip; i++) {',
    '              if (archivos[i].primary && /\\.zip$/i.test(archivos[i].filename || \'\')) zip = archivos[i];',
    '            }',
    '            for (var j = 0; j < archivos.length && !zip; j++) {',
    '              if (/\\.zip$/i.test(archivos[j].filename || \'\')) zip = archivos[j];',
    '            }',
    '            if (zip) lista.push({ nombre: v.name || v.version_number, version: v.version_number || \'\', tam: zip.size, url: zip.url });',
    '          });',
    '          return lista;',
    '        });',
    '    }',
    '    prom.then(function (lista) {',
    '      pintarVersiones(lista, pack);',
    '    }).catch(function (e) {',
    '      registrarErrorPack(\'versiones: \' + (e && e.message ? e.message : e));',
    '      estado(\'No pude cargar las versiones: \' + (e && e.message ? e.message : e));',
    '      limpiarVersiones();',
    '    });',
    '  }',
    '',
    '  function protegerTecladoDelJuego() {',
    '    function dentro(ev) {',
    '      return !!(panel && panel.style.display !== \'none\' && ev && ev.target && panel.contains && panel.contains(ev.target));',
    '    }',
    '    function parar(ev) {',
    '      if (ev && ev.stopPropagation) ev.stopPropagation();',
    '      if (ev && ev.stopImmediatePropagation) ev.stopImmediatePropagation();',
    '    }',
    '    // El juego escucha el teclado en window (y puede hacer preventDefault):',
    '    // cortamos la propagacion en captura SIN preventDefault, asi el texto',
    '    // entra en el input pero las teclas no llegan al juego.',
    '    window.addEventListener(\'keydown\', function (ev) {',
    '      if (!dentro(ev)) return;',
    '      if (ev.target === inputQ && ev.key === \'Enter\') buscar();',
    '      parar(ev);',
    '    }, true);',
    '    window.addEventListener(\'keyup\', function (ev) { if (dentro(ev)) parar(ev); }, true);',
    '    window.addEventListener(\'keypress\', function (ev) { if (dentro(ev)) parar(ev); }, true);',
    '    window.addEventListener(\'mousedown\', function (ev) { if (dentro(ev)) parar(ev); }, true);',
    '    window.addEventListener(\'pointerdown\', function (ev) { if (dentro(ev)) parar(ev); }, true);',
    '  }',
    '',
    '  function crearUI() {',
    '    if (!document.body || boton) return;',
    '    boton = estilo(crear(\'a\', \'🎨 Packs\'), \'position:fixed;left:10px;bottom:10px;z-index:999990;padding:8px 12px;border-radius:999px;border:2px solid rgba(255,255,255,.7);background:rgba(20,40,30,.88);color:#fff;font:700 13px system-ui,sans-serif;text-decoration:none;cursor:pointer;\');',
    '    boton.id = \'iesCraftPacksBtn\';',
    '    boton.setAttribute(\'aria-label\', \'Texture packs: buscar e instalar sin salir del juego\');',
    '    boton.addEventListener(\'click\', function (ev) {',
    '      if (ev && ev.preventDefault) ev.preventDefault();',
    '      alternarPanel();',
    '    });',
    '',
    '    panel = estilo(crear(\'div\'), \'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(640px,94vw);max-height:88vh;overflow-y:auto;z-index:999991;display:none;padding:18px;border-radius:16px;border:2px solid rgba(255,255,255,.35);background:rgba(8,19,14,.97);color:#eef7f1;font:14px system-ui,sans-serif;box-shadow:0 18px 60px rgba(0,0,0,.6);\');',
    '    panel.id = \'iesCraftPacksPanel\';',
    '    panel.addEventListener(\'mousedown\', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); });',
    '    panel.addEventListener(\'pointerdown\', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); });',
    '',
    '    var cabecera = estilo(crear(\'div\'), \'display:flex;align-items:center;gap:10px;margin-bottom:6px;\');',
    '    cabecera.appendChild(estilo(crear(\'strong\', \'🎨 Texture packs — se instalan solos\'), \'flex:1;font-size:17px;color:#fff;\'));',
    '    var cerrar = botonAccion(\'✕\', false);',
    '    cerrar.addEventListener(\'click\', function () { alternarPanel(false); });',
    '    var btnErrores = botonAccion(\'📋 Errores\', false);',
    '    btnErrores.addEventListener(\'click\', function () {',
    '      try { if (window.__iesCraftCopiarErrores) window.__iesCraftCopiarErrores(); } catch (e) {}',
    '      estado(\'Errores copiados para pegarlos en el chat. Si no se copiaron solos, quedan impresos en la consola (F12) con el texto completo.\');',
    '    });',
    '    cabecera.appendChild(btnErrores);',
    '    cabecera.appendChild(cerrar);',
    '    panel.appendChild(cabecera);',
    '    panel.appendChild(estilo(crear(\'p\', \'Busca en Modrinth (o CurseForge con tu clave), pulsa «Instalar solo» y el pack se descarga y queda instalado dentro del juego, listo en Opciones → Packs.\'), \'color:rgba(255,255,255,.65);font-size:13px;line-height:1.5;margin:0 0 12px;\'));',
    '',
    '    var fila = estilo(crear(\'div\'), \'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;\');',
    '    inputQ = crear(\'input\');',
    '    inputQ.type = \'text\';',
    '    inputQ.maxLength = 60;',
    '    inputQ.placeholder = \'Nombre del pack (p. ej. Faithful)\';',
    '    estilo(inputQ, \'flex:1 1 240px;min-width:0;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.4);color:#fff;font-size:14px;\');',
    '    inputQ.addEventListener(\'keydown\', function (ev) { if (ev && ev.key === \'Enter\') buscar(); });',
    '    fila.appendChild(inputQ);',
    '    selectFuente = crear(\'select\');',
    '    estilo(selectFuente, \'padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.4);color:#fff;font-size:14px;\');',
    '    var opM = crear(\'option\', \'Modrinth\');',
    '    opM.value = \'modrinth\';',
    '    var opC = crear(\'option\', \'CurseForge\');',
    '    opC.value = \'curseforge\';',
    '    selectFuente.appendChild(opM);',
    '    selectFuente.appendChild(opC);',
    '    fila.appendChild(selectFuente);',
    '    var btnBuscar = botonAccion(\'Buscar\', true);',
    '    btnBuscar.addEventListener(\'click\', buscar);',
    '    fila.appendChild(btnBuscar);',
    '    panel.appendChild(fila);',
    '',
    '    filaClave = estilo(crear(\'div\'), \'display:none;margin-bottom:8px;\');',
    '    inputCf = crear(\'input\');',
    '    inputCf.type = \'password\';',
    '    inputCf.maxLength = 80;',
    '    inputCf.placeholder = \'Tu clave API de CurseForge (solo en tu navegador)\';',
    '    inputCf.setAttribute(\'autocomplete\', \'off\');',
    '    estilo(inputCf, \'width:100%;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.4);color:#fff;font-size:14px;\');',
    '    try { inputCf.value = localStorage.getItem(\'iesCraftCfKey\') || \'\'; } catch (e) {}',
    '    inputCf.addEventListener(\'change\', function () {',
    '      try {',
    '        if (inputCf.value.trim()) localStorage.setItem(\'iesCraftCfKey\', inputCf.value.trim());',
    '        else localStorage.removeItem(\'iesCraftCfKey\');',
    '      } catch (e) {}',
    '    });',
    '    filaClave.appendChild(inputCf);',
    '    panel.appendChild(filaClave);',
    '    selectFuente.addEventListener(\'change\', function () {',
    '      filaClave.style.display = selectFuente.value === \'curseforge\' ? \'block\' : \'none\';',
    '    });',
    '',
    '    cajaEstado = estilo(crear(\'div\'), \'min-height:20px;font-size:13px;line-height:1.5;color:#8fe3b0;margin:6px 0;\');',
    '    panel.appendChild(cajaEstado);',
    '    cajaResultados = crear(\'div\');',
    '    panel.appendChild(cajaResultados);',
    '    tituloVersiones = estilo(crear(\'h3\', \'Versiones\'), \'display:none;margin:16px 0 6px;color:#fff;font-size:15px;\');',
    '    panel.appendChild(tituloVersiones);',
    '    cajaVersiones = crear(\'div\');',
    '    panel.appendChild(cajaVersiones);',
    '',
    '    document.body.appendChild(boton);',
    '    document.body.appendChild(panel);',
    '    protegerTecladoDelJuego();',
    '  }',
    '',
    '  if (document.readyState === \'loading\') {',
    '    document.addEventListener(\'DOMContentLoaded\', crearUI);',
    '  } else {',
    '    crearUI();',
    '  }',
    '})();',
    '</script>'
  ].join('\n');
  const scriptCompleto = script + '\n' + packsPanelScript;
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
