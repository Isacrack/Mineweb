import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
export const DEFAULT_CONFIG_PATH = join(ROOT_DIR, 'config', 'servers.json');

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

function fail(message) {
  throw new Error(`Configuración inválida: ${message}`);
}

export function validateConfig(raw) {
  if (!raw || typeof raw !== 'object') fail('el archivo debe contener un objeto JSON');
  const site = raw.site ?? {};
  if (typeof site.name !== 'string' || !site.name.trim()) fail('site.name es obligatorio');

  const servers = raw.servers;
  if (!Array.isArray(servers) || servers.length === 0) fail('servers debe ser un array no vacío');

  const seenIds = new Set();
  const seenPaths = new Set();
  for (const server of servers) {
    if (!server || typeof server !== 'object') fail('cada servidor debe ser un objeto');
    if (!ID_RE.test(server.id ?? '')) fail(`id de servidor no válido: ${JSON.stringify(server.id)}`);
    if (seenIds.has(server.id)) fail(`id de servidor duplicado: ${server.id}`);
    seenIds.add(server.id);

    if (typeof server.name !== 'string' || !server.name.trim()) fail(`server ${server.id}: name es obligatorio`);
    if (typeof server.publicPath !== 'string' || !server.publicPath.startsWith('/ws/')) {
      fail(`server ${server.id}: publicPath debe empezar por /ws/`);
    }
    if (seenPaths.has(server.publicPath)) fail(`publicPath duplicado: ${server.publicPath}`);
    seenPaths.add(server.publicPath);

    let upstream;
    try {
      upstream = new URL(server.upstream);
    } catch {
      fail(`server ${server.id}: upstream no es una URL válida`);
    }
    if (!['ws:', 'wss:'].includes(upstream.protocol)) {
      fail(`server ${server.id}: upstream debe ser ws:// o wss://`);
    }
    if (!Number.isInteger(server.capacity) || server.capacity <= 0) {
      fail(`server ${server.id}: capacity debe ser un entero positivo`);
    }
  }

  const limits = raw.limits ?? {};
  return {
    // Por defecto (pedido expreso del operador): la EULA se acepta sola al
    // preparar/arrancar. Pon "autoAcceptEula": false para volver a manual.
    autoAcceptEula: raw.autoAcceptEula !== false,
    site: {
      name: site.name,
      tagline: site.tagline ?? '',
      description: site.description ?? '',
      schoolName: site.schoolName ?? '',
    },
    setupMode: raw.setupMode === true,
    limits: {
      maxConnections: positiveInt(limits.maxConnections, 100),
      perIpConnections: positiveInt(limits.perIpConnections, 10),
      statusTimeoutMs: positiveInt(limits.statusTimeoutMs, 800),
    },
    allowedOrigins: Array.isArray(raw.allowedOrigins) ? raw.allowedOrigins.filter((o) => typeof o === 'string') : [],
    servers: servers.map((s) => ({ ...s })),
  };
}

function positiveInt(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function loadConfig(configPath = DEFAULT_CONFIG_PATH) {
  const text = readFileSync(configPath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`no se pudo leer ${configPath}: ${error.message}`);
  }
  const config = validateConfig(parsed);

  // Orígenes extra desde el entorno (nunca credenciales aquí).
  const envOrigins = process.env.ALLOWED_ORIGINS;
  if (envOrigins) {
    config.allowedOrigins = [
      ...config.allowedOrigins,
      ...envOrigins.split(',').map((o) => o.trim()).filter(Boolean),
    ];
  }
  return config;
}

/** Modos de cliente válidos en /play (pestañas). Cualquier otra cosa → null. */
export function normalizePreferredMode(value) {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'wasm' || v === 'js' || v === 'v262' ? v : null;
}

/**
 * Vista pública: jamás incluye las direcciones upstream internas.
 * El navegador solo ve rutas públicas tipo /ws/lobby (derivadas del propio dominio).
 */
export function getPublicConfig(config, { clientInstalled = false, clientVariants = null, preferredMode = null } = {}) {
  return {
    site: config.site,
    setupMode: config.setupMode,
    clientInstalled,
    clientVariants: clientVariants ?? { wasm: false, js: false, v262: false, legacy: false },
    // Pestaña por defecto en /play cuando el navegador no tiene preferencia
    // guardada. La fija quien arranca el portal (p. ej. el menú de
    // INICIAR-WINDOWS.bat con QUENQ_DEFAULT_MODE=wasm|js|v262).
    preferredMode: normalizePreferredMode(preferredMode) ?? normalizePreferredMode(process.env.QUENQ_DEFAULT_MODE),
    servers: config.servers.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description ?? '',
      gamemode: s.gamemode ?? '',
      capacity: s.capacity,
      publicPath: s.publicPath,
    })),
  };
}

export function resolveServerByPath(config, pathname) {
  return config.servers.find((s) => s.publicPath === pathname) ?? null;
}

/**
 * Un Origin de navegador es válido si:
 * - coincide con el host de la propia petición (mismo origen), o
 * - está en allowedOrigins (origen completo, host, o patrón "*.dominio").
 * Sin Origin (clientes no-navegador) se permite y manda el resto de límites.
 */
export function isOriginAllowed(origin, hostHeader, allowedOrigins = []) {
  if (!origin) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (hostHeader && url.host === hostHeader) return true;
  for (const allowed of allowedOrigins) {
    if (allowed === origin || allowed === url.host || allowed === url.hostname) return true;
    if (allowed.startsWith('*.') && url.hostname.endsWith(allowed.slice(1))) return true;
  }
  return false;
}
