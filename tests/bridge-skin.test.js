import test from 'node:test';
import assert from 'node:assert/strict';
import pkg from '../bridge262/playerinfo-skin.js';

const { inyectarTexturasSkin, valorTexturasSkin } = pkg;

function varint(v) {
  const bytes = [];
  let n = v >>> 0;
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    bytes.push(b);
  } while (n);
  return Buffer.from(bytes);
}
function cadena(s) {
  const cuerpo = Buffer.from(s, 'utf8');
  return Buffer.concat([varint(cuerpo.length), cuerpo]);
}
function uuid(hex) {
  return Buffer.from(hex.replace(/-/g, ''), 'hex');
}

// Entrada ADD_PLAYER (nombre + propiedades) con gamemode, listed, latency y skin parts.
function entrada(uuidHex, nombre, props, { conTexturas = false } = {}) {
  const listaProps = [...props];
  if (conTexturas) listaProps.push({ name: 'textures', value: 'QUJD', sig: null });
  const partes = [
    uuid(uuidHex),
    varint(0x01 | 0x04 | 0x08 | 0x10 | 0x80), // ADD + gamemode + listed + latency + skin parts
    cadena(nombre),
    varint(listaProps.length)
  ];
  for (const p of listaProps) {
    partes.push(cadena(p.name), cadena(p.value), Buffer.from([p.sig ? 1 : 0]));
    if (p.sig) partes.push(cadena(p.sig));
  }
  partes.push(varint(0), Buffer.from([1]), varint(42), Buffer.from([0x7f])); // gamemode, listed, latency, skin parts
  return Buffer.concat(partes);
}

function paquetePlayerInfo(...entradas) {
  return Buffer.concat([varint(0x2e), varint(entradas.length), ...entradas]);
}

const UUID_PEPE = '11111111111111111111111111111111';
const UUID_OTRO = '22222222222222222222222222222222';

test('bridge: inyecta la textura declarada en el ADD_PLAYER correcto y deja el resto igual', () => {
  const valor = valorTexturasSkin('https://ejemplo.com/pepe.png');
  const skins = new Map([[UUID_PEPE, { nombre: 'Pepe', valor }]]);
  const paquete = paquetePlayerInfo(
    entrada(UUID_PEPE, 'Pepe', [{ name: 'capa', value: 'xyz', sig: null }]),
    entrada(UUID_OTRO, 'Otro', [], { conTexturas: true })
  );
  const salida = inyectarTexturasSkin(paquete, skins, 776);
  assert.notEqual(salida, paquete, 'debe reescribir el paquete');
  assert.ok(salida.length > paquete.length, 'el paquete crece con la propiedad nueva');
  assert.ok(salida.includes(Buffer.from('textures')), 'lleva la propiedad textures');
  assert.ok(salida.includes(Buffer.from(valor)), 'lleva el valor textures declarado');
  assert.ok(salida.includes(Buffer.from('QUJD')), 'la entrada del otro jugador queda intacta');
  const decodificado = JSON.parse(Buffer.from(valor, 'base64').toString('utf8'));
  assert.equal(decodificado.textures.SKIN.url, 'https://ejemplo.com/pepe.png');
});

test('bridge: sin skin declarada, con nombre que no cuadra o paquete roto no toca nada', () => {
  const paquete = paquetePlayerInfo(entrada(UUID_PEPE, 'Pepe', []));
  // Mapa vacio.
  assert.equal(inyectarTexturasSkin(paquete, new Map(), 776), paquete);
  // Nombre distinto al declarado para ese UUID: no es el jugador esperado.
  const skins = new Map([[UUID_PEPE, { nombre: 'PepeDistinto', valor: valorTexturasSkin('https://e.com/a.png') }]]);
  assert.equal(inyectarTexturasSkin(paquete, skins, 776), paquete);
  // Paquete truncado.
  assert.equal(inyectarTexturasSkin(paquete.subarray(0, paquete.length - 3), new Map([[UUID_PEPE, { nombre: 'Pepe', valor: 'QUJD' }]]), 776).length, paquete.length - 3);
  // Protocolo antiguo: el formato no aplica.
  const skinsOk = new Map([[UUID_PEPE, { nombre: 'Pepe', valor: valorTexturasSkin('https://e.com/a.png') }]]);
  assert.equal(inyectarTexturasSkin(paquete, skinsOk, 340), paquete);
});

test('bridge: si el perfil ya trae textures (p. ej. del plugin) no duplica', () => {
  const paquete = paquetePlayerInfo(entrada(UUID_PEPE, 'Pepe', [], { conTexturas: true }));
  const skins = new Map([[UUID_PEPE, { nombre: 'Pepe', valor: valorTexturasSkin('https://e.com/a.png') }]]);
  assert.equal(inyectarTexturasSkin(paquete, skins, 776), paquete);
});
