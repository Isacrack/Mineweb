import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import dgram from 'node:dgram';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import {
  createBedrockRelay,
  createRegistroDestinos,
  limpiarNombreDns,
  parsearDestinoHttp
} from '../src/bedrock-relay.js';
import {
  construirZipStore,
  crearOrdenes,
  crc32,
  entradaZipDe,
  EPKS_MUSICA,
  parsearEpkMusica,
  PREFIJO_ZIP_CRONUS,
  rutaBedrockDe
} from '../scripts/build-cronus-music.js';
import { conCopiador, MARCA_COPIADOR } from '../scripts/inyectar-errores.js';
import { findBdsUrl } from '../scripts/download-bds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('limpiarNombreDns separa puerto y quita el segmento dns/ duplicado', () => {
  assert.deepEqual(limpiarNombreDns('Example.COM.:19133'), { host: 'example.com', puerto: 19133 });
  assert.deepEqual(limpiarNombreDns('dns/192.168.1.5'), { host: '192.168.1.5', puerto: null });
  assert.deepEqual(limpiarNombreDns('127.0.0.1'), { host: '127.0.0.1', puerto: null });
  assert.deepEqual(limpiarNombreDns('play.example.com'), { host: 'play.example.com', puerto: null });
});

test('parsearDestinoHttp entiende los estilos del motor (ruta, método y x-cronus-*)', () => {
  const porRuta = parsearDestinoHttp('https://api.minecraftservices.net/foo?x=1', { headers: {} });
  assert.equal(porRuta.url.href, 'https://api.minecraftservices.net/foo?x=1');
  const conMetodo = parsearDestinoHttp('POST/https://example.com/enviar', { headers: {} });
  assert.equal(conMetodo.metodo, 'POST');
  assert.equal(conMetodo.url.href, 'https://example.com/enviar');
  const hostSuelto = parsearDestinoHttp('play.example.com:19132/estado', { headers: {} });
  assert.equal(hostSuelto.url.href, 'https://play.example.com:19132/estado');
  const porCabecera = parsearDestinoHttp('', {
    headers: {
      'x-cronus-url': Buffer.from('https://xboxlive.com/auth').toString('base64'),
      'x-cronus-method': 'put'
    }
  });
  assert.equal(porCabecera.url.href, 'https://xboxlive.com/auth');
  assert.equal(porCabecera.metodo, 'PUT');
  assert.equal(parsearDestinoHttp('basura sin sentido', { headers: {} }), null);
});

test('el registro DNS enlaza la sesión con su destino UDP (y caduca la espera)', async () => {
  const registro = createRegistroDestinos();
  const esperando = registro.esperar({ sesion: 's1', ip: '10.0.0.2' }, 1000);
  registro.recordar({ sesion: 's1', ip: '10.0.0.2', host: 'bds.local', address: '192.168.1.50', port: 19132 });
  const destino = await esperando;
  assert.equal(destino.address, '192.168.1.50');
  assert.equal(destino.port, 19132);
  const porIp = await registro.esperar({ sesion: 'otra', ip: '10.0.0.2' }, 50);
  assert.equal(porIp.host, 'bds.local');
  const sinNada = await registro.esperar({ sesion: 'nadie', ip: '10.9.9.9' }, 30);
  assert.equal(sinNada, null);
});

async function servidorRelay() {
  const relay = createBedrockRelay();
  const server = http.createServer((req, res) => {
    relay.middleware(req, res, () => { res.statusCode = 404; res.end('fuera del relay'); });
  });
  server.on('upgrade', (req, socket, head) => relay.handleUpgrade(req, socket, head));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { relay, server, puerto: server.address().port };
}

test('el relay sirve DNS en texto y en JSON, y recuerda el destino', async () => {
  const { server, puerto } = await servidorRelay();
  try {
    const texto = await fetch(`http://127.0.0.1:${puerto}/__cronus/dns/127.0.0.1`);
    assert.equal(texto.status, 200);
    assert.equal(await texto.text(), '127.0.0.1');
    const json = await fetch(`http://127.0.0.1:${puerto}/__cronus/dns?name=127.0.0.1&session=abc-123`);
    assert.deepEqual(await json.json(), ['127.0.0.1']);
    const fuera = await fetch(`http://127.0.0.1:${puerto}/__cronus/out`, { method: 'POST' });
    assert.equal(fuera.status, 204);
    const estado = await fetch(`http://127.0.0.1:${puerto}/__cronus/status`);
    assert.equal((await estado.json()).service, 'cronus-relay');
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('el relay hace de proxy HTTP hacia destinos locales', async () => {
  const destino = http.createServer((req, res) => {
    res.setHeader('x-destino', 'ok');
    res.end(`hola desde ${req.url}`);
  });
  await new Promise((resolve) => destino.listen(0, '127.0.0.1', resolve));
  const { server, puerto } = await servidorRelay();
  try {
    const urlDestino = `http://127.0.0.1:${destino.address().port}/mundo`;
    const res = await fetch(`http://127.0.0.1:${puerto}/__cronus/http/${urlDestino}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-destino'), 'ok');
    assert.equal(await res.text(), 'hola desde /mundo');
  } finally {
    server.closeAllConnections();
    destino.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => destino.close(resolve));
  }
});

test('el túnel UDP del relay reenvía datagramas en ambas direcciones', async () => {
  const eco = dgram.createSocket('udp4');
  eco.on('message', (msg, rinfo) => eco.send(msg, rinfo.port, rinfo.address));
  await new Promise((resolve) => eco.bind(0, '127.0.0.1', resolve));
  const puertoEco = eco.address().port;
  const { server, puerto } = await servidorRelay();
  const cliente = new WebSocket(`ws://127.0.0.1:${puerto}/__cronus/udp?host=127.0.0.1&port=${puertoEco}`);
  try {
    await new Promise((resolve, reject) => {
      cliente.once('open', resolve);
      cliente.once('error', reject);
    });
    const recibido = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('sin eco UDP')), 4000);
      cliente.once('message', (data) => { clearTimeout(timer); resolve(data.toString()); });
    });
    cliente.send(Buffer.from('ping-bedrock'));
    assert.equal(await recibido, 'ping-bedrock');
  } finally {
    cliente.terminate();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    eco.close();
  }
});

test('la música se mapea de rutas Java a rutas Bedrock', () => {
  const rutas = [
    'assets/minecraft/sounds/music/menu/mutation.ogg',
    'assets/minecraft/sounds/music/menu/beginning_2.ogg',
    'assets/minecraft/sounds/music/game/creative/taswell.ogg',
    'assets/minecraft/sounds/music/game/creative/aria_math.ogg',
    'assets/minecraft/sounds/music/game/nether/warmth.ogg',
    'assets/minecraft/sounds/music/game/nether/dead_voxel.ogg',
    'assets/minecraft/sounds/music/game/nether/crimson_forest/chrysopoeia.ogg',
    'assets/minecraft/sounds/music/game/swamp/aerie.ogg',
    'assets/minecraft/sounds/music/game/end/alpha.ogg',
    'assets/minecraft/sounds/music/game/end/the_end.ogg',
    'assets/minecraft/sounds/records/pigstep.ogg',
    'assets/minecraft/sounds/records/cat.ogg',
    'assets/minecraft/sounds/music/game/calm9.ogg',
    'assets/minecraft/sounds/music/game/key.ogg'
  ];
  const ordenes = crearOrdenes(rutas);
  const de = (r) => rutaBedrockDe(r, ordenes);
  assert.equal(de(rutas[1]), 'sounds/music/menu/menu1.ogg'); // beginning_2 ordena primero
  assert.equal(de(rutas[3]), 'sounds/music/game/creative/creative1.ogg');
  assert.equal(de(rutas[6]), 'sounds/music/game/nether/chrysopoeia.ogg');
  assert.equal(de(rutas[7]), 'sounds/music/game/aerie.ogg');
  assert.equal(de(rutas[8]), 'sounds/music/game/end/credits.ogg');
  assert.equal(de(rutas[9]), 'sounds/music/game/end/end.ogg');
  assert.equal(de(rutas[10]), 'sounds/music/game/records/pigstep_master.ogg');
  assert.equal(de(rutas[11]), 'sounds/music/game/records/cat.ogg');
  assert.equal(de(rutas[12]), 'sounds/music/game/calm9.ogg');
  assert.equal(de(rutas[13]), null);
});

test('el zip de música es STORE y su directorio central cuadra', () => {
  const datos = Buffer.from('OggS-de-prueba');
  const zip = construirZipStore([
    { nombre: 'sounds/music/game/calm1.ogg', datos },
    { nombre: 'sounds/music/menu/menu1.ogg', datos: Buffer.from('OggS-2') }
  ]);
  const eocd = zip.length - 22;
  assert.equal(zip.readUInt32LE(eocd), 0x06054b50);
  assert.equal(zip.readUInt16LE(eocd + 10), 2);
  const cdOff = zip.readUInt32LE(eocd + 16);
  assert.equal(zip.readUInt32LE(cdOff), 0x02014b50);
  assert.equal(zip.readUInt16LE(cdOff + 10), 0, 'método STORE');
  const nl = zip.readUInt16LE(cdOff + 28);
  assert.equal(zip.subarray(cdOff + 46, cdOff + 46 + nl).toString(), 'sounds/music/game/calm1.ogg');
  const localOff = zip.readUInt32LE(cdOff + 42);
  assert.equal(zip.readUInt32LE(localOff), 0x04034b50);
  const guardados = zip.subarray(localOff + 30 + nl, localOff + 30 + nl + datos.length);
  assert.ok(guardados.equals(datos), 'los datos guardados son los del .ogg');
  assert.equal(zip.readUInt32LE(cdOff + 16), crc32(datos), 'CRC del directorio');
});

test('cada tema del zip casa con una ruta del manifiesto de cronus', () => {
  // cronusTable busca en el zip la clave EXACTA del manifiesto con grupo
  // "music" (p. ej. assets/assets/resource_packs/vanilla_music/...ogg):
  // si el nombre en el zip no la reproduce tras el prefijo assets/, el
  // tema queda marcado como ausente y no suena, sin error visible.
  const manifiesto = new Set();
  const htmlCronus = fs.readFileSync(path.join(ROOT, 'public', 'client', 'vbedrock', 'index.html'), 'utf8');
  for (const m of htmlCronus.matchAll(/"([^"]+)":\s*\[\s*"music",/g)) manifiesto.add(m[1]);
  assert.ok(manifiesto.size > 4000, 'el manifiesto trae miles de ficheros de sonido');

  const oggs = new Map();
  for (const nombre of EPKS_MUSICA) {
    for (const [ruta, datos] of parsearEpkMusica(path.join(ROOT, 'public', 'client', 'v262', nombre))) {
      if (!oggs.has(ruta)) oggs.set(ruta, datos);
    }
  }
  const ordenes = crearOrdenes([...oggs.keys()]);
  const entradas = new Set();
  for (const ruta of oggs.keys()) {
    const entrada = entradaZipDe(ruta, ordenes);
    if (entrada) entradas.add(entrada);
  }
  assert.ok(entradas.size >= 88, `temas preparados: ${entradas.size}`);
  for (const entrada of entradas) {
    assert.ok(entrada.startsWith(PREFIJO_ZIP_CRONUS), `${entrada} lleva el prefijo del paquete`);
    assert.ok(manifiesto.has(`assets/${entrada}`), `${entrada} debe existir en el manifiesto como assets/${entrada}`);
  }
  const pigstep = entradaZipDe('assets/minecraft/sounds/records/pigstep.ogg', ordenes);
  assert.equal(pigstep, 'assets/resource_packs/vanilla_music/sounds/music/game/records/pigstep_master.ogg');
});

test('conCopiador pone el copiador de errores pronto y solo una vez', () => {
  const pagina = '<!doctype html>\n<meta charset="utf-8">\n<script src="coi-serviceworker.js"></script>';
  const puesta = conCopiador(pagina);
  assert.ok(puesta.includes(MARCA_COPIADOR));
  assert.ok(puesta.includes('<script src="../../errores.js"></script>'));
  assert.ok(puesta.indexOf(MARCA_COPIADOR) < puesta.indexOf('coi-serviceworker'), 'antes que el arranque de cronus');
  assert.equal(conCopiador(puesta), puesta, 'idempotente');
  const conHead = conCopiador('<html><head><title>x</title>');
  assert.ok(conHead.includes(MARCA_COPIADOR) && conHead.indexOf(MARCA_COPIADOR) < conHead.indexOf('<title>'));
});

test('findBdsUrl localiza el zip en la página oficial', () => {
  const html = '<a href="https://www.minecraft.net/bedrockdedicatedserver/bin-win/bedrock-server-1.21.114.1.zip">Descargar</a>';
  assert.equal(findBdsUrl(html), 'https://www.minecraft.net/bedrockdedicatedserver/bin-win/bedrock-server-1.21.114.1.zip');
  assert.equal(findBdsUrl('<p>nada</p>'), null);
});

test('portal: relay montado, sonido Bedrock por defecto y música en Pages', () => {
  const servidor = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.ok(servidor.includes("app.use('/client/vbedrock/__cronus'"), 'relay bajo la carpeta Bedrock');
  assert.ok(servidor.includes("app.use('/__cronus'"), 'relay también en la raíz (?proxy=)');
  assert.ok(servidor.includes('bedrockRelay.handleUpgrade'), 'upgrade WS/UDP del relay');
  const playJs = fs.readFileSync(path.join(ROOT, 'public', 'play.js'), 'utf8');
  assert.ok(playJs.includes("sound: '1'"), 'la Bedrock arranca con sonido');
  assert.ok(playJs.includes("paramsBedrock.set('music', '0')"), 'sin copyright apaga la música Bedrock');
  assert.ok(playJs.includes("bedrock-lan-box"), 'caja LAN Bedrock en la pantalla de juego');
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/github-pages.yml'), 'utf8');
  assert.ok(workflow.includes('node scripts/build-cronus-music.js'), 'Pages construye cronus-music.zip');
  assert.ok(workflow.includes('cronus-music.zip _site/vbedrock/cronus-music.zip'), 'Pages copia la música');
  assert.ok(servidor.includes('conCopiador'), 'el portal pone el copiador de errores a la Bedrock al servirla');
  const playHtml = fs.readFileSync(path.join(ROOT, 'public', 'play.html'), 'utf8');
  assert.ok(playHtml.includes('errores.js'), 'el portal carga el copiador en la pantalla de juego');
  const copiador = fs.readFileSync(path.join(ROOT, 'public', 'errores.js'), 'utf8');
  assert.ok(copiador.includes('Copiar todo') && copiador.includes('unhandledrejection'), 'copiador con copia a portapapeles y recogida de errores');
  assert.ok(workflow.includes('node scripts/inyectar-errores.js _site/vbedrock/index.html'), 'Pages inyecta el copiador en su copia');
  assert.ok(workflow.includes('cp public/errores.js _site/errores.js'), 'Pages copia el copiador');
  // El EPK real de música se parsea y trae oggs (base del zip de cronus).
  const oggs = parsearEpkMusica(path.join(ROOT, 'public', 'client', 'v262', 'music.epk'));
  assert.ok(oggs.size >= 9, 'music.epk aporta sus temas');
  for (const datos of oggs.values()) assert.equal(datos.subarray(0, 4).toString('ascii'), 'OggS');
});
