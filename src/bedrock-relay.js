// Relay de red para la Bedrock (cronus) servido por el propio portal.
//
// Cronus no puede hablar UDP ni HTTP con origen cruzado desde el navegador:
// su motor pide esos servicios a un relay bajo `<base>__cronus/`, donde la
// base es el parámetro `?proxy=` o, por defecto, la propia carpeta del
// cliente ("/client/vbedrock/"). Al servirlo el portal, las rutas quedan:
//
//   __cronus/dns/<nombre>        -> IP IPv4 en texto (estilo Beacon) o,
//   __cronus/dns?name=<nombre>   -> array JSON de IPs (estilo query).
//                                   La consulta DNS recuerda el destino
//                                   (por `session` o por IP del cliente)
//                                   para el túnel UDP posterior.
//   __cronus/http/<url>          -> proxy HTTP (método y cabeceras del
//                                   propio request, o de las cabeceras
//                                   x-cronus-method/-url/-headers en
//                                   base64, según la build del motor).
//   __cronus/ws                  -> proxy WebSocket: el primer mensaje de
//                                   texto es JSON {url, headers} y a partir
//                                   de ahí se reenvían frames en crudo.
//   __cronus/udp?host=&port=     -> túnel de datagramas: cada frame binario
//   __cronus/udp?session=          es un datagrama RakNet hacia el destino
//                                   (directo o resuelto por la consulta
//                                   DNS previa de la misma sesión).
//   __cronus/out                 -> telemetría del shim: 204.
//
// Es una herramienta de aula en la LAN: a diferencia de los relays públicos
// de Internet, aquí SÍ se permiten destinos privados (el BDS de la sala).
// Los puertos UDP permitidos se pueden acotar con BEDROCK_RELAY_UDP_PORTS.
import dns from 'node:dns/promises';
import dgram from 'node:dgram';
import net from 'node:net';
import { Readable } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';

const MAX_CUERPO_HTTP = 8 * 1024 * 1024;
const MAX_FRAME_UDP = 4096;
const MAX_FRAME_WS = 1024 * 1024;
const ESPERA_DESTINO_MS = 20000;
const TTL_DESTINO_MS = 5 * 60 * 1000;
const IDLE_UDP_MS = 120000;
const MAX_DESTINOS = 512;
const METODOS_HTTP = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const PREFIJO_METODO = /^(GET|POST|HEAD|PUT|PATCH|DELETE|OPTIONS)\/(.+)$/i;
const CABECERAS_NO_REENVIAR = new Set([
  'host', 'origin', 'referer', 'cookie', 'range', 'accept-encoding',
  'connection', 'content-length', 'x-cronus-session', 'x-cronus-url',
  'x-cronus-method', 'x-cronus-headers'
]);
const CABECERAS_RESPUESTA_NO = new Set([
  'content-encoding', 'content-length', 'content-security-policy',
  'x-frame-options', 'connection', 'keep-alive', 'transfer-encoding'
]);

// Respuestas en Node crudo (sin depender de la API de express).
function responderTexto(res, codigo, texto) {
  if (res.headersSent) return;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.writeHead(codigo);
  res.end(texto);
}
function responderJson(res, codigo, valor) {
  if (res.headersSent) return;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.writeHead(codigo);
  res.end(JSON.stringify(valor));
}
function responderSinCuerpo(res, codigo, cabeceras = {}) {
  if (res.headersSent) return;
  for (const [k, v] of Object.entries(cabeceras)) res.setHeader(k, v);
  res.writeHead(codigo);
  res.end();
}

function ipCliente(req) {
  const addr = req?.socket?.remoteAddress || '';
  return addr.startsWith('::ffff:') ? addr.slice(7) : addr;
}

function sesionValida(valor) {
  return typeof valor === 'string' && /^[A-Za-z0-9-]{1,128}$/.test(valor) ? valor : null;
}

// Nombre de destino para DNS: quita el segmento dns/ duplicado, decodifica
// y separa un puerto `:1234` opcional (el juego lo puede traer pegado).
export function limpiarNombreDns(raw) {
  let nombre = String(raw ?? '');
  try { nombre = decodeURIComponent(nombre); } catch {}
  nombre = nombre.trim().replace(/^\/+/, '');
  if (nombre.startsWith('dns/')) nombre = nombre.slice(4);
  nombre = nombre.toLowerCase();
  const m = /^(.+):(\d{1,5})$/.exec(nombre);
  if (m && !net.isIPv6(nombre)) {
    const puerto = Number(m[2]);
    if (puerto >= 1 && puerto <= 65535) return { host: m[1].replace(/\.$/, ''), puerto };
  }
  return { host: nombre.replace(/\.$/, ''), puerto: null };
}

// Registro de destinos resueltos por DNS, para enlazar el túnel UDP con la
// consulta previa del motor (el juego resuelve el nombre del servidor y
// luego abre el WebSocket UDP sin repetir el destino en la URL).
export function createRegistroDestinos() {
  const porSesion = new Map();
  const porIp = new Map();
  const esperas = new Map(); // session -> Set<resolve>

  function vivo(d) { return d && (Date.now() - d.at) < TTL_DESTINO_MS; }
  function buscar(sesion, ip) {
    const s = sesion ? porSesion.get(sesion) : null;
    if (vivo(s)) return s;
    const i = ip ? porIp.get(ip) : null;
    return vivo(i) ? i : null;
  }

  function recordar({ sesion, ip, host, address, port }) {
    if (!host || !address) return;
    const destino = { host, address, port: Number(port) || 19132, at: Date.now() };
    const guardar = (mapa, clave) => {
      if (!clave) return;
      mapa.set(clave, destino);
      while (mapa.size > MAX_DESTINOS) mapa.delete(mapa.keys().next().value);
    };
    if (sesion) guardar(porSesion, sesion);
    if (ip) guardar(porIp, ip);
    if (sesion && esperas.has(sesion)) {
      const resolves = esperas.get(sesion);
      esperas.delete(sesion);
      for (const resolve of resolves) resolve(destino);
    }
  }

  function esperar({ sesion, ip } = {}, timeoutMs = ESPERA_DESTINO_MS) {
    const hit = buscar(sesion, ip);
    if (hit) return Promise.resolve(hit);
    if (!sesion) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const set = esperas.get(sesion);
        if (set) {
          set.delete(resolve);
          if (!set.size) esperas.delete(sesion);
        }
        resolve(buscar(sesion, ip));
      }, timeoutMs);
      if (!esperas.has(sesion)) esperas.set(sesion, new Set());
      const wrapped = (destino) => { clearTimeout(timer); resolve(destino); };
      esperas.get(sesion).add(wrapped);
    });
  }

  return { recordar, esperar, buscar };
}

function decodificarBase64Seguro(valor) {
  const texto = String(valor || '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(texto) || texto.length % 4 !== 0) return null;
  try {
    const decodificado = Buffer.from(texto, 'base64').toString('utf8');
    return decodificado || null;
  } catch {
    return null;
  }
}

function parsearBloqueCabeceras(texto) {
  const headers = {};
  if (!texto) return headers;
  for (const linea of String(texto).split(/\r?\n/)) {
    if (!linea) continue;
    const at = linea.indexOf(':');
    if (at <= 0) continue;
    const nombre = linea.slice(0, at).trim().toLowerCase();
    const valor = linea.slice(at + 1).trim();
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(nombre)) continue;
    if (/[\u0000-\u0008\u000a-\u001f\u007f]/.test(valor)) continue;
    headers[nombre] = valor;
  }
  return headers;
}

// Destino del proxy HTTP: cabecera x-cronus-url (base64) manda; si no, la
// ruta tras /http/ (con método opcional delante o host suelto). Devuelve
// también método y cabeceras extra de las x-cronus-* cuando vienen.
export function parsearDestinoHttp(resto, req) {
  const headers = req?.headers || {};
  let metodo = null;
  let sesion = sesionValida(headers['x-cronus-session']);
  const metodoHeader = String(headers['x-cronus-method'] || '').toUpperCase();
  if (METODOS_HTTP.has(metodoHeader)) metodo = metodoHeader;

  let cabecerasExtra = {};
  const bloque = decodificarBase64Seguro(headers['x-cronus-headers']);
  if (bloque) cabecerasExtra = parsearBloqueCabeceras(bloque);
  if (!sesion && cabecerasExtra['x-cronus-session']) {
    sesion = sesionValida(cabecerasExtra['x-cronus-session']);
  }
  delete cabecerasExtra['x-cronus-session'];

  let destino = null;
  const urlHeader = headers['x-cronus-url'];
  if (urlHeader) {
    const dec = decodificarBase64Seguro(urlHeader);
    destino = dec && (/^https?:\/\//i.test(dec) || dec.includes('/')) ? dec : String(urlHeader);
  }
  if (!destino) destino = String(resto || '');
  try { destino = decodeURIComponent(destino); } catch {}
  destino = destino.replace(/^\/+/, '');

  if (!/^https?:\/\//i.test(destino)) {
    const m = PREFIJO_METODO.exec(destino);
    if (m) {
      if (!metodo) metodo = m[1].toUpperCase();
      destino = m[2];
    }
  }
  if (!/^https?:\/\//i.test(destino)) {
    if (!/^[^\s/:]+(:\d+)?(\/|$)/.test(destino)) return null;
    destino = 'https://' + destino;
  }
  let url;
  try { url = new URL(destino); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return { url, metodo, cabecerasExtra, sesion };
}

async function leerCuerpo(req, maximo = MAX_CUERPO_HTTP) {
  const partes = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maximo) throw new Error('cuerpo demasiado grande');
    partes.push(chunk);
  }
  return partes.length ? Buffer.concat(partes) : null;
}

export function createBedrockRelay(opciones = {}) {
  const registro = opciones.registro || createRegistroDestinos();
  const puertoUdpDefecto = opciones.puertoUdpDefecto
    || Number(process.env.BEDROCK_UDP_PORT || 19132);
  const puertosEnv = String(process.env.BEDROCK_RELAY_UDP_PORTS || '')
    .split(',').map((p) => Number(p.trim())).filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535);
  const puertosPermitidos = opciones.puertosUdpPermitidos || (puertosEnv.length ? new Set(puertosEnv) : null);

  function puertoUdpPermitido(puerto) {
    return !puertosPermitidos || puertosPermitidos.has(Number(puerto));
  }

  async function resolverDirecciones(host) {
    if (net.isIPv4(host)) return [host];
    if (!host || host.length > 253 || /[^a-zA-Z0-9.\-]/.test(host)) return [];
    try {
      const records = await dns.lookup(host, { all: true, verbatim: true });
      return records.filter((r) => r.family === 4 && net.isIPv4(r.address)).map((r) => r.address);
    } catch {
      return [];
    }
  }

  async function atenderDns(req, res, resto, url) {
    const porQuery = url.searchParams.has('name');
    const nombreRaw = porQuery ? url.searchParams.get('name') : resto;
    const sesion = sesionValida(url.searchParams.get('session') || req.headers['x-cronus-session']);
    const { host, puerto } = limpiarNombreDns(nombreRaw);
    const addresses = host ? await resolverDirecciones(host) : [];
    if (addresses.length) {
      registro.recordar({
        sesion, ip: ipCliente(req), host, address: addresses[0],
        port: puerto || puertoUdpDefecto
      });
    }
    if (porQuery) {
      responderJson(res, 200, addresses);
    } else if (addresses.length) {
      responderTexto(res, 200, addresses[0]);
    } else {
      responderTexto(res, 404, '0.0.0.0');
    }
  }

  async function atenderHttp(req, res, resto) {
    const parsed = parsearDestinoHttp(resto, req);
    if (!parsed) {
      responderTexto(res, 400, 'Destino del relay no valido.\n');
      return;
    }
    const { url, cabecerasExtra, sesion } = parsed;
    // Si el destino vino por ruta y trae su propia query en la URL del
    // relay (sin x-cronus-url), se conserva tal cual llegó.
    const metodo = parsed.metodo || req.method || 'GET';
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (CABECERAS_NO_REENVIAR.has(k.toLowerCase())) continue;
      if (v !== undefined) headers[k] = v;
    }
    for (const [k, v] of Object.entries(cabecerasExtra)) {
      if (CABECERAS_NO_REENVIAR.has(k.toLowerCase())) continue;
      headers[k] = v;
    }
    if (sesion) headers['x-cronus-session'] = sesion;
    let body;
    if (metodo !== 'GET' && metodo !== 'HEAD') {
      body = await leerCuerpo(req).catch(() => undefined);
      if (body === undefined) {
        responderTexto(res, 413, 'Cuerpo demasiado grande para el relay.\n');
        return;
      }
    }
    let upstream;
    try {
      upstream = await fetch(url, {
        method: metodo,
        headers,
        body: body || undefined,
        redirect: 'follow',
        signal: AbortSignal.timeout(30000)
      });
    } catch (error) {
      responderTexto(res, 502, `Relay Bedrock: fallo al contactar ${url.host}: ${error.message}\n`);
      return;
    }
    res.statusCode = upstream.status;
    upstream.headers.forEach((valor, nombre) => {
      if (CABECERAS_RESPUESTA_NO.has(nombre.toLowerCase())) return;
      res.setHeader(nombre, valor);
    });
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (upstream.body) {
      Readable.fromWeb(upstream.body).on('error', () => res.destroy()).pipe(res);
    } else {
      res.end();
    }
  }

  function middleware(req, res, next) {
    // req.path llega sin el prefijo del montaje (express recorta el mount);
    // sin express (tests) se deriva de la URL buscando el segmento __cronus.
    let ruta = req.path || new URL(req.url, 'http://relay').pathname;
    const idxCronus = ruta.indexOf('__cronus/');
    ruta = idxCronus >= 0 ? ruta.slice(idxCronus + '__cronus/'.length) : ruta.replace(/^\/+/, '');
    const slash = ruta.indexOf('/');
    const kind = (slash >= 0 ? ruta.slice(0, slash) : ruta).toLowerCase();
    const resto = slash >= 0 ? ruta.slice(slash + 1) : '';
    const url = new URL(req.url, 'http://relay');
    if (kind === 'out') {
      responderSinCuerpo(res, 204, { 'Access-Control-Allow-Origin': '*' });
      return;
    }
    if (kind === 'status') {
      responderJson(res, 200, { service: 'cronus-relay', ok: true });
      return;
    }
    if (kind === 'dns') {
      atenderDns(req, res, resto, url).catch(() => responderTexto(res, 502, '0.0.0.0'));
      return;
    }
    if (kind === 'http') {
      if (req.method === 'OPTIONS') {
        responderSinCuerpo(res, 204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Range, Content-Type, x-cronus-session, x-cronus-url, x-cronus-method, x-cronus-headers'
        });
        return;
      }
      atenderHttp(req, res, resto).catch(() => responderTexto(res, 502, 'Relay Bedrock: error interno.\n'));
      return;
    }
    return next();
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_WS });

  // Proxy WebSocket genérico: primer mensaje JSON {url, headers}.
  function atenderWs(client) {
    let upstream = null;
    let listo = false;
    const timerSetup = setTimeout(() => { if (!listo) client.close(1011, 'setup timeout'); }, 15000);
    const cerrarAmbos = () => {
      clearTimeout(timerSetup);
      if (upstream && upstream.readyState === WebSocket.OPEN) upstream.close();
    };
    client.on('message', (data, isBinary) => {
      if (!listo) {
        listo = true;
        clearTimeout(timerSetup);
        let destino;
        try { destino = JSON.parse(data.toString('utf8')); } catch { client.close(1008, 'setup json'); return; }
        let url;
        try { url = new URL(destino.url); } catch { client.close(1008, 'bad url'); return; }
        if (url.protocol !== 'ws:' && url.protocol !== 'wss:') { client.close(1008, 'bad protocol'); return; }
        const headers = {};
        for (const [k, v] of Object.entries(destino.headers || {})) {
          if (typeof v !== 'string' || /[\r\n\u0000]/.test(v) || /[\r\n\u0000]/.test(k)) continue;
          headers[k] = v;
        }
        try {
          upstream = new WebSocket(url, { headers });
        } catch {
          client.close(1011, 'upstream error');
          return;
        }
        upstream.on('message', (d, bin) => {
          if (client.readyState === WebSocket.OPEN) client.send(d, { binary: bin });
        });
        upstream.on('close', () => { if (client.readyState === WebSocket.OPEN) client.close(); });
        upstream.on('error', () => { if (client.readyState === WebSocket.OPEN) client.close(1011); });
        return;
      }
      if (upstream && upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: isBinary });
    });
    client.on('close', cerrarAmbos);
    client.on('error', cerrarAmbos);
  }

  async function resolverDestinoUdp(host, puerto) {
    const destinoPort = Number(puerto) || puertoUdpDefecto;
    if (!puertoUdpPermitido(destinoPort)) return null;
    const addresses = await resolverDirecciones(host);
    if (!addresses.length) return null;
    return { host, address: addresses[0], port: destinoPort };
  }

  // Túnel UDP: cada frame binario del WebSocket es un datagrama RakNet.
  async function atenderUdp(client, params, req) {
    let destino = null;
    const hostParam = params.get('host');
    if (hostParam) {
      destino = await resolverDestinoUdp(hostParam, params.get('port'));
    }
    if (!destino) {
      destino = await registro.esperar(
        { sesion: sesionValida(params.get('session')), ip: ipCliente(req) },
        ESPERA_DESTINO_MS
      );
    }
    if (!destino || !puertoUdpPermitido(destino.port)) {
      client.close(1011, 'sin destino UDP');
      return;
    }
    const socket = dgram.createSocket('udp4');
    let cerrado = false;
    let idleTimer = null;
    const tocarIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => client.close(1000, 'idle'), IDLE_UDP_MS);
    };
    const cerrar = () => {
      if (cerrado) return;
      cerrado = true;
      clearTimeout(idleTimer);
      try { socket.close(); } catch {}
      if (client.readyState === WebSocket.OPEN) client.close();
    };
    socket.on('message', (msg) => {
      tocarIdle();
      if (client.readyState === WebSocket.OPEN) client.send(msg, { binary: true });
    });
    socket.on('error', cerrar);
    client.on('message', (data, isBinary) => {
      if (!isBinary && data.length && data[0] === 0x7b) return; // texto JSON: ignorar
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (!buf.length || buf.length > MAX_FRAME_UDP) return;
      tocarIdle();
      socket.send(buf, destino.port, destino.address);
    });
    client.on('close', cerrar);
    client.on('error', cerrar);
    tocarIdle();
  }

  function handleUpgrade(req, socket, head) {
    let url;
    try { url = new URL(req.url, 'http://relay'); } catch { return false; }
    const idx = url.pathname.indexOf('__cronus/');
    if (idx < 0) return false;
    const kind = url.pathname.slice(idx + '__cronus/'.length).split('/')[0].toLowerCase();
    if (kind !== 'ws' && kind !== 'udp') return false;
    wss.handleUpgrade(req, socket, head, (client) => {
      if (kind === 'ws') atenderWs(client);
      else atenderUdp(client, url.searchParams, req).catch(() => client.close(1011));
    });
    return true;
  }

  return { middleware, handleUpgrade, registro, wss };
}
