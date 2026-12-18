import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../scripts/eula-tool.js';
import { checkEula } from '../src/eula.js';

function tempDirWithEula(value = 'false') {
  const dir = mkdtempSync(join(tmpdir(), 'quenq-eula-cli-'));
  writeFileSync(join(dir, 'eula.txt'), `# EULA\neula=${value}\n`);
  return dir;
}

function silentIo(lines = []) {
  return { log: (msg) => lines.push(String(msg)) };
}

test('ensure (automático, defecto) acepta sola una instancia en false', () => {
  const dir = tempDirWithEula('false');
  const previous = process.env.QUENQ_MANUAL_EULA;
  delete process.env.QUENQ_MANUAL_EULA;
  try {
    const code = runCli(['ensure', dir], silentIo());
    assert.equal(code, 0);
    assert.equal(checkEula(dir).status, 'accepted');
  } finally {
    if (previous !== undefined) process.env.QUENQ_MANUAL_EULA = previous;
  }
});

test('ensure con QUENQ_MANUAL_EULA=1 no toca el archivo y devuelve 3', () => {
  const dir = tempDirWithEula('false');
  const previous = process.env.QUENQ_MANUAL_EULA;
  process.env.QUENQ_MANUAL_EULA = '1';
  try {
    const code = runCli(['ensure', dir], silentIo());
    assert.equal(code, 3);
    assert.equal(checkEula(dir).status, 'not-accepted');
    assert.match(readFileSync(join(dir, 'eula.txt'), 'utf8'), /eula=false/);
    // check sigue siendo solo lectura también en manual.
    assert.equal(runCli(['check', dir], silentIo()), 3);
  } finally {
    if (previous === undefined) delete process.env.QUENQ_MANUAL_EULA;
    else process.env.QUENQ_MANUAL_EULA = previous;
  }
});
