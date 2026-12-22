import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  createActivityStore,
  createAdmin,
  esPaginaDeVisita,
  hashPassword,
  validateBeacon,
  DEFAULT_ADMIN_PASSWORD_HASH
} from '../src/admin.js';
import { createLoginSniffer } from '../src/minecraft-sniff.js';

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ies-admin-'));
  return createActivityStore(path.join(dir, 'activity.jsonl'));
}

test('la contraseña inicial del panel es la fijada (hash, sin texto plano)', () => {
  assert.equal(hashPassword('Isacrack2013'), DEFAULT_ADMIN_PASSWORD_HASH);
  const admin = createAdmin({ store: tempStore(), passwordHash: DEFAULT_ADMIN_PASSWORD_HASH });
  assert.ok(admin.checkPassword('Isacrack2013'));
  assert.ok(!admin.checkPassword('isacrack2013'));
  assert.ok(!admin.checkPassword(''));
  assert.ok(!admin.checkPassword('Isacrack2014'));
});

test('el registro guarda y relee los eventos en orden', () => {
  const store = tempStore();
  store.record({ type: 'visita', path: '/play', ip: '192.168.1.20' });
  store.record({ type: 'jugador', username: 'Pepe_99', ip: '192.168.1.20' });
  store.record({ type: 'desconexion', username: 'Pepe_99', duracionMs: 60000 });
  const eventos = store.readRecent(10);
  assert.equal(eventos.length, 3);
  assert.equal(eventos[0].type, 'visita');
  assert.equal(eventos[1].username, 'Pepe_99');
  assert.equal(eventos[2].duracionMs, 60000);
  assert.ok(eventos[0].ts, 'cada evento lleva fecha');
  assert.equal(store.readRecent(2).length, 2, 'readRecent respeta el limite');
});

test('validateBeacon acepta nombres normales y rechaza basura y marcas por defecto', () => {
  assert.deepEqual(validateBeacon({ username: 'Luis_07', client: 'v188' }), { username: 'Luis_07', client: 'v188' });
  assert.equal(validateBeacon({ username: 'Steve' }), null);
  assert.equal(validateBeacon({ username: 'guest' }), null);
  assert.equal(validateBeacon({ username: '<script>alert(1)</script>' }), null);
  assert.equal(validateBeacon({ username: 'a'.repeat(40) })?.username.length, 32);
  assert.equal(validateBeacon(null), null);
  assert.equal(validateBeacon({}), null);
});

test('esPaginaDeVisita solo cuenta paginas del portal y del juego', () => {
  assert.ok(esPaginaDeVisita('/'));
  assert.ok(esPaginaDeVisita('/play'));
  assert.ok(esPaginaDeVisita('/client/'));
  assert.ok(esPaginaDeVisita('/client/v262/'));
  assert.ok(esPaginaDeVisita('/client/v262/index.html'));
  assert.ok(!esPaginaDeVisita('/styles.css'));
  assert.ok(!esPaginaDeVisita('/api/config'));
  assert.ok(!esPaginaDeVisita('/admin'));
});

function varint(n) {
  const bytes = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    bytes.push(b);
  } while (v);
  return Buffer.from(bytes);
}
function mcString(s) {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([varint(b.length), b]);
}
function packet(payload) {
  return Buffer.concat([varint(payload.length), payload]);
}
function handshakeYLogin(nextState, username) {
  const puerto = Buffer.alloc(2);
  puerto.writeUInt16BE(25565, 0);
  const hs = packet(Buffer.concat([varint(0), varint(47), mcString('localhost'), puerto, varint(nextState)]));
  const login = packet(Buffer.concat([varint(0), mcString(username)]));
  return Buffer.concat([hs, login]);
}

test('el lector del login saca el nombre del jugador aunque llegue troceado', () => {
  const datos = handshakeYLogin(2, 'Pepe_99');
  const sniffer = createLoginSniffer();
  assert.equal(sniffer.push(datos.subarray(0, 3)), null, 'incompleto: aun nada');
  assert.equal(sniffer.push(datos.subarray(3)), 'Pepe_99');
  assert.ok(sniffer.done);
  assert.equal(sniffer.push(datos), null, 'una vez leido, no vuelve a decir nada');
});

test('el lector ignora los status ping y la basura sin romperse', () => {
  const status = createLoginSniffer();
  assert.equal(status.push(handshakeYLogin(1, 'Pepe_99')), null);
  assert.ok(status.done, 'si no es login, deja de observar');

  const basura = createLoginSniffer();
  assert.equal(basura.push(Buffer.from([0xff, 0xff, 0xff, 0xff, 0x7f, 1, 2, 3])), null);
  assert.ok(basura.done);
});

test('flujo completo: login con contraseña, beacon y datos del panel', async () => {
  const store = tempStore();
  const admin = createAdmin({ store, passwordHash: hashPassword('Isacrack2013') });
  const app = express();
  admin.mount(app);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const loginPage = await fetch(`${base}/admin`);
    assert.equal(loginPage.status, 200);
    assert.ok((await loginPage.text()).includes('Contraseña'), 'sin sesion se pide la contraseña');

    const sinSesion = await fetch(`${base}/api/admin/data`);
    assert.equal(sinSesion.status, 401, 'los datos exigen sesion');

    const mal = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'password=incorrecta',
      redirect: 'manual'
    });
    assert.equal(mal.status, 401);

    const bien = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'password=Isacrack2013',
      redirect: 'manual'
    });
    assert.equal(bien.status, 302);
    const cookie = bien.headers.get('set-cookie');
    assert.ok(cookie.includes('ies_admin='), 'al entrar se crea la sesion');

    const beacon = await fetch(`${base}/api/beacon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Luis_07', client: 'v188' })
    });
    assert.equal(beacon.status, 200);

    const datos = await (await fetch(`${base}/api/admin/data`, { headers: { Cookie: cookie } })).json();
    assert.ok(datos.eventos.some((e) => e.type === 'acceso-admin'), 'queda el acceso del admin');
    assert.ok(datos.eventos.some((e) => e.type === 'nombre' && e.username === 'Luis_07'), 'queda el nombre del beacon');
    assert.ok(datos.resumen.nombresDistintos.includes('luis_07'));

    const panel = await fetch(`${base}/admin`, { headers: { Cookie: cookie } });
    assert.ok((await panel.text()).includes('Panel de administración'), 'con sesion se ve el panel');
  } finally {
    server.closeAllConnections?.();
    server.close();
    server.unref?.();
  }
});
