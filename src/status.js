import net from 'node:net';

/**
 * Sonda TCP real contra el backend. Ojo: que el puerto responda no garantiza
 * que Minecraft/EaglerXServer haya terminado de cargar; solo indica escucha.
 */
export function probeTcp(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.connect({ host, port });
    let done = false;
    const finish = (online) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(online ? { online: true, latencyMs: Date.now() - started } : { online: false, latencyMs: null });
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export async function getStatus(config) {
  const timeoutMs = config.limits?.statusTimeoutMs ?? 800;
  const servers = await Promise.all(
    config.servers.map(async (server) => {
      const upstream = new URL(server.upstream);
      const probe = await probeTcp(upstream.hostname, Number(upstream.port) || 80, timeoutMs);
      return {
        id: server.id,
        name: server.name,
        online: probe.online,
        latencyMs: probe.latencyMs,
        // Capacidad configurativa (no es una medición de jugadores reales).
        capacity: server.capacity,
        players: null,
      };
    }),
  );
  return {
    setupMode: config.setupMode,
    checkedAt: new Date().toISOString(),
    servers,
  };
}
