import net from 'node:net';

export function checkTcpTarget(upstream, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(upstream);
    } catch {
      resolve({ status: 'unconfigured', latencyMs: null });
      return;
    }

    const started = performance.now();
    const port = Number(url.port || (url.protocol === 'wss:' ? 443 : 80));
    const socket = net.createConnection({ host: url.hostname, port });
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      finish({ status: 'reachable', latencyMs: Math.max(1, Math.round(performance.now() - started)) });
    });
    socket.once('timeout', () => finish({ status: 'offline', latencyMs: null }));
    socket.once('error', () => finish({ status: 'offline', latencyMs: null }));
  });
}

export function createStatusChecker(config) {
  const cache = new Map();
  const cacheMs = Math.max(1000, Number(config.gateway.statusCacheMs) || 5000);

  return async function getStatuses() {
    const now = Date.now();
    return Promise.all(config.servers.map(async (server) => {
      const cached = cache.get(server.id);
      if (cached && cached.expires > now) return { ...cached.value };

      let value;
      if (!server.enabled) {
        value = { id: server.id, status: 'disabled', latencyMs: null, checkedAt: new Date().toISOString() };
      } else {
        const result = await checkTcpTarget(server.upstream);
        value = { id: server.id, ...result, checkedAt: new Date().toISOString() };
      }
      cache.set(server.id, { value, expires: Date.now() + cacheMs });
      return { ...value };
    }));
  };
}
