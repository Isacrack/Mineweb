import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig, getPublicConfig, ROOT_DIR } from './src/config.js';
import { getStatus } from './src/status.js';
import { createGateway } from './src/gateway.js';
import { getExternalIpv4s, formatAccessLines } from './src/network.js';

const PUBLIC_DIR = join(ROOT_DIR, 'public');
const CLIENT_DIR = join(PUBLIC_DIR, 'client');
const STARTED_AT = Date.now();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export function isClientInstalled(clientDir = CLIENT_DIR) {
  const index = join(clientDir, 'index.html');
  try {
    return existsSync(index) && statSync(index).size > 0;
  } catch {
    return false;
  }
}

function securityHeaders(res, { client = false } = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (client) {
    // El cliente EaglercraftX (JS/WASM) necesita eval/inline/blob/workers.
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:",
        "connect-src 'self' ws: wss: blob: data:",
        "worker-src 'self' blob:",
        "img-src 'self' blob: data:",
        "media-src 'self' blob: data:",
        "font-src 'self' blob: data:",
        "frame-ancestors 'self'",
        "base-uri 'self'",
      ].join('; '),
    );
  } else {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "img-src 'self' data:",
        "style-src 'self'",
        "script-src 'self'",
        "connect-src 'self' ws: wss:",
        "frame-src 'self'",
        "frame-ancestors 'self'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
  }
}

function sendJson(res, status, body, headOnly = false) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(headOnly ? undefined : payload);
}

function sendFile(res, filePath, { client = false, headOnly = false } = {}) {
  const data = readFileSync(filePath);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Content-Length', data.length);
  res.setHeader('Cache-Control', extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=300');
  securityHeaders(res, { client });
  res.end(headOnly ? undefined : data);
}

function resolveInside(baseDir, requestPath) {
  const target = resolve(join(baseDir, '.' + decodeURIComponent(requestPath)));
  const base = resolve(baseDir);
  if (target !== base && !target.startsWith(base + '/')) return null;
  return target;
}

export function createApp({ config, logger = console, publicDir = PUBLIC_DIR, clientDir = CLIENT_DIR } = {}) {
  const cfg = config ?? loadConfig();
  const gateway = createGateway({ config: cfg, logger });

  const server = http.createServer(async (req, res) => {
    securityHeaders(res);
    const method = req.method ?? 'GET';
    const headOnly = method === 'HEAD';
    if (method !== 'GET' && method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendJson(res, 405, { error: 'Método no permitido' });
    }

    let pathname;
    try {
      pathname = new URL(req.url, 'http://internal').pathname;
    } catch {
      return sendJson(res, 400, { error: 'URL no válida' }, headOnly);
    }

    try {
      if (pathname === '/healthz') {
        return sendJson(res, 200, {
          ok: true,
          setupMode: cfg.setupMode,
          clientInstalled: isClientInstalled(clientDir),
          gatewayConnections: gateway.stats().connections,
          uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
        }, headOnly);
      }

      if (pathname === '/api/config') {
        return sendJson(res, 200, getPublicConfig(cfg, { clientInstalled: isClientInstalled(clientDir) }), headOnly);
      }

      if (pathname === '/api/status') {
        const status = await getStatus(cfg);
        return sendJson(res, 200, status, headOnly);
      }

      if (pathname === '/play' || pathname === '/play/') {
        return sendFile(res, join(publicDir, 'play', 'index.html'), { headOnly });
      }

      if (pathname.startsWith('/client/')) {
        const sub = pathname.slice('/client/'.length);
        const target = sub === '' ? join(clientDir, 'index.html') : resolveInside(clientDir, '/' + sub);
        if (!target || !existsSync(target) || !statSync(target).isFile()) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          return res.end(headOnly ? undefined : 'Cliente no instalado. Coloca el cliente en public/client/index.html (ver README-CLIENT.txt).');
        }
        return sendFile(res, target, { client: true, headOnly });
      }

      // Estáticos del portal (index, css, js, play/*)
      const staticPath = pathname === '/' ? '/index.html' : pathname;
      const target = resolveInside(publicDir, staticPath);
      if (target && existsSync(target) && statSync(target).isFile()) {
        return sendFile(res, target, { headOnly });
      }

      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end(headOnly ? undefined : '404 — Página no encontrada');
    } catch (error) {
      logger.error?.('[server]', error);
      if (!res.headersSent) return sendJson(res, 500, { error: 'Error interno del servidor' }, headOnly);
      return res.end();
    }
  });

  gateway.attach(server);

  return {
    server,
    gateway,
    config: cfg,
    close() {
      gateway.close();
      server.closeIdleConnections?.();
      return new Promise((resolvePromise) => server.close(() => resolvePromise()));
    },
  };
}

export function main() {
  const config = loadConfig();
  const app = createApp({ config });
  const port = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 3000;
  const host = process.env.HOST ?? '0.0.0.0';

  app.server.listen(port, host, () => {
    const installed = isClientInstalled();
    console.log(`Quenq-server escuchando en http://${host}:${port}`);
    // IP(s) de la página y de cada servidor para otros PC de la red local.
    for (const line of formatAccessLines({ host, port, servers: config.servers, ips: getExternalIpv4s() })) {
      console.log(line);
    }
    console.log(`  Modo setup: ${config.setupMode ? 'SÍ (los backends aún no están listos)' : 'no'}`);
    console.log(`  Cliente EaglercraftX: ${installed ? 'instalado en public/client/' : 'NO instalado (se usa la demo integrada; ver README)'}`);
    for (const server of config.servers) {
      console.log(`  Gateway ${server.publicPath} -> backend ${server.id} (upstream solo en el servidor)`);
    }
    if (host === '0.0.0.0') {
      console.log('  Aviso: HOST=0.0.0.0 escucha en todas las interfaces. Para uso local pon HOST=127.0.0.1.');
    }
  });

  const shutdown = () => {
    app.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return app.server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();
