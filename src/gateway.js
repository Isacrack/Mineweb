import { WebSocketServer, WebSocket } from 'ws';
import { isOriginAllowed, resolveServerByPath } from './config.js';

const MAX_BUFFERED_MESSAGES = 256;

// ws.close() rechaza códigos reservados (1004/1005/1006…): solo se reenvían los válidos.
function safeClose(code, reason) {
  const valid = Number.isInteger(code)
    && ((code >= 1000 && code <= 1014 && ![1004, 1005, 1006].includes(code)) || (code >= 3000 && code <= 4999));
  return { code: valid ? code : 1000, reason: String(reason ?? '').slice(0, 100) };
}

/**
 * Gateway WebSocket: proxy binario hacia los backends autorizados.
 *
 * - Allowlist estricta: solo las rutas /ws/* declaradas en config/servers.json.
 * - Validación de Origin (mismo host o lista permitida).
 * - Límites globales y por IP.
 * - El navegador nunca recibe las direcciones upstream internas.
 */
export function createGateway({ config, logger = console } = {}) {
  if (!config) throw new Error('createGateway: falta config');
  const wss = new WebSocketServer({ noServer: true });
  const active = new Set();
  const upstreams = new Set();
  const perIp = new Map();

  function countFor(ip) {
    return perIp.get(ip) ?? 0;
  }
  function adjust(ip, delta) {
    const next = Math.max(0, countFor(ip) + delta);
    if (next === 0) perIp.delete(ip);
    else perIp.set(ip, next);
  }

  function reject(socket, status, message) {
    socket.write(`HTTP/1.1 ${status} ${message}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }

  function handleUpgrade(req, socket, head) {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://internal').pathname;
    } catch {
      return reject(socket, 400, 'Bad Request');
    }

    const server = resolveServerByPath(config, pathname);
    if (!server) return reject(socket, 404, 'Not Found');

    const origin = req.headers.origin;
    if (!isOriginAllowed(origin, req.headers.host, config.allowedOrigins)) {
      logger.warn?.(`[gateway] Origin no autorizado: ${origin ?? '(sin origin)'}`);
      return reject(socket, 403, 'Forbidden');
    }

    const ip = req.socket.remoteAddress ?? 'unknown';
    const { maxConnections, perIpConnections } = config.limits;
    if (active.size >= maxConnections || countFor(ip) >= perIpConnections) {
      return reject(socket, 429, 'Too Many Requests');
    }

    wss.handleUpgrade(req, socket, head, (client) => {
      active.add(client);
      adjust(ip, 1);

      const upstream = new WebSocket(server.upstream);
      upstreams.add(upstream);
      upstream.once('close', () => upstreams.delete(upstream));
      upstream.once('error', () => upstreams.delete(upstream));
      const buffered = [];
      let cleaned = false;

      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        active.delete(client);
        adjust(ip, -1);
      };
      const closeBoth = (rawCode, rawReason) => {
        cleanup();
        const { code, reason } = safeClose(rawCode, rawReason);
        try {
          if (client.readyState === WebSocket.OPEN) client.close(code, reason);
        } catch { /* socket ya cerrado */ }
        try {
          if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
            upstream.close(code, reason);
          }
        } catch { /* socket ya cerrado */ }
      };

      client.on('message', (data, isBinary) => {
        if (upstream.readyState === WebSocket.OPEN) {
          upstream.send(data, { binary: isBinary });
        } else if (buffered.length < MAX_BUFFERED_MESSAGES) {
          buffered.push({ data, isBinary });
        } else {
          closeBoth(1013, 'upstream no listo');
        }
      });
      upstream.on('open', () => {
        for (const item of buffered.splice(0)) upstream.send(item.data, { binary: item.isBinary });
      });
      upstream.on('message', (data, isBinary) => {
        if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
      });
      client.on('close', (code, reason) => closeBoth(code, reason?.toString()));
      upstream.on('close', (code, reason) => closeBoth(code, reason?.toString()));
      client.on('error', () => closeBoth(1011, 'error'));
      upstream.on('error', (error) => {
        logger.warn?.(`[gateway] backend ${server.id} no disponible: ${error.message}`);
        closeBoth(1011, 'backend no disponible');
      });
    });
  }

  return {
    attach(httpServer) {
      httpServer.on('upgrade', handleUpgrade);
    },
    close() {
      for (const upstream of upstreams) {
        try { upstream.terminate(); } catch { /* ya cerrado */ }
      }
      upstreams.clear();
      for (const client of active) {
        try { client.terminate(); } catch { /* ya cerrado */ }
      }
      active.clear();
      perIp.clear();
      wss.close();
    },
    stats() {
      return { connections: active.size };
    },
  };
}
