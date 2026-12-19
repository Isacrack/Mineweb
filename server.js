import http from 'node:http';
import { existsSync, readFileSync, statSync, realpathSync, createReadStream } from 'node:fs';
import { join, resolve, extname, sep, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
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

function existingIndex(dir) {
  const index = join(dir, 'index.html');
  try {
    return existsSync(index) && statSync(index).isFile() && statSync(index).size > 0 ? index : null;
  } catch {
    return null;
  }
}

/**
 * Variantes del cliente original instaladas:
 * - wasm:   public/client/wasm/index.html (EaglercraftX 1.8.8 WASM-GC, como Quenq)
 * - js:     public/client/js/index.html   (EaglercraftX 1.8.8 JS)
 * - v262:   public/client/v262/index.html (Eaglercraft 26.2 zeus, en solitario)
 * - legacy: public/client/index.html      (HTML suelto aportado a mano)
 */
export function getClientVariants(clientDir = CLIENT_DIR) {
  return {
    wasm: existingIndex(join(clientDir, 'wasm')) !== null,
    js: existingIndex(join(clientDir, 'js')) !== null,
    v262: existingIndex(join(clientDir, 'v262')) !== null,
    legacy: existingIndex(clientDir) !== null,
  };
}

export function isClientInstalled(clientDir = CLIENT_DIR) {
  const variants = getClientVariants(clientDir);
  return variants.wasm || variants.js || variants.v262 || variants.legacy;
}

/** Resuelve una ruta /client/... al archivo real (variante wasm/js/v262 o legacy). */
export function resolveClientFile(clientDir, pathname) {
  for (const variant of ['wasm', 'js', 'v262']) {
    if (pathname === `/client/${variant}` || pathname.startsWith(`/client/${variant}/`)) {
      const sub = pathname.slice(`/client/${variant}`.length).replace(/^\/+/, '');
      const baseDir = join(clientDir, variant);
      return sub ? resolveInside(baseDir, '/' + sub) : (existingIndex(baseDir) ?? join(baseDir, 'index.html'));
    }
  }
  if (pathname.startsWith('/client/')) {
    const sub = pathname.slice('/client/'.length);
    if (!sub) {
      return existingIndex(clientDir)
        ?? existingIndex(join(clientDir, 'wasm'))
        ?? existingIndex(join(clientDir, 'js'))
        ?? existingIndex(join(clientDir, 'v262'))
        ?? join(clientDir, 'index.html');
    }
    return resolveInside(clientDir, '/' + sub);
  }
  return null;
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
  // Streaming y no readFileSync: los HTML del cliente pesan decenas de MB
  // (1.8.8 JS ≈ 37 MB; 26.2 zeus mucho más) y no deben cargar en memoria.
  const { size } = statSync(filePath);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Content-Length', size);
  res.setHeader('Cache-Control', extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=300');
  securityHeaders(res, { client });
  if (headOnly) return res.end();
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  return stream.pipe(res);
}

function resolveInside(baseDir, requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null; // %-codificación inválida: nada que servir
  }
  const target = resolve(join(baseDir, '.' + decoded));
  const base = resolve(baseDir);
  // OJO Windows: las rutas resueltas usan '\', no '/'. Comparar con sep,
  // si no TODO lo estático (/index.html, manifest, css…) devolvía 404 en Windows.
  const prefix = base.endsWith(sep) ? base : base + sep;
  if (target !== base && !target.startsWith(prefix)) return null;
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
          clientVariants: getClientVariants(clientDir),
          gatewayConnections: gateway.stats().connections,
          uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
        }, headOnly);
      }

      if (pathname === '/api/config') {
        const variants = getClientVariants(clientDir);
        return sendJson(res, 200, getPublicConfig(cfg, {
          clientInstalled: variants.wasm || variants.js || variants.v262 || variants.legacy,
          clientVariants: variants,
        }), headOnly);
      }

      if (pathname === '/api/status') {
        const status = await getStatus(cfg);
        return sendJson(res, 200, status, headOnly);
      }

      if (pathname === '/play' || pathname === '/play/') {
        return sendFile(res, join(publicDir, 'play', 'index.html'), { headOnly });
      }

      if (pathname === '/client' || pathname.startsWith('/client/')) {
        const target = resolveClientFile(clientDir, pathname === '/client' ? '/client/' : pathname);
        if (!target || !existsSync(target) || !statSync(target).isFile()) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          return res.end(headOnly ? undefined : 'Cliente no instalado. Descarga el original con: npm run download:client:wasm (o :js) — ver README-CLIENT.txt.');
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

  app.server.once('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`\n✗ El puerto ${port} ya está en uso: probablemente ya hay un servidor arrancado en otra ventana. Ciérralo o arranca este en otro puerto:  set PORT=3001  y vuelve a ejecutar.`);
    } else {
      console.error('✗ Error al arrancar el servidor:', err);
    }
    process.exit(1);
  });

  app.server.listen(port, host, () => {
    const installed = isClientInstalled();
    console.log(`Quenq-server escuchando en http://${host}:${port}`);
    // IP(s) de la página y de cada servidor para otros PC de la red local.
    for (const line of formatAccessLines({ host, port, servers: config.servers, ips: getExternalIpv4s() })) {
      console.log(line);
    }
    console.log(`  Modo setup: ${config.setupMode ? 'SÍ (los backends aún no están listos)' : 'no'}`);
    console.log(`  Cliente EaglercraftX original: ${installed ? `instalado (${Object.entries(getClientVariants()).filter(([, v]) => v).map(([k]) => k).join(', ')}) en public/client/` : 'NO instalado (demo integrada; descarga el original con npm run download:client:wasm)'}`);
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

/**
 * ¿Es server.js el programa principal (node server.js / npm start)?
 * Comparar URLs de texto tal cual FALLA en Windows: mayúsculas/minúsculas,
 * nombres cortos 8.3 (ISAAS~1), tildes o symlinks hacen que
 * import.meta.url !== pathToFileURL(argv[1]) aunque sea el mismo archivo,
 * y main() nunca se ejecutaba (salida silenciosa, sin error).
 * Solución: comparar rutas REALES (realpath resuelve 8.3, case y symlinks);
 * último recurso, mismo nombre de archivo y misma carpeta.
 */
export function isMainModule(metaUrl = import.meta.url, entryPath = process.argv[1]) {
  if (!entryPath) return false;
  let modulePath;
  try {
    modulePath = realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
  let entryReal = null;
  try {
    entryReal = realpathSync(entryPath);
  } catch {
    entryReal = resolve(entryPath); // p. ej. ruta con tilde que CMD entrega alterada
  }
  if (entryReal.toLowerCase() === modulePath.toLowerCase()) return true;
  return basename(entryReal) === basename(modulePath)
    && basename(dirname(entryReal)) === basename(dirname(modulePath));
}

if (isMainModule()) main();
