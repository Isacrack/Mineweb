import { networkInterfaces } from 'node:os';
import net from 'node:net';

/**
 * IPs IPv4 externas (de red) de esta máquina, sin duplicados y en el orden
 * en que las reporta el sistema. Se acepta un objeto de interfaces inyectado
 * para poder probar la lógica sin depender de la red real.
 */
export function getExternalIpv4s(interfaces = networkInterfaces()) {
  const ips = [];
  const seen = new Set();
  for (const entries of Object.values(interfaces ?? {})) {
    for (const entry of entries ?? []) {
      const isV4 = entry.family === 4 || entry.family === 'IPv4';
      if (!isV4 || entry.internal) continue;
      if (!net.isIPv4(entry.address)) continue;
      if (seen.has(entry.address)) continue;
      seen.add(entry.address);
      ips.push(entry.address);
    }
  }
  // IPs de red privada (192.168.x.x, 10.x.x.x, 172.16–31.x.x) primero: son las
  // que un PC de la misma WiFi/LAN puede usar. Las demás (públicas/VPS o
  // link-local 169.254.x.x) quedan detrás si hay privadas.
  const isPrivate = (ip) =>
    ip.startsWith('192.168.') || ip.startsWith('10.')
    || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  return [...ips.filter(isPrivate), ...ips.filter((ip) => !isPrivate(ip))];
}

export function isWildcardHost(host) {
  return host === '0.0.0.0' || host === '::' || host === '*';
}

export function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

/**
 * Líneas para la consola (CMD/terminal) al arrancar: URL de la página,
 * enlace directo a jugar y dirección pública de cada servidor del gateway
 * (/ws/<id>), para que otros PC de la misma red local puedan conectarse.
 */
export function formatAccessLines({ host, port, servers = [], ips } = {}) {
  const lines = [];

  if (isWildcardHost(host)) {
    const effectiveIps = ips?.length ? ips : [];
    if (effectiveIps.length === 0) {
      lines.push('  Sin IP de red local detectada (¿sin WiFi/Ethernet?): usa http://localhost:' + port + '/ en este PC.');
      return lines;
    }
    lines.push('  Acceso desde otros PC en tu red local:');
    for (const ip of effectiveIps) {
      lines.push(`    Página:   http://${ip}:${port}/`);
      lines.push(`    Jugar:    http://${ip}:${port}/play`);
      for (const server of servers) {
        lines.push(`    Servidor ${server.name}: ws://${ip}:${port}${server.publicPath}`);
      }
    }
    return lines;
  }

  lines.push(`  Página:   http://${host}:${port}/`);
  lines.push(`  Jugar:    http://${host}:${port}/play`);
  for (const server of servers) {
    lines.push(`  Servidor ${server.name}: ws://${host}:${port}${server.publicPath}`);
  }
  if (isLoopbackHost(host)) {
    lines.push('  (Solo este PC: otros PC no pueden entrar. Para tu red local arranca con HOST=0.0.0.0)');
  }
  return lines;
}
