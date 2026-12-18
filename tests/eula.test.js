import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeEulaBuffer, parseEula, acceptEula, checkEula, ensureUnacceptedEula, ensureAcceptedEula, EULA_PHRASE } from '../src/eula.js';

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'quenq-eula-'));
}

test('parseEula reconoce espacios y mayúsculas', () => {
  assert.deepEqual(parseEula('eula = FALSE\n'), { recognized: true, accepted: false, value: 'false' });
  assert.equal(parseEula('# comentario\neula=true\n').accepted, true);
  assert.equal(parseEula('sin eula aqui\n').recognized, false);
});

test('decodeEulaBuffer lee UTF-16LE con BOM y sin BOM, y UTF-8 con BOM', () => {
  const text = '# Mojang EULA\neula=false\n';
  const le = Buffer.from(text, 'utf16le');
  const leBom = Buffer.concat([Buffer.from([0xff, 0xfe]), le]);
  assert.equal(decodeEulaBuffer(leBom), text);
  assert.equal(decodeEulaBuffer(le), text);
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
  assert.equal(decodeEulaBuffer(utf8Bom), text);
});

test('ensureUnacceptedEula crea eula=false y check no lo modifica', () => {
  const dir = tempDir();
  ensureUnacceptedEula(dir);
  const before = readFileSync(join(dir, 'eula.txt'), 'utf8');
  assert.match(before, /eula=false/);
  const result = checkEula(dir);
  assert.equal(result.status, 'not-accepted');
  assert.equal(readFileSync(join(dir, 'eula.txt'), 'utf8'), before);
});

test('acceptEula exige la frase exacta y guarda respaldo una sola vez', () => {
  const dir = tempDir();
  ensureUnacceptedEula(dir);
  const refused = acceptEula(dir, 'si');
  assert.equal(refused.ok, false);
  assert.match(readFileSync(join(dir, 'eula.txt'), 'utf8'), /eula=false/);

  const ok = acceptEula(dir, EULA_PHRASE);
  assert.equal(ok.ok, true);
  assert.match(readFileSync(join(dir, 'eula.txt'), 'utf8'), /eula=true/);
  assert.ok(existsSync(join(dir, 'eula.txt.before-acceptance')));

  // Segunda aceptación: sigue true y no pisa el primer respaldo.
  const again = acceptEula(dir, EULA_PHRASE);
  assert.equal(again.ok, true);
  assert.equal(again.alreadyAccepted, true);
  assert.match(readFileSync(join(dir, 'eula.txt.before-acceptance'), 'utf8'), /eula=false/);
});

test('un eula=true en UTF-16 se reconoce y se normaliza a UTF-8 al aceptar', () => {
  const dir = tempDir();
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('# nota\neula=true\n', 'utf16le')]);
  writeFileSync(join(dir, 'eula.txt'), utf16);
  assert.equal(checkEula(dir).status, 'accepted');
  const result = acceptEula(dir, EULA_PHRASE);
  assert.equal(result.ok, true);
  const after = readFileSync(join(dir, 'eula.txt'));
  assert.equal(after.includes(0), false, 'el archivo normalizado no debe contener bytes nulos');
  assert.match(after.toString('utf8'), /eula=true/);
  assert.ok(existsSync(join(dir, 'eula.txt.before-normalization')));
});

test('ensureAcceptedEula crea el archivo ya aceptado (eula=true) sin frase', () => {
  const dir = tempDir();
  const result = ensureAcceptedEula(dir);
  assert.equal(result.ok, true);
  assert.equal(result.created, true);
  assert.equal(checkEula(dir).status, 'accepted');
  assert.match(readFileSync(join(dir, 'eula.txt'), 'utf8'), /eula=true/);
});

test('ensureAcceptedEula sube un eula=false existente a true guardando respaldo', () => {
  const dir = tempDir();
  ensureUnacceptedEula(dir);
  const result = ensureAcceptedEula(dir);
  assert.equal(result.ok, true);
  assert.equal(checkEula(dir).status, 'accepted');
  assert.match(readFileSync(join(dir, 'eula.txt.before-acceptance'), 'utf8'), /eula=false/);
  // Idempotente: una segunda llamada no pisa el respaldo.
  ensureAcceptedEula(dir);
  assert.match(readFileSync(join(dir, 'eula.txt.before-acceptance'), 'utf8'), /eula=false/);
  assert.equal(checkEula(dir).status, 'accepted');
});

test('checkEula con archivo irreconocible no lo toca', () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'eula.txt'), 'esto no es una eula\n');
  assert.equal(checkEula(dir).status, 'unrecognized');
  assert.equal(readFileSync(join(dir, 'eula.txt'), 'utf8'), 'esto no es una eula\n');
});
