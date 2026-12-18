import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadClient, parseArgs } from '../scripts/download-client.js';
import { createHash } from 'node:crypto';

const silent = { warn() {}, log() {} };

test('downloadClient descarga por HTTP local y verifica SHA-256', async () => {
  const payload = Buffer.from('<html>cliente fixture</html>');
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(payload);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-'));
  const dest = join(dir, 'index.html');
  const sha = createHash('sha256').update(payload).digest('hex');
  try {
    const result = await downloadClient({ url: `http://127.0.0.1:${port}/cliente.html`, sha256: sha, dest, logger: silent });
    assert.equal(result.verified, true);
    assert.equal(result.size, payload.length);
    assert.equal(readFileSync(dest, 'utf8'), payload.toString('utf8'));
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('downloadClient rechaza hash incorrecto y no deja archivo', async () => {
  const payload = Buffer.from('x');
  const server = http.createServer((req, res) => res.end(payload));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const dir = mkdtempSync(join(tmpdir(), 'quenq-client-'));
  const dest = join(dir, 'index.html');
  try {
    await assert.rejects(
      downloadClient({ url: `http://127.0.0.1:${port}/c.html`, sha256: '0'.repeat(64), dest, logger: silent }),
      /SHA-256 no coincide/,
    );
    assert.equal(existsSync(dest), false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('downloadClient rechaza http público', async () => {
  await assert.rejects(
    downloadClient({ url: 'http://example.com/cliente.html', dest: join(tmpdir(), 'nope.html'), logger: silent }),
    /https/,
  );
});

test('parseArgs lee --url y --sha256', () => {
  const opts = parseArgs(['--url', 'https://ejemplo/cliente.html', '--sha256', 'abc123']);
  assert.equal(opts.url, 'https://ejemplo/cliente.html');
  assert.equal(opts.sha256, 'abc123');
});
