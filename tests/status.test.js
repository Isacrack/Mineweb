import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { checkTcpTarget } from '../src/status.js';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}
function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('detecta un puerto TCP alcanzable y uno cerrado', async () => {
  const server = net.createServer((socket) => socket.end());
  const port = await listen(server);
  const reachable = await checkTcpTarget(`ws://127.0.0.1:${port}/`, 1000);
  assert.equal(reachable.status, 'reachable');
  assert.ok(reachable.latencyMs >= 0);
  await close(server);
  const offline = await checkTcpTarget(`ws://127.0.0.1:${port}/`, 1000);
  assert.equal(offline.status, 'offline');
});
