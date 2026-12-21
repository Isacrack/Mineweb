// Inyección de la skin declarada por un jugador (su URL de PNG) en los
// paquetes Player Info Update que el puente reenvía a los demás clientes,
// para que vean su skin sin plugin de servidor.
//
// Solo reescribe si el paquete parsea EXACTAMENTE como un PlayerInfoUpdate
// de protocolo >= 768 (formato 1.19.3+ con lista de acciones) y alguna
// entrada ADD_PLAYER corresponde a un jugador con skin declarada cuyo
// nombre coincide. Ante cualquier duda devuelve el paquete intacto.

function leerVarInt(buf, offset) {
  let value = 0;
  let shift = 0;
  let pos = offset;
  for (let i = 0; i < 5; i++) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: value >>> 0, bytes: pos - offset };
    shift += 7;
  }
  return null;
}

function escribirVarInt(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    bytes.push(b);
  } while (v);
  return Buffer.from(bytes);
}

function leerString(buf, offset) {
  const len = leerVarInt(buf, offset);
  if (!len || len.value > 32767) return null;
  const inicio = offset + len.bytes;
  const fin = inicio + len.value;
  if (fin > buf.length) return null;
  return { value: buf.toString('utf8', inicio, fin), bytes: len.bytes + len.value };
}

function escribirString(str) {
  const cuerpo = Buffer.from(str, 'utf8');
  return Buffer.concat([escribirVarInt(cuerpo.length), cuerpo]);
}

/** Valor de la propiedad "textures" (base64 sin firmar) para una URL de PNG. */
function valorTexturasSkin(url) {
  const json = JSON.stringify({ textures: { SKIN: { url } } });
  return Buffer.from(json, 'utf8').toString('base64');
}

/**
 * Intenta inyectar la propiedad textures en las entradas ADD_PLAYER de
 * jugadores con skin declarada.
 * skinsPorUuid: Map<uuidHex, { nombre, valor }> (valor = base64 de textures).
 * Devuelve el paquete original si no aplica o si el formato no cuadra.
 */
function inyectarTexturasSkin(paquete, skinsPorUuid, versionProtocolo) {
  try {
    if (!paquete || paquete.length < 4 || !skinsPorUuid || skinsPorUuid.size === 0) return paquete;
    if (versionProtocolo && versionProtocolo < 768) return paquete;

    const id = leerVarInt(paquete, 0);
    if (!id) return paquete;
    let pos = id.bytes;
    const cuenta = leerVarInt(paquete, pos);
    if (!cuenta || cuenta.value < 1 || cuenta.value > 512) return paquete;
    pos += cuenta.bytes;

    const entradas = [];
    let alguna = false;
    for (let e = 0; e < cuenta.value; e++) {
      const inicioEntrada = pos;
      if (pos + 16 > paquete.length) return paquete;
      const uuidHex = paquete.subarray(pos, pos + 16).toString('hex');
      pos += 16;
      const accion = leerVarInt(paquete, pos);
      if (!accion || accion.value > 255) return paquete;
      pos += accion.bytes;
      const mascara = accion.value;
      const objetivo = skinsPorUuid.get(uuidHex);
      let insertarEn = -1;
      let propsOffset = -1;
      let propsCount = 0;

      if (mascara & 0x01) { // ADD_PLAYER: nombre + propiedades del perfil
        const nombre = leerString(paquete, pos);
        if (!nombre || nombre.value.length < 1 || nombre.value.length > 64) return paquete;
        pos += nombre.bytes;
        if (objetivo && nombre.value !== objetivo.nombre) return paquete; // no cuadra: no tocar
        propsOffset = pos;
        const props = leerVarInt(paquete, pos);
        if (!props || props.value > 16) return paquete;
        propsCount = props.value;
        pos += props.bytes;
        let tieneTexturas = false;
        for (let p = 0; p < props.value; p++) {
          const pn = leerString(paquete, pos);
          if (!pn) return paquete;
          pos += pn.bytes;
          const pv = leerString(paquete, pos);
          if (!pv) return paquete;
          pos += pv.bytes;
          if (pn.value === 'textures') tieneTexturas = true;
          if (pos >= paquete.length) return paquete;
          const firma = paquete[pos++];
          if (firma) {
            const sf = leerString(paquete, pos);
            if (!sf) return paquete;
            pos += sf.bytes;
          }
        }
        if (objetivo && !tieneTexturas) {
          insertarEn = pos;
          alguna = true;
        }
      }
      if (mascara & 0x02) { // INITIALIZE_CHAT: sesion, caducidad, firma y expirado
        if (pos + 24 > paquete.length) return paquete;
        pos += 24;
        const sig = leerVarInt(paquete, pos);
        if (!sig || sig.value > 1024) return paquete;
        pos += sig.bytes + sig.value;
        if (pos >= paquete.length) return paquete;
        pos += 1;
      }
      if (mascara & 0x04) { // UPDATE_GAMEMODE
        const g = leerVarInt(paquete, pos);
        if (!g) return paquete;
        pos += g.bytes;
      }
      if (mascara & 0x08) { // UPDATE_LISTED
        if (pos >= paquete.length) return paquete;
        pos += 1;
      }
      if (mascara & 0x10) { // UPDATE_LATENCY
        const l = leerVarInt(paquete, pos);
        if (!l) return paquete;
        pos += l.bytes;
      }
      if (mascara & 0x20) { // UPDATE_DISPLAY_NAME
        if (pos >= paquete.length) return paquete;
        const presente = paquete[pos++];
        if (presente) {
          const dn = leerString(paquete, pos);
          if (!dn) return paquete;
          pos += dn.bytes;
        }
      }
      if (mascara & 0x40) { // UPDATE_LIST_ORDER
        const o = leerVarInt(paquete, pos);
        if (!o) return paquete;
        pos += o.bytes;
      }
      if (mascara & 0x80) { // UPDATE_SKIN_PARTS
        if (pos >= paquete.length) return paquete;
        pos += 1;
      }
      entradas.push({
        inicioEntrada,
        finEntrada: pos,
        insertarEn,
        propsOffset,
        propsCount,
        valor: objetivo ? objetivo.valor : null
      });
    }
    if (pos !== paquete.length || !alguna) return paquete;

    const partes = [paquete.subarray(0, entradas[0].inicioEntrada)];
    for (const en of entradas) {
      if (en.insertarEn >= 0) {
        const cuentaProps = leerVarInt(paquete, en.propsOffset);
        partes.push(paquete.subarray(en.inicioEntrada, en.propsOffset));
        partes.push(escribirVarInt(en.propsCount + 1));
        partes.push(paquete.subarray(en.propsOffset + cuentaProps.bytes, en.insertarEn));
        partes.push(escribirString('textures'), escribirString(en.valor), Buffer.from([0]));
        partes.push(paquete.subarray(en.insertarEn, en.finEntrada));
      } else {
        partes.push(paquete.subarray(en.inicioEntrada, en.finEntrada));
      }
    }
    return Buffer.concat(partes);
  } catch {
    return paquete;
  }
}

module.exports = { inyectarTexturasSkin, valorTexturasSkin };
