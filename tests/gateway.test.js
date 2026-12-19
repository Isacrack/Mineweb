import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { attachGateway } from '../src/gateway.js';
import { loadConfig } from '../src/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseConfig = loadConfig(path.join(ROOT, 'config', 'servers.json'));
const silentLogger = { warn() {} };

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}
function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}
function waitForOpen(ws) {
  return new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}
function waitForMessage(ws) {
  return new Promise((resolve, reject) => {
    ws.once('message', (data, isBinary) => resolve({ data, isBinary }));
    ws.once('error', reject);
  });
}
function expectRejection(url, options, expectedStatus) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    const timer = setTimeout(() => reject(new Error('La petición no fue rechazada a tiempo')), 3000);
    ws.once('unexpected-response', (req, res) => {
      clearTimeout(timer);
      res.resume();
      resolve(res.statusCode);
    });
    ws.once('open', () => {
      clearTimeout(timer);
      ws.terminate();
      reject(new Error(`Se esperaba HTTP ${expectedStatus}`));
    });
    ws.on('error', () => {});
  });
}

test('gateway reenvía binario solo al upstream allowlist y rechaza otros orígenes', async (t) => {
  const upstreamWss = new WebSocketServer({ host: '127.0.0.1', port: 0, perMessageDeflate: false });
  await new Promise((resolve) => upstreamWss.once('listening', resolve));
  const upstreamPort = upstreamWss.address().port;
  upstreamWss.on('connection', (ws) => {
    ws.on('message', (data, isBinary) => ws.send(data, { binary: isBinary }));
  });

  const config = structuredClone(baseConfig);
  config.servers = [config.servers[0]];
  config.servers[0].upstream = `ws://127.0.0.1:${upstreamPort}/`;
  config.gateway.maxConnections = 10;
  config.gateway.maxConnectionsPerIp = 2;

  const portal = http.createServer((req, res) => res.end('ok'));
  const gateway = attachGateway(portal, config, { logger: silentLogger });
  const portalPort = await listen(portal);
  const origin = `http://127.0.0.1:${portalPort}`;

  t.after(async () => {
    gateway.close();
    await closeServer(portal);
    for (const client of upstreamWss.clients) client.terminate();
    await new Promise((resolve) => upstreamWss.close(resolve));
  });

  assert.equal(await expectRejection(`ws://127.0.0.1:${portalPort}/gateway/supervivencia`, { origin: 'https://evil.example' }, 403), 403);
  assert.equal(await expectRejection(`ws://127.0.0.1:${portalPort}/gateway/no-existe`, { origin }, 404), 404);

  const client = new WebSocket(`ws://127.0.0.1:${portalPort}/gateway/supervivencia`, { origin, perMessageDeflate: false });
  await waitForOpen(client);
  const payload = Buffer.from([0, 1, 2, 3, 255]);
  const messagePromise = waitForMessage(client);
  client.send(payload, { binary: true });
  const message = await messagePromise;
  assert.equal(message.isBinary, true);
  assert.deepEqual(message.data, payload);
  assert.equal(gateway.activeConnections(), 1);

  const closed = new Promise((resolve) => client.once('close', resolve));
  client.close();
  await closed;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(gateway.activeConnections(), 0);
});
