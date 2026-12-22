import { WebSocket, WebSocketServer } from 'ws';
import { getRequestOrigin } from './config.js';
import { createLoginSniffer } from './minecraft-sniff.js';

const MAX_PAYLOAD = 16 * 1024 * 1024;
const MAX_PENDING_BYTES = 8 * 1024 * 1024;

function rejectUpgrade(socket, status, message) {
  if (socket.destroyed) return;
  const body = `${message}\n`;
  const labels = { 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 429: 'Too Many Requests', 503: 'Service Unavailable' };
  socket.write(
    `HTTP/1.1 ${status} ${labels[status] || 'Error'}\r\n` +
    'Connection: close\r\n' +
    'Content-Type: text/plain; charset=utf-8\r\n' +
    `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`
  );
  socket.destroy();
}

function safeCloseCode(code) {
  return Number.isInteger(code) && code >= 1000 && code <= 4999 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1011;
}

export function attachGateway(httpServer, config, options = {}) {
  const logger = options.logger || console;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false });
  const connectionsByIp = new Map();
  const clients = new Set();
  let totalConnections = 0;

  const allowNullOrigin = config.gateway.allowNullOrigin || process.env.ALLOW_NULL_ORIGIN === 'true';

  // Avisos para el panel de administracion (quien se conecta y con que
  // nombre). Nunca deben tumbar el juego ni alterar el trafico reenviado.
  const emitAdmin = (event) => {
    try {
      options.onEvent?.(event);
    } catch {
      // El panel es observador: sus fallos no afectan a la partida.
    }
  };

  function originAllowed(req) {
    const origin = req.headers.origin;
    if (!origin || origin === 'null') return allowNullOrigin;
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    if (config.gateway.allowedOrigins.includes(parsed.origin)) return true;
    try {
      return parsed.origin === getRequestOrigin(req).origin;
    } catch {
      return false;
    }
  }

  function changeIpCount(ip, delta) {
    const next = (connectionsByIp.get(ip) || 0) + delta;
    if (next <= 0) connectionsByIp.delete(ip);
    else connectionsByIp.set(ip, next);
  }

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://gateway.internal').pathname;
    } catch {
      rejectUpgrade(socket, 400, 'Petición no válida.');
      return;
    }

    // El relay de la Bedrock (cronus) escucha upgrades __cronus/* en su
    // propio listener del mismo servidor: aqui no se rechazan.
    if (pathname.includes('__cronus/')) return;

    const match = pathname.match(/^\/gateway\/([a-z0-9-]+)\/?$/);
    if (!match) {
      rejectUpgrade(socket, 404, 'Gateway no encontrado.');
      return;
    }
    if (!originAllowed(req)) {
      rejectUpgrade(socket, 403, 'Origen no autorizado.');
      return;
    }

    const serverConfig = config.servers.find((server) => server.id === match[1]);
    if (!serverConfig || !serverConfig.enabled || pathname.replace(/\/$/, '') !== serverConfig.publicPath) {
      rejectUpgrade(socket, 404, 'Servidor no autorizado o desactivado.');
      return;
    }

    const ip = req.socket.remoteAddress || 'unknown';
    if (totalConnections >= config.gateway.maxConnections || (connectionsByIp.get(ip) || 0) >= config.gateway.maxConnectionsPerIp) {
      rejectUpgrade(socket, 429, 'Límite de conexiones alcanzado.');
      return;
    }

    let client;
    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        client = ws;
      });
    } catch (error) {
      logger.warn?.(`Gateway: no se pudo aceptar la conexión: ${error.message}`);
      socket.destroy();
      return;
    }
    if (!client) {
      socket.destroy();
      return;
    }

    totalConnections += 1;
    changeIpCount(ip, 1);
    clients.add(client);

    const startedAt = Date.now();
    const sniffer = createLoginSniffer();
    let sniffedName = null;
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
    emitAdmin({
      kind: 'conexion',
      ip,
      serverId: serverConfig.id,
      serverName: serverConfig.name,
      ua: userAgent
    });

    let upstream;
    let upstreamOpen = false;
    let closed = false;
    let pendingBytes = 0;
    const pending = [];

    const closeBoth = (code = 1011, reason = '') => {
      if (closed) return;
      closed = true;
      if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
        client.close(safeCloseCode(code), String(reason).slice(0, 120));
      }
      if (upstream && (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING)) {
        upstream.close(safeCloseCode(code), String(reason).slice(0, 120));
      }
    };

    client.on('message', (data, isBinary) => {
      if (closed) return;
      // Observacion pasiva del login (handshake + nombre). Se lee una copia
      // de los bytes; el reenvio de abajo manda el mensaje original intacto.
      if (!sniffedName && isBinary) {
        try {
          const username = sniffer.push(data);
          if (username) {
            sniffedName = username;
            emitAdmin({
              kind: 'nombre',
              username,
              ip,
              serverId: serverConfig.id,
              serverName: serverConfig.name,
              ua: userAgent
            });
          }
        } catch {
          // Si el formato no es el esperado, se deja de observar y ya esta.
        }
      }
      if (upstreamOpen && upstream?.readyState === WebSocket.OPEN) {
        if (upstream.bufferedAmount > MAX_PENDING_BYTES) {
          closeBoth(1013, 'Demasiados datos pendientes');
          return;
        }
        upstream.send(data, { binary: isBinary });
        return;
      }
      pendingBytes += data.length;
      if (pending.length >= 256 || pendingBytes > MAX_PENDING_BYTES) {
        closeBoth(1013, 'Demasiados datos pendientes');
        return;
      }
      pending.push({ data, isBinary });
    });

    client.on('close', (code, reason) => {
      emitAdmin({
        kind: 'desconexion',
        username: sniffedName || undefined,
        durationMs: Date.now() - startedAt,
        ip,
        serverId: serverConfig.id,
        serverName: serverConfig.name,
        ua: userAgent
      });
      changeIpCount(ip, -1);
      totalConnections = Math.max(0, totalConnections - 1);
      clients.delete(client);
      closed = true;
      if (upstream && upstream.readyState !== WebSocket.CLOSED) {
        upstream.close(safeCloseCode(code), reason.toString().slice(0, 120));
      }
    });
    client.on('error', (error) => {
      logger.warn?.(`Gateway: error del cliente: ${error.message}`);
      closeBoth(1011, 'Error de conexión');
    });

    try {
      const protocols = client.protocol ? [client.protocol] : undefined;
      upstream = new WebSocket(serverConfig.upstream, protocols, {
        origin: req.headers.origin || undefined,
        handshakeTimeout: 10000,
        maxPayload: MAX_PAYLOAD,
        perMessageDeflate: false,
        headers: {
          'User-Agent': String(req.headers['user-agent'] || 'IES-Craft-Gateway/1.0').slice(0, 300),
          'X-Forwarded-For': ip,
          'X-Forwarded-Proto': String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0]
        }
      });
    } catch (error) {
      logger.warn?.(`Gateway: upstream no válido: ${error.message}`);
      closeBoth(1011, 'Gateway no disponible');
      return;
    }

    upstream.on('open', () => {
      upstreamOpen = true;
      for (const item of pending.splice(0)) {
        if (upstream.readyState === WebSocket.OPEN) upstream.send(item.data, { binary: item.isBinary });
      }
      pendingBytes = 0;
    });
    upstream.on('message', (data, isBinary) => {
      if (closed || client.readyState !== WebSocket.OPEN) return;
      if (client.bufferedAmount > MAX_PENDING_BYTES) {
        closeBoth(1013, 'Demasiados datos pendientes');
        return;
      }
      client.send(data, { binary: isBinary });
    });
    upstream.on('close', (code, reason) => {
      upstreamOpen = false;
      if (!closed && client.readyState === WebSocket.OPEN) {
        client.close(safeCloseCode(code), reason.toString().slice(0, 120));
      }
    });
    upstream.on('error', (error) => {
      logger.warn?.(`Gateway ${serverConfig.id}: upstream no disponible: ${error.message}`);
      closeBoth(1011, 'Servidor de destino no disponible');
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) client.ping();
    }
  }, 30000);
  heartbeat.unref();

  return {
    activeConnections: () => totalConnections,
    close: () => {
      clearInterval(heartbeat);
      for (const client of clients) client.terminate();
      clients.clear();
      wss.close();
    }
  };
}
