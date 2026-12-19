import os from 'node:os';
import net from 'node:net';

const DEFAULT_PUBLIC_IP_URLS = [
  'https://api.ipify.org?format=json',
  'https://icanhazip.com'
];

function isPrivateIpv4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 10
    || a === 127
    || a === 0
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 169 && b === 254)
    || (a === 100 && b >= 64 && b <= 127); // CGNAT: no es una IP pública usable desde fuera
}

export function isPublicIp(value) {
  if (typeof value !== 'string') return false;
  const ip = value.trim();
  const family = net.isIP(ip);
  if (family === 4) return !isPrivateIpv4(ip);
  if (family === 6) {
    const lower = ip.toLowerCase();
    return !(lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd'));
  }
  return false;
}

// IPs IPv4 de las interfaces reales (WiFi/Ethernet), sin duplicados.
// Sirven para que otros dispositivos de la misma red (clase, casa) abran el portal.
export function getLanIps(interfaces = os.networkInterfaces()) {
  const ips = [];
  for (const entries of Object.values(interfaces || {})) {
    for (const entry of entries || []) {
      // 169.254.* es link-local (adaptador sin red): no enrutable, se omite.
      if (entry.family === 'IPv4' && !entry.internal && net.isIP(entry.address) === 4
        && !entry.address.startsWith('169.254.') && !ips.includes(entry.address)) {
        ips.push(entry.address);
      }
    }
  }
  return ips;
}

function formatHost(ip) {
  return ip.includes(':') ? `[${ip}]` : ip;
}

export function buildNetworkInfo(port, { publicIp = null, interfaces } = {}) {
  const lanIps = getLanIps(interfaces);
  const validPublicIp = isPublicIp(publicIp) ? publicIp.trim() : null;
  return {
    port,
    lanIps,
    lanUrls: lanIps.map((ip) => `http://${formatHost(ip)}:${port}`),
    publicIp: validPublicIp,
    publicUrl: validPublicIp ? `http://${formatHost(validPublicIp)}:${port}` : null
  };
}

// Líneas de acceso para la consola: LAN siempre; la pública se añade cuando se detecta.
export function formatAccessLines(port, { publicIp = null, interfaces, publicPending = false } = {}) {
  const info = buildNetworkInfo(port, { publicIp, interfaces });
  const lines = [`IES Craft disponible en http://localhost:${port}`];
  if (info.lanUrls.length > 0) {
    lines.push('En esta misma red (WiFi/LAN), otros dispositivos pueden entrar en:');
    for (const url of info.lanUrls) lines.push(`  ${url}`);
  } else {
    lines.push(`En esta misma red: sin IP LAN detectada (usa http://localhost:${port} en este PC).`);
  }
  if (info.publicIp) {
    lines.push(`IP pública: ${info.publicIp} → ${info.publicUrl}`);
    lines.push(`  (Desde Internet solo funcionará si reenvías el puerto ${port} en tu router/VPN al PC del servidor.)`);
  } else if (publicPending) {
    lines.push('IP pública: buscando…');
  } else {
    lines.push('IP pública: no detectada (sin salida a Internet o servicio sin respuesta).');
  }
  return lines;
}

function parsePublicIpPayload(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;
  try {
    const json = JSON.parse(trimmed);
    if (typeof json?.ip === 'string') return json.ip.trim();
  } catch { /* no es JSON: puede ser texto plano */ }
  return trimmed.split(/\s+/)[0];
}

async function fetchWithTimeout(fetchImpl, url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json, text/plain' }
    });
  } finally {
    clearTimeout(timer);
  }
}

// Mejor esfuerzo: pregunta a un servicio de eco-IP cuál es la salida pública
// de esta conexión. Devuelve null si no hay red o la respuesta no es pública.
// Nunca lanza: un fallo aquí jamás debe tumbar el portal.
export async function detectPublicIp({
  fetchImpl = globalThis.fetch,
  urls = DEFAULT_PUBLIC_IP_URLS,
  timeoutMs = 3000
} = {}) {
  if (typeof fetchImpl !== 'function') return null;
  for (const url of urls) {
    try {
      const response = await fetchWithTimeout(fetchImpl, url, timeoutMs);
      if (!response?.ok) continue;
      const ip = parsePublicIpPayload(await response.text());
      if (isPublicIp(ip)) return ip.trim();
    } catch { /* se prueba el siguiente servicio */ }
  }
  return null;
}
