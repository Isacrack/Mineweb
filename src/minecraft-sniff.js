// Observador pasivo del arranque de sesion de Minecraft (protocolo "join").
//
// El gateway reenvia los bytes tal cual entre el cliente y el servidor de
// juego; este modulo solo LEE una copia de los primeros paquetes (handshake
// y login start) para saber que nombre de jugador se ha puesto. Nunca
// modifica ni retrasa el trafico: si algo no cuadra, se rinde en silencio.
//
// Formato (1.8.x y compatibles en lo que importa):
//   Handshake: VarInt(longitud) VarInt(0) VarInt(protocolo) String(dir)
//              UInt16BE(puerto) VarInt(siguiente estado: 1=status, 2=login)
//   Login Start (solo si el siguiente estado es login):
//              VarInt(longitud) VarInt(0) String(nombre de jugador)

const MAX_BUFFER = 64 * 1024;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function readVarInt(buffer, offset) {
  let value = 0;
  let shift = 0;
  let pos = offset;
  for (let i = 0; i < 5; i++) {
    if (pos >= buffer.length) return null; // aun no ha llegado entero
    const byte = buffer[pos++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value: value >>> 0, next: pos };
    shift += 7;
  }
  throw new Error('VarInt demasiado largo');
}

function readString(buffer, offset) {
  const len = readVarInt(buffer, offset);
  if (!len) return null;
  if (len.value > 32767) throw new Error('String demasiado larga');
  const start = len.next;
  const end = start + len.value;
  if (end > buffer.length) return null; // incompleto todavia
  return { value: buffer.toString('utf8', start, end), next: end };
}

// Lee un paquete completo desde `offset`. Devuelve null si aun no esta
// entero (hay que esperar mas datos) y lanza si el formato no es valido.
function readPacket(buffer, offset, onPacket) {
  const len = readVarInt(buffer, offset);
  if (!len) return null;
  if (len.value > MAX_BUFFER) throw new Error('Longitud de paquete imposible');
  const start = len.next;
  const end = start + len.value;
  if (end > buffer.length) return null;
  const id = readVarInt(buffer, start);
  if (!id) throw new Error('Falta el id del paquete');
  const result = onPacket(id.value, id.next, end);
  return { next: end, result };
}

export function createLoginSniffer() {
  let buffer = Buffer.alloc(0);
  let state = 'handshake'; // handshake -> login -> done
  let finished = false;

  function finish() {
    finished = true;
    buffer = Buffer.alloc(0);
    return null;
  }

  return {
    get done() {
      return finished;
    },
    // Devuelve el nombre de jugador en cuanto se lee el login start;
    // en cualquier otro caso devuelve null (seguir observando o rendido).
    push(chunk) {
      if (finished) return null;
      let incoming;
      try {
        incoming = Buffer.isBuffer(chunk)
          ? chunk
          : chunk instanceof Uint8Array
            ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            : Buffer.from(chunk);
      } catch {
        return finish();
      }
      buffer = buffer.length ? Buffer.concat([buffer, incoming]) : incoming;
      if (buffer.length > MAX_BUFFER) return finish();

      try {
        let offset = 0;
        if (state === 'handshake') {
          const packet = readPacket(buffer, offset, (id, pos) => {
            if (id !== 0) throw new Error('Primer paquete no es handshake');
            const protocol = readVarInt(buffer, pos);
            if (!protocol) throw new Error('Falta el protocolo');
            const address = readString(buffer, protocol.next);
            if (!address) throw new Error('Falta la direccion');
            const portEnd = address.next + 2;
            if (portEnd > buffer.length) throw new Error('Falta el puerto');
            const nextState = readVarInt(buffer, portEnd);
            if (!nextState) throw new Error('Falta el siguiente estado');
            return nextState.value;
          });
          if (!packet) return null; // esperar mas datos
          offset = packet.next;
          if (packet.result !== 2) return finish(); // era un status/ping, no un login
          state = 'login';
          buffer = buffer.subarray(offset);
          offset = 0;
        }
        if (state === 'login') {
          const packet = readPacket(buffer, offset, (id, pos) => {
            if (id !== 0) throw new Error('El login start no tiene id 0');
            const name = readString(buffer, pos);
            if (!name) throw new Error('Falta el nombre');
            return name.value;
          });
          if (!packet) return null;
          const username = packet.result;
          finish();
          return USERNAME_RE.test(username) ? username : null;
        }
      } catch {
        return finish();
      }
      return null;
    }
  };
}
