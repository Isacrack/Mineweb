import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createGateway } from '../src/gateway.js';
import { validateConfig } from '../src/config.js';

let upstreamServer;
let upstreamPort;
let httpServer;
let gateway;
let baseUrl;

function listen(server) {
  return new Promise((resolvePromise) => server.listen(0, '127.0.0.1', () => resolvePromise(server.address().port)));
}

before(async () => {
  // Backend eco en memoria: actúa como EaglerXServer a efectos de transporte.
  upstreamServer = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => upstreamServer.once('listening', r));
  upstreamPort = upstreamServer.address().port;
  upstreamServer.on('connection', (ws) => {
    ws.on('message', (data, isBinary) => ws.send(data, { binary: isBinary }));
  });

  const config = validateConfig({
    site: { name: 'Test' },
    limits: { maxConnections: 10, perIpConnections: 10 },
    servers: [
      { id: 'lobby', name: 'Lobby', capacity: 10, publicPath: '/ws/lobby', upstream: `ws://127.0.0.1:${upstreamPort}/` },
    ],
  });
  gateway = createGateway({ config, logger: { warn() {}, error() {} } });
  httpServer = http.createServer((req, res) => { res.statusCode = 200; res.end('ok'); });
  gateway.attach(httpServer);
  const port = await listen(httpServer);
  baseUrl = `ws://127.0.0.1:${port}`;
});

after(async () => {
  gateway.close();
  for (const client of upstreamServer.clients) client.terminate();
  await new Promise((r) => httpServer.close(r));
  await new Promise((r) => upstreamServer.close(r));
});

function connect(url, options) {
  return new Promise((resolvePromise, rejectPromise) => {
    const ws = new WebSocket(url, options);
    ws.once('open', () => resolvePromise(ws));
    ws.once('error', rejectPromise);
  });
}

test('el gateway reenvía mensajes binarios al upstream autorizado y devuelve la respuesta', async () => {
  const ws = await connect(`${baseUrl}/ws/lobby`, { headers: { Origin: `http://127.0.0.1:${new URL(baseUrl).port}` } });
  const received = new Promise((resolvePromise) => ws.once('message', (data, isBinary) => resolvePromise({ data, isBinary })));
  ws.send(Buffer.from([0, 1, 2, 250, 255]));
  const { data, isBinary } = await received;
  assert.equal(isBinary, true);
  assert.deepEqual([...data], [0, 1, 2, 250, 255]);
  ws.close();
  await new Promise((r) => ws.once('close', r));
});

test('un Origin no autorizado se rechaza con 403', async () => {
  await assert.rejects(
    connect(`${baseUrl}/ws/lobby`, { headers: { Origin: 'https://evil.example' } }),
    /403/,
  );
});

test('una ruta no declarada se rechaza con 404', async () => {
  await assert.rejects(connect(`${baseUrl}/ws/nope`), /404/);
  await assert.rejects(connect(`${baseUrl}/otra`), /404/);
});
