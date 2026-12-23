import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildClientOptions,
  getClientConnectSources,
  getPublicAddress,
  getZeusBridgeConnectSources,
  getZeusBridgeAddress,
  buildZeusHtml,
  loadConfig,
  serializeForInlineScript,
  toPublicServer,
  validateConfig,
  ConfigError
} from '../src/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const original = loadConfig(path.join(ROOT, 'config', 'servers.json'));
const copy = () => structuredClone(original);
const request = (host = 'play.ies.example', protocol = 'https') => ({
  protocol,
  headers: { host, 'x-forwarded-proto': protocol, 'x-forwarded-host': host }
});

test('la configuración de ejemplo es válida y solo trae Supervivencia', () => {
  const config = validateConfig(copy());
  assert.equal(config.servers.length, 1);
  assert.equal(config.servers[0].id, 'supervivencia');
});

test('la dirección pública usa WSS y no filtra el upstream interno', () => {
  const config = copy();
  const server = config.servers[0];
  assert.equal(getPublicAddress(request(), server), 'wss://play.ies.example/gateway/supervivencia');
  const publicServer = toPublicServer(request(), server);
  assert.equal(publicServer.publicAddress, 'wss://play.ies.example/gateway/supervivencia');
  assert.equal('upstream' in publicServer, false);
  assert.equal(JSON.stringify(publicServer).includes('127.0.0.1'), false);
});

test('el cliente aplica privacidad y conexión automática seleccionada', () => {
  const options = buildClientOptions(request(), copy(), 'supervivencia');
  assert.equal(options.lang, 'es_ES');
  assert.equal(options.allowVoiceClient, false);
  assert.equal(options.allowUpdateSvc, false);
  assert.equal(options.allowUpdateDL, false);
  assert.equal(options.allowFNAWSkins, true);
  assert.equal(options.allowServerRedirects, false);
  assert.equal(options.forceProfanityFilter, true);
  assert.equal(options.joinServer, 'wss://play.ies.example/gateway/supervivencia');
  assert.equal(options.servers.length, 1);
  assert.equal(buildClientOptions(request(), copy()).joinServer, undefined);
});

test('CSP solo añade el origen propio y destinos explícitamente autorizados', () => {
  const config = copy();
  config.client.relays = [{ addr: 'wss://relay.ies.example/', comment: 'Relay del centro', primary: true }];
  const sources = getClientConnectSources(request(), validateConfig(config));
  assert.deepEqual(sources, ['wss://play.ies.example', 'wss://relay.ies.example']);
});

test('el puente 26.2 propio se autoriza en el mismo host que sirve el portal', () => {
  assert.deepEqual(
    getZeusBridgeConnectSources(request('192.168.1.132:3000', 'http')),
    ['ws://192.168.1.132:8081', 'wss://192.168.1.132:8082', 'ws://*:*', 'wss://*:*']
  );
  assert.deepEqual(
    getZeusBridgeConnectSources(request('localhost:3000', 'http')),
    ['ws://localhost:8081', 'wss://localhost:8082', 'ws://*:*', 'wss://*:*']
  );
  assert.deepEqual(
    getZeusBridgeConnectSources(request('[::1]:3000', 'http')),
    ['ws://[::1]:8081', 'wss://[::1]:8082', 'ws://*:*', 'wss://*:*']
  );
  assert.deepEqual(getZeusBridgeConnectSources(request('host_malo!', 'http')), []);
});

test('la dirección del puente 26.2 de este PC se calcula según cómo se abre el portal', () => {
  const lan = { WiFi: [{ family: 'IPv4', internal: false, address: '192.168.1.50' }] };
  assert.equal(getZeusBridgeAddress(request('localhost:3000', 'http'), lan), 'ws://localhost:8081');
  assert.equal(getZeusBridgeAddress(request('127.0.0.1:3000', 'http'), lan), 'ws://localhost:8081');
  assert.equal(getZeusBridgeAddress(request('192.168.1.132:3000', 'http'), lan), 'ws://192.168.1.132:8081');
  assert.equal(getZeusBridgeAddress(request('tunel.example:3000', 'http'), lan), 'ws://192.168.1.50:8081');
  assert.equal(getZeusBridgeAddress(request('tunel.example:3000', 'http'), {}), 'ws://tunel.example:8081');
  assert.equal(getZeusBridgeAddress(request('host_malo!', 'http'), lan), null);
  const lanNumericFamily = { Ethernet: [{ family: 4, internal: false, address: '10.0.0.8' }] };
  assert.equal(getZeusBridgeAddress(request('tunel.example:3000', 'http'), lanNumericFamily), 'ws://10.0.0.8:8081');
});

test('la página zeus lleva español por defecto, menú de arranque y F4 como perspectiva', () => {
  const plantilla = '<!doctype html><html><body><script>window.eaglercraftXOpts = {\n\t\t\tcontainer: "game_frame",\n\t\t\tallowBootMenu: false,\n\t\t\tworldsDB: "worlds"\n\t\t};</script></body></html>';
  const html = buildZeusHtml(plantilla);
  assert.match(html, /window\.eaglercraftXOpts = \{ lang: "es_es",/);
  assert.match(html, /allowBootMenu: true/);
  assert.equal(html.includes('allowBootMenu: false'), false);
  // El script de F4 va dentro del body y traduce F4 -> F5.
  assert.ok(html.indexOf('__iesCraftF4toF5') < html.lastIndexOf('</body>'));
  assert.match(html, /['"]F4['"]/);
  assert.match(html, /['"]F5['"]/);
  assert.match(html, /keydown/);
  assert.ok(html.includes('__iesCraftF4toF5v6'));
  assert.ok(html.includes('iesCraftControlsV1'));
  assert.ok(html.includes('Controles en pantalla'));
  assert.ok(html.includes('crearJoystick'));
  assert.ok(html.includes("id: 'joystick'"));
  assert.ok(html.includes('KeyW'));
  assert.ok(html.includes('data-ies-ui'));
  assert.ok(html.includes('revisarWASD'));
  assert.ok(html.includes('rompiendo'));
  assert.ok(html.includes('touch=1'));
  assert.ok(html.includes('eaglerTouchControls'));
  assert.ok(html.includes('iesCraftSkinEnlace'));
  assert.ok(html.includes('/api/skins/enlace'));
  assert.ok(html.includes('__iesCraftCopiarErrores'));
  assert.ok(html.includes('__iesCraftErrores'));
  assert.ok(html.includes("'.github.io'"), 'en GitHub Pages no se anuncia la skin (sin 405 en consola)');
  assert.ok(html.includes('__iesCraftPacksV4'));
  assert.ok(html.includes('iesCraftPacksBtn'));
  assert.ok(html.includes('__iesCraftInstalarPackDesdeBytes'));
  assert.ok(html.includes('Editar posiciones'));
  assert.ok(html.includes('Restablecer'));
  assert.ok(html.includes('Inventario (E)'));
  assert.ok(html.includes('__iesCraftLangEsV3'));
  assert.ok(html.includes('Persp.'));
  assert.match(html, /desdeAbajo: 230/);
  assert.ok(html.includes('es-ES'));
  // Una version anterior (v2: es_ES y script solo al final del body) se
  // actualiza a la v3 (idioma en el head + F4) sin acumularse.
  const v2 = buildZeusHtml(plantilla)
    .replaceAll('__iesCraftF4toF5v6', '__iesCraftF4toF5v3')
    .replaceAll('__iesCraftLangEsV3', '__iesCraftLangEsV2')
    .replace('lang: "es_es"', 'lang: "es_ES"');
  const actualizada = buildZeusHtml(v2);
  assert.match(actualizada, /window\.eaglercraftXOpts = \{ lang: "es_es",/);
  assert.equal(actualizada.includes('__iesCraftF4toF5v3'), false);
  assert.equal(actualizada.includes('__iesCraftLangEsV2'), false);
  assert.equal(actualizada.split('__iesCraftF4toF5v6').length - 1, 2);
  assert.equal(actualizada.split('__iesCraftLangEsV3').length - 1, 2);
  // Con <head>: el forzado de idioma va en la cabecera, antes del arranque.
  const conHead = buildZeusHtml('<html><head><title>x</title></head><body><script>window.eaglercraftXOpts = {};</script></body></html>');
  assert.ok(conHead.indexOf('__iesCraftLangEsV3') < conHead.indexOf('</head>'));
  assert.ok(conHead.indexOf('__iesCraftF4toF5v3') < conHead.lastIndexOf('</body>'));
  assert.equal(buildZeusHtml(conHead), conHead);
  // Idempotente: un HTML ya modificado (el versionado en el repo) no se duplica al servirlo.
  assert.equal(buildZeusHtml(html), html);
  // La 26.3 no marca sounds.epk con background:true: la musica externa
  // tambien se anade tras esa entrada (fallback de las entradasMusica).
  const plano263 = '<!doctype html><html><body><script>window.eaglercraftXOpts = { assetsURI: [\n\t\t\t\t{ url: "sounds.epk?v=x", path: "" },\n\t\t\t\t],\n\t\t\tlocalesURI: "lang/" };</script></body></html>';
  const conMusica263 = buildZeusHtml(plano263);
  assert.equal((conMusica263.match(/url: "music\.epk"/g) || []).length, 1, 'music.epk tras sounds.epk (26.3)');
  assert.equal((conMusica263.match(/url: "music4\.epk"/g) || []).length, 1, 'music4.epk tras sounds.epk (26.3)');
  assert.equal(buildZeusHtml(conMusica263), conMusica263, 'la musica 26.3 no se duplica al re-aplicar');
  // Sin anclas (otro build de cliente): no rompe y el script va al final.
  const sinAnclas = buildZeusHtml('<html><p>otro cliente</p></html>');
  assert.equal(sinAnclas.includes('es_ES'), false);
  assert.ok(sinAnclas.trimEnd().endsWith('</script>'));
});

test('buildZeusHtml: la versión objetivo de packs es la del cliente (26.3/26.4) y viene el descargador de shaders', () => {
  const plantilla = '<!doctype html><html><body><script>window.eaglercraftXOpts = {};</script></body></html>';
  assert.match(buildZeusHtml(plantilla, '26.4'), /var VERSION_OBJETIVO = '26\.4';/);
  assert.match(buildZeusHtml(plantilla, '26.3'), /var VERSION_OBJETIVO = '26\.3';/);
  assert.match(buildZeusHtml(plantilla), /var VERSION_OBJETIVO = '26\.2';/, 'sin argumento, la 26.2 de siempre');
  assert.match(buildZeusHtml(plantilla, 'basura'), /var VERSION_OBJETIVO = '26\.2';/, 'versión inválida cae a 26.2');
  const v264 = buildZeusHtml(plantilla, '26.4');
  assert.equal(buildZeusHtml(v264, '26.4'), v264, 'idempotente con la misma versión');
  // El mini-panel de shaders (descargador al portal) va en el bloque
  // inyectado, con su marca, y no se duplica al re-aplicar.
  assert.ok(v264.includes('__iesCraftShadersV1'));
  assert.ok(v264.includes('/api/shaders/buscar'));
  assert.ok(v264.includes('/api/shaders/versiones'));
  assert.ok(v264.includes('/api/shaders/descargar'));
  assert.equal(v264.split('__iesCraftShadersV1').length - 1, 2);
  // Sin servidor del portal (GitHub Pages): modo directo a Modrinth.
  assert.ok(v264.includes('modoDirecto'), 'el panel de shaders tiene modo directo');
  assert.ok(v264.includes('buscarModrinthDirecto'), 'busca en Modrinth desde el navegador');
  assert.ok(v264.includes('project_type:shader'), 'filtra por shaders en el modo directo');
  assert.ok(v264.includes('descargarDirecto'), 'descarga el ZIP en el dispositivo en modo directo');
});

test('serialización impide cerrar el script por datos maliciosos', () => {
  const result = serializeForInlineScript({ name: '</script><script>alert(1)</script>&' });
  assert.equal(result.includes('</script>'), false);
  assert.equal(result.includes('<script>'), false);
  assert.ok(result.includes('\\u003c'));
});

test('rechaza destinos HTTP, ids duplicados y rutas públicas incoherentes', () => {
  const badProtocol = copy();
  badProtocol.servers[0].upstream = 'http://127.0.0.1:8082/';
  assert.throws(() => validateConfig(badProtocol), ConfigError);

  const duplicate = copy();
  duplicate.servers.push(structuredClone(duplicate.servers[0]));
  assert.throws(() => validateConfig(duplicate), /duplicado/);

  const badPath = copy();
  badPath.servers[0].publicPath = '/gateway/otro';
  assert.throws(() => validateConfig(badPath), /publicPath/);
});

test('la página zeus entra con tu nombre elegido (defaultUsername), no con Guest_...', () => {
  const html = buildZeusHtml('<html><head></head><body><script>window.eaglercraftXOpts = {};</script></body></html>');
  assert.ok(html.includes('iesCraftNombreZeus'));
  assert.ok(html.includes('window.__iesCraftNombreZeus = nombreElegido'));
  assert.ok(html.includes('defaultUsername: window.__iesCraftNombreZeus || undefined,'));
  assert.ok(!html.includes('¿Cómo te llamas en el juego?'), 'sin prompt de nombre al principio');
  assert.ok(html.includes("get('nombre')"));
  assert.ok(!html.includes('window.prompt(mensajeNombre, candidato)'));
  assert.ok(!html.includes('Último usado: '));
  assert.ok(html.includes('username: window.__iesCraftNombreZeus || undefined,'));
  assert.ok(html.includes('valorS.replace(/Guest_'));
  assert.equal(buildZeusHtml(html), html);
  // El archivo versionado (el que publica GitHub Pages) lleva el mismo bloque.
  const versionado = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v262', 'index.html'), 'utf8');
  assert.ok(versionado.includes('iesCraftNombreZeus'));
  assert.ok(versionado.includes('window.__iesCraftNombreZeus = nombreElegido'));
  assert.ok(versionado.includes('defaultUsername: window.__iesCraftNombreZeus || undefined,'));
  assert.ok(!versionado.includes('window.prompt(mensajeNombre, candidato)'));
  assert.ok(!versionado.includes('Último usado: '));
  assert.ok(versionado.includes('username: window.__iesCraftNombreZeus || undefined,'));
  assert.ok(versionado.includes('valorS.replace(/Guest_'));
  assert.ok(versionado.includes('crearJoystick'));
  assert.ok(html.includes('sincronizarLetras'), 'las letras WASD se ligan al joystick');
  assert.ok(html.includes('data-ies-wasd-previo'), 'las letras guardan su display para restaurarlas');
  assert.ok(html.includes('La base sigue un poco al dedo'), 'la base del joystick sigue al dedo');
  assert.ok(html.includes("(96 + tam * 2)"), 'el engranaje se coloca junto al joystick');
  assert.ok(versionado.includes('sincronizarLetras'), 'el cliente versionado lleva la sincronizacion');
  assert.ok(html.includes('iesCraftVisionV1'), 'el panel guarda la vision (fullbright)');
  assert.ok(html.includes('Fullbright (ver en la oscuridad)'), 'interruptor fullbright en el panel');
  assert.ok(html.includes('/xray-pack.zip'), 'descarga del pack xray desde el panel');
  assert.ok(versionado.includes('iesCraftVisionV1'), 'el cliente versionado lleva la vision');
  // Modo sin copyright: el panel del cliente retira los EPK de la musica
  // oficial (Mojang/C418) del assetsURI antes de que arranque el juego,
  // con ?sincopyright=1 en la URL o el ajuste guardado en el navegador.
  assert.ok(versionado.includes('iesCraftSinCopyright'), 'filtro sin copyright en el cliente versionado');
  assert.ok(versionado.includes('sincopyright(=|&|$)'), 'el filtro lee ?sincopyright de la URL');
  assert.ok(html.includes('iesCraftSinCopyright'), 'buildZeusHtml inyecta el filtro');
  assert.ok(html.includes("get('instancia')"), 'buildZeusHtml lee ?instancia de la URL');
  assert.ok(html.includes("'worlds-' + instLimpio"), 'la instancia usa su propia base de mundos');
  assert.ok(html.includes("'resourcePacks-' + instLimpio"), 'la instancia usa su propia base de packs');
  assert.ok(versionado.includes("'worlds-' + instLimpio"), 'el cliente versionado lleva el selector de instancia');
  // Botones del menu principal (Packs y Sin copyright) en vez de la
  // pildora flotante: se muestran solo en el menu via screenChanged.
  assert.ok(versionado.includes('iesCraftMenuBtns'), 'contenedor de botones de menu');
  assert.ok(versionado.includes('iesCraftCopyrightBtn'), 'boton de modo sin copyright en el menu');
  assert.ok(versionado.includes('screenChanged'), 'deteccion del menu principal por hook');
  assert.ok(versionado.includes('[IESCraft][pantalla]'), 'el formato de screenChanged se registra para el volcado');
  assert.ok(versionado.includes('.screenChanged = handlerPantalla'), 'el hook se registra arriba y en hooks');
  assert.ok(versionado.includes('colocarBotonesMenu'), 'la columna se coloca bajo los botones nativos');
  assert.ok(versionado.includes('lobby|portada'), 'nombres alternativos del menu no esconden Packs');
  assert.ok(versionado.includes('portada|option'), 'los botones tambien viven en Opciones');
  assert.ok(versionado.includes('rect.right - w - 14'), 'la columna va en la esquina inferior derecha del canvas');
  assert.ok(versionado.includes('recolocaTimer'), 'la columna se recoloca mientras el canvas se asienta');
  // El boton Packs vive dentro de contenedorMenu: si al final de crearUI se
  // re-anade al body, appendChild lo mueve fuera de la columna y no se ve
  // (solo se veia «Sin copyright» en la captura del usuario).
  assert.ok(versionado.includes('contenedorMenu.appendChild(boton)'), 'Packs va dentro del contenedor de menu');
  assert.equal(versionado.includes('document.body.appendChild(boton);\n    document.body.appendChild(panel)'), false, 'Packs no se re-anade suelto al body al cerrar crearUI');
  assert.equal(html.includes('document.body.appendChild(boton);\n    document.body.appendChild(panel)'), false, 'buildZeusHtml tampoco re-anade Packs al body');
  assert.ok(!versionado.includes('position:fixed;left:10px;bottom:10px;z-index:999990'), 'sin la pildora flotante de packs');
  assert.ok(html.includes('iesCraftCopyrightBtn'), 'buildZeusHtml inyecta los botones de menu');
  // Zona de descargas del panel: cada pack en descarga con su porcentaje.
  assert.ok(versionado.includes('iesCraftDescargas'), 'zona de descargas en el panel de packs');
  assert.ok(versionado.includes("crear('h3', 'Descargas')"), 'titulo de la zona de descargas');
  assert.ok(versionado.includes('descargarConProgreso'), 'descarga por trozos con progreso');
  assert.ok(versionado.includes('getReader'), 'lectura por streams para el porcentaje real');
  assert.ok(versionado.includes('porcentajeDescarga'), 'calculo del porcentaje de cada descarga');
  assert.ok(versionado.includes('Limpiar terminadas'), 'limpieza de descargas terminadas');
  assert.ok(html.includes('iesCraftDescargas'), 'buildZeusHtml inyecta la zona de descargas');
  // Pasador de mundos: botón en «Un jugador» que copia mundos de otras
  // versiones (p. ej. la base ies-craft-worlds de la 1.8.8) a la 26.2.
  assert.ok(versionado.includes('iesCraftPasadorBtn'), 'boton del pasador de mundos');
  assert.ok(versionado.includes('iesCraftPasadorPanel'), 'panel del pasador de mundos');
  assert.ok(versionado.includes('copiarMundosA26'), 'copia de mundos a la base de la 26.2');
  assert.ok(versionado.includes('escanearFuentesMundos'), 'busqueda de mundos en otras bases del navegador');
  assert.ok(versionado.includes('ies-craft-worlds'), 'la base de mundos de la 1.8.8 del centro es una fuente');
  assert.ok(versionado.includes('RE_PASADOR'), 'el pasador solo sale en la pantalla de Un jugador');
  assert.ok(html.includes('iesCraftPasadorBtn'), 'buildZeusHtml inyecta el pasador de mundos');
  // El pasador pide un ZIP del mundo desde su panel (sin que el mundo tenga
  // que estar ya guardado en el navegador por la version vieja).
  assert.ok(versionado.includes('iesCraftPasadorZip'), 'selector de ZIP del mundo en el pasador');
  assert.ok(versionado.includes('Seleccionar ZIP del mundo'), 'el pasador pide seleccionar un ZIP');
  assert.ok(versionado.includes('manejarArchivoZipPasador'), 'lectura del ZIP elegido por el usuario');
  assert.ok(versionado.includes('analizarMundosZip'), 'busqueda de level.dat dentro del ZIP');
  assert.ok(versionado.includes('copiarMundosZipA26'), 'copia del mundo del ZIP a la 26.2');
  assert.ok(html.includes('iesCraftPasadorZip'), 'buildZeusHtml inyecta el selector de ZIP');
  // Al pasar el mundo a la 26.2 tambien se descarga su ZIP al dispositivo.
  assert.ok(versionado.includes('descargarZipsAutomaticos'), 'descarga automatica del ZIP al pasar el mundo');
  assert.ok(versionado.includes('blobDeCarpetaDb'), 'el ZIP se construye desde la carpeta ya copiada en la 26.2');
  assert.ok(versionado.includes('iesCraftPasadorDescarga-'), 'botones manuales de descarga del ZIP de cada mundo pasado');
  assert.ok(versionado.includes('application/zip'), 'la descarga es un archivo zip');
  assert.ok(versionado.includes('Su ZIP se ha descargado'), 'confirmacion de la descarga en el panel');
  assert.ok(html.includes('descargarZipsAutomaticos'), 'buildZeusHtml inyecta la descarga del ZIP');
  // Conversion 1.8 -> moderna: la 26.2 rechaza level.dat sin DataVersion, asi
  // que el pasador convierte level.dat y region/*.mca al pasar mundos viejos.
  assert.ok(versionado.includes('transformarArchivosMundo'), 'el pasador convierte los mundos antiguos antes de copiarlos');
  assert.ok(versionado.includes('convertirRegionMca'), 'conversion de los chunks 1.8 a block_states modernos');
  assert.ok(versionado.includes('convertirLevelDat'), 'conversion del level.dat 1.8 a formato moderno');
  assert.ok(versionado.includes('block_states'), 'los chunks convertidos usan paleta block_states');
  assert.ok(versionado.includes('mundos antiguos'), 'el panel avisa de la conversion automatica');
  assert.ok(html.includes('transformarArchivosMundo'), 'buildZeusHtml inyecta el conversor de mundos');
  // Bootstrap del server-worker: tamaños de assets.epk corregidos a los del
  // payload reempaquetado (si no: "inline server asset size mismatch").
  const mTag = versionado.match(/id="eag-inline-assets-br" data-size="(\d+)" data-raw-size="(\d+)"/);
  assert.ok(mTag, 'tag del payload de assets con tamaños');
  assert.ok(versionado.includes(`base64Bytes(encoded, ${mTag[1]}, \\"asset\\")`));
  assert.ok(versionado.includes(`new Uint8Array(${mTag[2]})).buffer`));
  assert.equal(versionado.includes('base64Bytes(encoded, 5987706,'), false);
  assert.equal(versionado.includes('new Uint8Array(15589048)'), false);
});

test('la 26.3 (empaquetado plano) trae el tamaño del payload corregido en el bootstrap del worker', () => {
  // Su bootstrap no usa base64Bytes: lleva `var size = <n>;` escrito a
  // fuego en la plantilla del worker. Con el tamaño viejo el worker
  // abortaba al cargar el mundo ("Could not download EPK file
  // eagler-inline-payload://assets.epk"), verificado en el móvil.
  const versionado = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v263', 'index.html'), 'utf8');
  const mTag = versionado.match(/id="eag-inline-assets" data-size="(\d+)"/);
  assert.ok(mTag, 'tag del payload plano con tamaño');
  const mLit = versionado.match(/var size = (\d+);\\n\s*var out = new Uint8Array\(size\);/);
  assert.ok(mLit, 'literal del bootstrap del worker (plano)');
  assert.equal(mLit[1], mTag[1], 'el worker debe decodificar con el tamaño reempaquetado');
  // Al servir un archivo con el literal obsoleto, buildZeusHtml lo corrige.
  const obsoleto = versionado.replace(/var size = \d+;\\n(\s*var out = new Uint8Array\(size\);)/, 'var size = 7142568;\\n$1');
  assert.ok(obsoleto.includes('var size = 7142568;'));
  const corregido = buildZeusHtml(obsoleto);
  const mLit2 = corregido.match(/var size = (\d+);\\n\s*var out = new Uint8Array\(size\);/);
  assert.equal(mLit2[1], mTag[1], 'buildZeusHtml corrige el literal plano al servir');
  assert.equal(buildZeusHtml(versionado), versionado);
});

test('la pagina de jugar ofrece el modo sin copyright con interruptor persistente', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'play.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'public', 'play.js'), 'utf8');
  assert.ok(html.includes('id="sin-copyright"'), 'interruptor en la caja de la 26.2');
  assert.ok(js.includes('iesCraftSinCopyright'), 'play.js guarda la eleccion en localStorage');
  assert.ok(js.includes("'sincopyright=1'"), 'play.js pasa ?sincopyright=1 al cargar la 26.2');
  assert.ok(js.includes('sinCopyrightActivo'), 'loadClient consulta el modo');
});

test('el EPK del cliente trae español en es_es e inglés real en en_us', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v262', 'index.html'), 'utf8');
  const m = html.match(/<script[^>]*id="eag-inline-assets-br"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(m, 'bloque payload de assets');
  const datos = zlib.brotliDecompressSync(Buffer.from(m[1].replace(/\s+/g, ''), 'base64'));
  let off = 8;
  const take = (n) => { const b = datos.subarray(off, off + n); off += n; return b; };
  const u8 = () => take(1)[0];
  const u32 = () => { const v = datos.readUInt32BE(off); off += 4; return v; };
  take(u8()); take(u8());
  const clen = datos.readUInt16BE(off); off += 2; take(clen);
  off += 8; u32(); u8();
  const buscadas = new Set(['assets/minecraft/lang/en_us.json', 'assets/eagler/lang/en_us.json', 'assets/iris/lang/en_us.json', 'assets/minecraft/lang/es_es.json', 'assets/eagler/lang/es_es.json', 'assets/iris/lang/es_es.json']);
  const halladas = {};
  for (;;) {
    const tag = take(4).toString('ascii');
    if (tag === 'END$') break;
    if (tag === 'HEAD') { take(u8()); take(u32()); take(1); continue; }
    assert.equal(tag, 'FILE');
    const ruta = take(u8()).toString('utf-8');
    const tam = u32(); u32();
    const contenido = take(tam - 5);
    take(2);
    if (buscadas.has(ruta)) halladas[ruta] = contenido.toString('utf-8');
  }
  for (const ruta of buscadas) assert.ok(halladas[ruta], 'falta ' + ruta);
  // Español completo como es_es (parseado: el formato de bytes del
  // JSON empaquetado no es lo que importa, sino sus claves).
  assert.equal(JSON.parse(halladas['assets/minecraft/lang/es_es.json'])['language.name'], 'Español');
  assert.ok(Object.keys(JSON.parse(halladas['assets/minecraft/lang/es_es.json'])).length > 8000);
  assert.ok(Object.keys(JSON.parse(halladas['assets/eagler/lang/es_es.json'])).length > 50);
  assert.ok(Object.keys(JSON.parse(halladas['assets/iris/lang/es_es.json'])).length > 50);
  // en_us es el inglés real original (antes llevaba el español inyectado
  // y elegir English en el selector no funcionaba).
  assert.equal(JSON.parse(halladas['assets/minecraft/lang/en_us.json'])['language.name'], 'English');
  assert.ok(Object.keys(JSON.parse(halladas['assets/minecraft/lang/en_us.json'])).length > 1000);
  assert.equal(JSON.parse(halladas['assets/minecraft/lang/en_us.json'])['title.credits'], 'Copyright Mojang AB. Do not distribute!');
  assert.ok(Object.keys(JSON.parse(halladas['assets/eagler/lang/en_us.json'])).length > 50);
  assert.ok(Object.keys(JSON.parse(halladas['assets/iris/lang/en_us.json'])).length > 50);
});

test('la 26.4 (zeus) se sirve con la misma inyeccion que la 26.2', () => {
  const crudo = fs.readFileSync(path.join(ROOT, 'public', 'client', 'v264', 'index.html'), 'utf8');
  assert.ok(crudo.includes('<title>Eaglercraft 26.4 (zeus/master)</title>'), 'el archivo versionado es el cliente 26.4');
  const horneado = buildZeusHtml(crudo);
  assert.ok(horneado.includes('lang: "es_es"'), 'espanol por defecto en la 26.4');
  assert.ok(horneado.includes('allowBootMenu: true'), 'menu de arranque activado');
  assert.ok(horneado.includes('music.epk'), 'musica externa anadida a la 26.4');
  assert.ok(horneado.includes('iesCraftPasadorBtn'), 'panel de packs y pasador inyectado en la 26.4');
  const servidor = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.ok(servidor.includes("'/client/v264/'"), 'ruta /client/v264/ en el servidor');
  assert.ok(servidor.includes('npm run client:update:v264'), 'instalador de la 26.4 anunciado en el servidor');
  assert.ok(servidor.includes('music'), 'la musica de la 26.4 se sirve desde la carpeta v262');
  const playHtml = fs.readFileSync(path.join(ROOT, 'public', 'play.html'), 'utf8');
  assert.ok(playHtml.includes('data-variant="v264"'), 'boton 26.4 en la pantalla de juego');
  // El archivo versionado va horneado como el de la 26.2 (es lo que sirve
  // GitHub Pages tal cual): espanol, nombre elegido, packs, pasador con
  // conversion, beacon de actividad, F4 y modo sin copyright.
  for (const marcador of ['lang: "es_es"', 'defaultUsername: window.__iesCraftNombreZeus',
    'allowBootMenu: true', '"music2.epk"', 'iesCraftPasadorBtn', 'iesCraftPacksPanel',
    'iesCraftNombreZeus', '__iesCraftPacksBeacon262', 'RE_PASADOR', 'descargarConProgreso',
    'iesCraftSinCopyright', 'iesCraftF4toF5v6']) {
    assert.ok(crudo.includes(marcador), `versionado 26.4 sin ${marcador}`);
  }
  const playJs = fs.readFileSync(path.join(ROOT, 'public', 'play.js'), 'utf8');
  assert.ok(playJs.includes("varianteZeus !== 'v264'"), 'la caja zeus (bridge, skins, packs, sin copyright) tambien se muestra en la 26.4');
});

test('la Bedrock (cronus) se sirve tal cual con COOP/COEP y su service worker', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'client', 'vbedrock', 'index.html'), 'utf8');
  assert.ok(html.includes('<title>cronus</title>'), 'el archivo versionado es el cliente Bedrock');
  assert.ok(html.includes('src="coi-serviceworker.js"'), 'carga el service worker COI en la misma carpeta');
  const servidor = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.ok(servidor.includes("'/client/vbedrock/'"), 'ruta /client/vbedrock/ en el servidor');
  assert.ok(servidor.includes("'Cross-Origin-Embedder-Policy'"), 'cabecera COEP para SharedArrayBuffer');
  assert.ok(servidor.includes("'Cross-Origin-Opener-Policy'"), 'cabecera COOP para SharedArrayBuffer');
  assert.ok(servidor.includes('npm run client:update:vbedrock'), 'instalador anunciado en el servidor');
  const playHtml = fs.readFileSync(path.join(ROOT, 'public', 'play.html'), 'utf8');
  assert.ok(playHtml.includes('data-variant="vbedrock"'), 'boton Bedrock en la pantalla de juego');
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/github-pages.yml'), 'utf8');
  assert.ok(workflow.includes('cp public/client/vbedrock/index.html _site/vbedrock/index.html'), 'Pages copia la Bedrock');
  assert.ok(workflow.includes('cp public/client/vbedrock/coi-serviceworker.js'), 'Pages copia el service worker COI');
  const coi = fs.readFileSync(path.join(ROOT, 'public', 'client', 'vbedrock', 'coi-serviceworker.js'), 'utf8');
  assert.ok(coi.includes('coi-serviceworker'), 'service worker COI versionado junto al cliente');
});
