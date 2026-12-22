import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* DOM falso mínimo: el panel solo usa createElement/appendChild/addEventListener. */
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    const style = {};
    Object.defineProperty(style, 'cssText', {
      set(v) {
        String(v).split(';').forEach((d) => {
          const i = d.indexOf(':');
          if (i > 0) style[d.slice(0, i).trim()] = d.slice(i + 1).trim();
        });
      },
      get() { return ''; },
    });
    this.style = style;
    this.listeners = {};
    this.textContent = '';
    this.value = '';
    this.id = '';
    this.type = '';
    this.disabled = false;
    this.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
  }
  get firstChild() { return this.childNodes[0] || null; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
  removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); return c; }
  contains(otro) { let n = otro; while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  setAttribute(k, v) { this[k] = v; }
  getAttribute(k) { return this[k]; }
  focus() {}
  remove() {}
}

/* IndexedDB falsa con tienda 'filesystem' y keyPath 'path' (como la del cliente). */
function crearFakeIDB() {
  const dbs = new Map();
  const ks = (k) => JSON.stringify(k);
  function datosDB(nombre, version) {
    let d = dbs.get(nombre);
    if (!d) { d = { version: version || 1, stores: new Map() }; dbs.set(nombre, d); }
    return d;
  }
  function tiendaDe(datos, nombre) {
    let t = datos.stores.get(nombre);
    if (!t) { t = { keyPath: null, rows: new Map() }; datos.stores.set(nombre, t); }
    return t;
  }
  function reqAsync(fn) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      try { req.result = fn(req); if (req.onsuccess) req.onsuccess(); }
      catch (e) { req.error = e; if (req.onerror) req.onerror(); }
    });
    return req;
  }
  function hacerStore(datos, nombre) {
    const t = tiendaDe(datos, nombre);
    return {
      get keyPath() { return t.keyPath; },
      get(key) { return reqAsync(() => { const r = t.rows.get(ks(key)); return r === undefined ? undefined : structuredClone(r); }); },
      put(valor, clave) {
        return reqAsync(() => {
          const k = clave !== undefined ? clave : (Array.isArray(t.keyPath) ? t.keyPath.map((p) => valor[p]) : valor[t.keyPath]);
          t.rows.set(ks(k), valor);
          return k;
        });
      },
      delete(key) { return reqAsync(() => { t.rows.delete(ks(key)); }); },
      getAllKeys() { return reqAsync(() => [...t.rows.keys()].map((s) => JSON.parse(s))); },
      getAll() { return reqAsync(() => [...t.rows.values()]); },
    };
  }
  function hacerTx(datos, nombreTienda) {
    const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
    tx.objectStore = (n) => hacerStore(datos, n || nombreTienda);
    queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
    return tx;
  }
  function hacerDB(nombre, datos) {
    return {
      name: nombre,
      get version() { return datos.version; },
      objectStoreNames: { contains: (s) => datos.stores.has(s) },
      createObjectStore(s, opts) {
        const t = tiendaDe(datos, s);
        if (opts && 'keyPath' in opts) t.keyPath = opts.keyPath;
        return hacerStore(datos, s);
      },
      transaction(s) { return hacerTx(datos, s); },
      close() {},
    };
  }
  return {
    databases() { return Promise.resolve([...dbs.keys()].map((name) => ({ name }))); },
    open(nombre, version) {
      return reqAsync((req) => {
        const existia = dbs.has(nombre);
        const datos = datosDB(nombre, version);
        const db = hacerDB(nombre, datos);
        req.result = db;
        if (!existia || (version && version > datos.version)) {
          if (version) datos.version = version;
          if (req.onupgradeneeded) req.onupgradeneeded();
        }
        return db;
      });
    },
    sembrar(dbNombre, ruta, buffer) {
      const datos = datosDB(dbNombre);
      const t = tiendaDe(datos, 'filesystem');
      t.keyPath = 'path';
      t.rows.set(ks(ruta), { path: ruta, data: buffer });
    },
    filas(dbNombre) {
      const datos = dbs.get(dbNombre);
      const out = new Map();
      const t = datos && datos.stores.get('filesystem');
      if (t) for (const [k, v] of t.rows) out.set(JSON.parse(k), v);
      return out;
    },
  };
}

/* ZIP builder (store o deflate) para fabricar packs de prueba. */
function crc32(buf) {
  let table = crc32._t;
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    crc32._t = table;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function zipDesde(entradas) {
  const locales = [];
  const centrales = [];
  let offset = 0;
  for (const e of entradas) {
    const nombreBuf = Buffer.from(e.nombre, 'utf8');
    const datos = Buffer.isBuffer(e.datos) ? e.datos : Buffer.from(e.datos);
    const metodo = e.metodo || 0;
    const comp = metodo === 8 ? zlib.deflateRawSync(datos) : datos;
    const crc = crc32(datos);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x800, 6);
    lh.writeUInt16LE(metodo, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(datos.length, 22);
    lh.writeUInt16LE(nombreBuf.length, 26);
    locales.push(lh, nombreBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x800, 8);
    ch.writeUInt16LE(metodo, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(datos.length, 24);
    ch.writeUInt16LE(nombreBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrales.push(ch, nombreBuf);
    offset += 30 + nombreBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrales);
  const eo = Buffer.alloc(22);
  eo.writeUInt32LE(0x06054b50, 0);
  eo.writeUInt16LE(entradas.length, 8);
  eo.writeUInt16LE(entradas.length, 10);
  eo.writeUInt32LE(cd.length, 12);
  eo.writeUInt32LE(offset, 16);
  return Buffer.concat([...locales, cd, eo]);
}

function bufferDe(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

let instalar = null;
let fakeIDB = null;
let fakeDocGuardado = null;
let panelEl = null;
let ventanaHandlers = [];

function cargarPanel() {
  const html = fs.readFileSync(path.join(ROOT, 'public/client/v262/index.html'), 'utf8');
  const bloques = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => x[1]);
  const panel = bloques.find((b) => b.includes('__iesCraftPacksV4'));
  assert.ok(panel, 'bloque del panel de packs en el cliente horneado');
  const fakeDoc = {
    readyState: 'complete',
    body: new FakeEl('body'),
    createElement: (t) => new FakeEl(t),
    getElementById: () => null,
    addEventListener: () => {},
    salidasPointerLock: 0,
    exitPointerLock() { this.salidasPointerLock++; },
  };
  fakeDocGuardado = fakeDoc;
  ventanaHandlers = [];
  globalThis.addEventListener = (tipo, fn, cap) => { ventanaHandlers.push({ tipo, fn, cap: !!cap }); };
  const lsMap = new Map();
  fakeIDB = crearFakeIDB();
  globalThis.window = globalThis;
  globalThis.document = fakeDoc;
  globalThis.indexedDB = fakeIDB;
  globalThis.localStorage = {
    get length() { return lsMap.size; },
    key(i) { return [...lsMap.keys()][i] ?? null; },
    getItem(k) { return lsMap.has(k) ? lsMap.get(k) : null; },
    setItem(k, v) { lsMap.set(k, String(v)); },
    removeItem(k) { lsMap.delete(k); },
  };
  globalThis.eaglercraftXOpts = {}; // para que el panel registre screenChanged (visibilidad del pasador)
  delete globalThis.__iesCraftPacksV4; // página nueva en el mismo proceso
  new Function(panel)();
  instalar = globalThis.__iesCraftInstalarPackDesdeBytes;
  assert.equal(typeof instalar, 'function', 'el panel expone el instalador');
  const btnPacks = buscarPorId(fakeDoc.body, 'iesCraftPacksBtn');
  assert.ok(btnPacks, 'botón de packs creado');
  const contMenu = buscarPorId(fakeDoc.body, 'iesCraftMenuBtns');
  assert.ok(contMenu && contMenu.childNodes.includes(btnPacks), 'el botón de packs vive dentro del contenedor de menú (no suelto en el body)');
  assert.ok(fakeDoc.body.childNodes.some((c) => c.id === 'iesCraftPacksPanel'), 'panel creado');
  panelEl = fakeDoc.body.childNodes.find((c) => c.id === 'iesCraftPacksPanel');
}

function buscarPorId(raiz, id) {
  if (!raiz) return null;
  if (raiz.id === id) return raiz;
  for (const h of raiz.childNodes || []) { const r = buscarPorId(h, id); if (r) return r; }
  return null;
}
function buscarBotonesPorTexto(raiz, texto) {
  const out = [];
  const rec = (n) => { if (n.tagName === 'BUTTON' && n.textContent === texto) out.push(n); (n.childNodes || []).forEach(rec); };
  rec(raiz);
  return out;
}
async function vaciarCola(veces = 8) {
  for (let i = 0; i < veces; i++) await new Promise((r) => setTimeout(r, 0));
}
function buscarPorTag(raiz, tag) {
  if (!raiz) return null;
  if (raiz.tagName === tag) return raiz;
  for (const h of raiz.childNodes) { const r = buscarPorTag(h, tag); if (r) return r; }
  return null;
}
function textosEn(raiz) {
  const out = [];
  const rec = (n) => { if (n.textContent) out.push(n.textContent); n.childNodes.forEach(rec); };
  rec(raiz);
  return out;
}

test('el panel instala solo un pack en la IndexedDB del juego y lo activa en options.txt', async () => {
  cargarPanel();
  fakeIDB.sembrar('resourcePacks', 'options.txt', Buffer.from('resourcePacks:["vanilla"]\nfoo:1\n'));

  const mcmeta = JSON.stringify({ pack: { pack_format: 34, description: 'Prueba' } });
  const metodoMcmeta = typeof DecompressionStream === 'function' ? 8 : 0;
  const zip1 = zipDesde([
    { nombre: 'FaithfulX/pack.mcmeta', datos: Buffer.from(mcmeta), metodo: metodoMcmeta },
    { nombre: 'FaithfulX/assets/minecraft/textures/block/stone.png', datos: Buffer.from([1, 2, 3, 4]), metodo: 0 },
    { nombre: '__MACOSX/._FaithfulX', datos: Buffer.from('basura'), metodo: 0 },
  ]);
  const r1 = await instalar(bufferDe(zip1), 'FaithfulX-32x.zip');
  assert.equal(r1.carpeta, 'FaithfulX-32x');
  assert.equal(r1.roots.length, 3, 'sin packs previos: raíces candidatas resourcepacks/, /resourcepacks/ y vacía');

  const filas = fakeIDB.filas('resourcePacks');
  assert.equal(Buffer.from(filas.get('resourcepacks/FaithfulX-32x/pack.mcmeta').data).toString('utf8'), mcmeta);
  assert.ok(filas.has('/resourcepacks/FaithfulX-32x/assets/minecraft/textures/block/stone.png'));
  assert.ok(filas.has('FaithfulX-32x/pack.mcmeta'));
  assert.ok(![...filas.keys()].some((c) => c.includes('__MACOSX')), 'la basura __MACOSX se descarta');
  assert.deepEqual([...Buffer.from(filas.get('resourcepacks/FaithfulX-32x/assets/minecraft/textures/block/stone.png').data)], [1, 2, 3, 4]);
  assert.ok(Buffer.from(filas.get('options.txt').data).toString('utf8').includes('"file/FaithfulX-32x"'), 'options.txt queda con el pack activado');
  assert.equal(r1.activado, true);

  // Segunda instalación: detecta la raíz ya usada y reemplaza el contenido.
  const mcmeta2 = JSON.stringify({ pack: { pack_format: 34, description: 'V2' } });
  const zip2 = zipDesde([{ nombre: 'pack.mcmeta', datos: Buffer.from(mcmeta2), metodo: metodoMcmeta }]);
  const r2 = await instalar(bufferDe(zip2), 'FaithfulX-32x.zip');
  assert.deepEqual(r2.roots, ['resourcepacks/']);
  assert.equal(Buffer.from(fakeIDB.filas('resourcePacks').get('resourcepacks/FaithfulX-32x/pack.mcmeta').data).toString('utf8'), mcmeta2);
});

test('el instalador rechaza ZIP sin pack.mcmeta y bytes que no son ZIP', async () => {
  const zipMalo = zipDesde([{ nombre: 'hola.txt', datos: Buffer.from('x') }]);
  await assert.rejects(instalar(bufferDe(zipMalo), 'malo.zip'), /pack\.mcmeta/);
  await assert.rejects(instalar(new ArrayBuffer(10), 'nada.zip'), /ZIP no válido/);
});

test('con el panel abierto las teclas no llegan al juego pero el texto sí entra en el buscador', () => {
  const boton = buscarPorId(fakeDocGuardado.body, 'iesCraftPacksBtn');
  assert.equal(panelEl.style.display, 'none', 'el panel empieza cerrado');
  boton.listeners.click[0]({ preventDefault() {} });
  assert.equal(panelEl.style.display, 'block', 'el panel se abre');
  assert.equal(fakeDocGuardado.salidasPointerLock, 1, 'al abrir se sale del pointer lock');

  const input = buscarPorTag(panelEl, 'INPUT');
  assert.ok(input, 'hay caja de búsqueda');
  const despachar = (tipo, ev) => {
    for (const h of ventanaHandlers.filter((x) => x.tipo === tipo && x.cap)) h.fn(ev);
  };
  const evLetra = {
    target: input, key: 'a', parado: false, prevenido: false,
    stopPropagation() { this.parado = true; },
    stopImmediatePropagation() { this.parado = true; },
    preventDefault() { this.prevenido = true; },
  };
  despachar('keydown', evLetra);
  assert.equal(evLetra.parado, true, 'la tecla se corta antes de llegar al juego');
  assert.equal(evLetra.prevenido, false, 'sin preventDefault: el carácter sí entra en el input');

  const evEnter = {
    target: input, key: 'Enter', parado: false, prevenido: false,
    stopPropagation() { this.parado = true; },
    stopImmediatePropagation() { this.parado = true; },
    preventDefault() { this.prevenido = true; },
  };
  despachar('keydown', evEnter);
  assert.ok(textosEn(panelEl).some((t) => t.includes('al menos 2 letras')), 'Enter en el buscador lanza la búsqueda (validación con la caja vacía)');

  const evFuera = {
    target: fakeDocGuardado.body, key: 'a', parado: false, prevenido: false,
    stopPropagation() { this.parado = true; },
    stopImmediatePropagation() { this.parado = true; },
    preventDefault() { this.prevenido = true; },
  };
  despachar('keydown', evFuera);
  assert.equal(evFuera.parado, false, 'fuera del panel las teclas siguen llegando al juego');
});

test('la zona de descargas muestra todos los packs descargándose con su porcentaje', async () => {
  cargarPanel();
  const mcmeta = JSON.stringify({ pack: { pack_format: 34, description: 'Prueba' } });
  const zip = zipDesde([
    { nombre: 'pack.mcmeta', datos: Buffer.from(mcmeta), metodo: 0 },
    { nombre: 'assets/x.png', datos: Buffer.from([1, 2, 3]), metodo: 0 },
  ]);
  const bytes = new Uint8Array(zip);
  const total = bytes.length;
  let soltarA; let soltarB;
  const puertaA = new Promise((r) => { soltarA = r; });
  const puertaB = new Promise((r) => { soltarB = r; });
  function respuestaDescarga(trozo1, trozo2, puerta) {
    let paso = 0;
    return {
      ok: true, status: 200,
      headers: { get: (n) => (String(n).toLowerCase() === 'content-length' ? String(total) : null) },
      body: {
        getReader: () => ({
          read() {
            paso++;
            if (paso === 1) return Promise.resolve({ done: false, value: trozo1 });
            if (paso === 2) return puerta.then(() => ({ done: false, value: trozo2 }));
            return Promise.resolve({ done: true, value: undefined });
          },
        }),
      },
    };
  }
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('api.modrinth.com/v2/search')) {
      return { ok: true, status: 200, json: async () => ({ hits: [{ project_id: 'packx', title: 'PackX', downloads: 5, versions: ['26.2'] }] }) };
    }
    if (u.includes('/v2/project/')) {
      return {
        ok: true, status: 200,
        json: async () => ([
          { name: 'PackX A', version_number: '1-a', game_versions: ['26.2'], files: [{ primary: true, filename: 'A.zip', size: total, url: 'https://cdn.example/A.zip' }] },
          { name: 'PackX B', version_number: '1-b', game_versions: ['26.2'], files: [{ primary: true, filename: 'B.zip', size: total, url: 'https://cdn.example/B.zip' }] },
        ]),
      };
    }
    if (u.endsWith('/A.zip')) return respuestaDescarga(bytes.slice(0, Math.floor(total / 4)), bytes.slice(Math.floor(total / 4)), puertaA);
    if (u.endsWith('/B.zip')) return respuestaDescarga(bytes.slice(0, Math.floor(total / 2)), bytes.slice(Math.floor(total / 2)), puertaB);
    throw new Error('fetch inesperado: ' + u);
  };
  try {
    buscarPorTag(panelEl, 'INPUT').value = 'PackX';
    buscarBotonesPorTexto(panelEl, 'Buscar')[0].listeners.click[0]({ preventDefault() {} });
    await vaciarCola();
    buscarBotonesPorTexto(panelEl, 'Versiones')[0].listeners.click[0]({ preventDefault() {} });
    await vaciarCola();
    const botonesInstalar = buscarBotonesPorTexto(panelEl, 'Instalar solo');
    assert.equal(botonesInstalar.length, 2, 'dos versiones instalables');
    botonesInstalar.forEach((b) => b.listeners.click[0]({ preventDefault() {} }));
    await vaciarCola();
    const zona = buscarPorId(panelEl, 'iesCraftDescargas');
    assert.ok(zona, 'zona de descargas creada en el panel');
    const textos = textosEn(zona);
    assert.ok(textos.some((t) => t.includes('25%')), 'la primera descarga va al 25%: ' + textos.join(' | '));
    assert.ok(textos.some((t) => t.includes('50%')), 'la segunda descarga va al 50%: ' + textos.join(' | '));
    assert.ok(textos.some((t) => t.includes('2 descargas en curso')), 'la zona cuenta las descargas en curso');
    assert.equal(globalThis.__iesCraftDescargas.length, 2, 'todas las descargas quedan registradas');
    soltarA(); soltarB();
    await vaciarCola(12);
    const textosFinal = textosEn(buscarPorId(panelEl, 'iesCraftDescargas'));
    assert.equal(textosFinal.filter((t) => t.includes('✓ Instalado')).length, 2, 'las dos descargas quedan instaladas en la zona: ' + textosFinal.join(' | '));
    assert.ok(globalThis.__iesCraftDescargas.every((d) => d.fase === 'hecho'), 'las dos descargas terminan en estado hecho');
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test('el pasador copia mundos de la 1.8.8 a la 26.2 y solo se ve en «Un jugador»', async () => {
  cargarPanel();
  const PREFIJO = '_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_';
  const destino = PREFIJO + 'worlds';
  // Base de la 1.8.8 del centro (ies-craft-worlds) con dos mundos.
  fakeIDB.sembrar('ies-craft-worlds', 'worlds_list.txt', Buffer.from('MiMundo\nOtroMundo\n'));
  fakeIDB.sembrar('ies-craft-worlds', 'MiMundo/level.dat', Buffer.from([10, 20, 30]));
  fakeIDB.sembrar('ies-craft-worlds', 'MiMundo/region/r.0.0.mca', Buffer.from([1, 2, 3, 4]));
  fakeIDB.sembrar('ies-craft-worlds', 'OtroMundo/level.dat', Buffer.from([40, 50]));
  // La 26.2 ya tiene un mundo con la misma carpeta: MiMundo tocara renombrarse.
  fakeIDB.sembrar(destino, 'MiMundo/level.dat', Buffer.from([99]));
  fakeIDB.sembrar(destino, 'worlds_list.txt', Buffer.from('MiMundo\n'));

  const opts = globalThis.eaglercraftXOpts;
  const btnPasador = buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorBtn');
  assert.ok(btnPasador, 'botón del pasador creado');
  opts.screenChanged('TitleScreen', 854, 480, 854, 480, 1);
  assert.equal(btnPasador.style.display, 'none', 'en el menú el pasador no sale');
  opts.screenChanged('SelectWorldScreen', 854, 480, 854, 480, 1);
  assert.equal(btnPasador.style.display, 'block', 'en «Un jugador» el pasador sale');
  opts.screenChanged(null, 854, 480, 854, 480, 1);
  assert.equal(btnPasador.style.display, 'none', 'en partida el pasador se va');
  opts.screenChanged('SelectWorldScreen', 854, 480, 854, 480, 1);

  btnPasador.listeners.click[0]({ preventDefault() {} });
  const panelPasador = buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorPanel');
  assert.ok(panelPasador && panelPasador.style.display === 'block', 'el panel del pasador se abre');
  buscarBotonesPorTexto(panelPasador, 'Buscar mundos en otras versiones')[0].listeners.click[0]({ preventDefault() {} });
  await vaciarCola(10);
  const textosBusqueda = textosEn(panelPasador);
  assert.ok(textosBusqueda.some((t) => t.includes('MiMundo')), 'encuentra MiMundo en la 1.8.8');
  assert.ok(textosBusqueda.some((t) => t.includes('OtroMundo')), 'encuentra OtroMundo en la 1.8.8');
  assert.ok(textosBusqueda.some((t) => t.includes('ies-craft-worlds')), 'dice de qué base viene');

  buscarBotonesPorTexto(panelPasador, 'Pasar los seleccionados a la 26.2')[0].listeners.click[0]({ preventDefault() {} });
  await vaciarCola(20);
  const filas = fakeIDB.filas(destino);
  assert.deepEqual([...Buffer.from(filas.get('MiMundo (2)/level.dat').data)], [10, 20, 30], 'MiMundo se copia renombrado');
  assert.deepEqual([...Buffer.from(filas.get('MiMundo (2)/region/r.0.0.mca').data)], [1, 2, 3, 4], 'la región se copia con el mundo');
  assert.deepEqual([...Buffer.from(filas.get('OtroMundo/level.dat').data)], [40, 50], 'OtroMundo se copia tal cual');
  assert.deepEqual([...Buffer.from(filas.get('MiMundo/level.dat').data)], [99], 'el mundo que ya habia en la 26.2 no se toca');
  const lista = Buffer.from(filas.get('worlds_list.txt').data).toString('utf8');
  assert.ok(lista.includes('MiMundo\n') && lista.includes('MiMundo (2)') && lista.includes('OtroMundo'), 'la lista de mundos se fusiona sin duplicar: ' + JSON.stringify(lista));
  await new Promise((r) => setTimeout(r, 400)); // la descarga automatica del ZIP de cada mundo ya pasada
  await vaciarCola(8);
  assert.ok(textosEn(panelPasador).some((t) => t.includes('✓ Pasados 2 mundo(s)')), 'el panel confirma la copia');
  assert.ok(textosEn(panelPasador).some((t) => t.includes('Su ZIP se ha descargado')), 'el panel confirma la descarga del ZIP');
});

test('el pasador sube un mundo desde un ZIP seleccionado, sin que estuviera guardado', async () => {
  cargarPanel();
  const PREFIJO = '_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_';
  const destino = PREFIJO + 'worlds';
  fakeIDB.sembrar(destino, 'MiMundo/level.dat', Buffer.from([99]));
  fakeIDB.sembrar(destino, 'worlds_list.txt', Buffer.from('MiMundo\n'));

  globalThis.eaglercraftXOpts.screenChanged('SelectWorldScreen', 854, 480, 854, 480, 1);
  const btnPasador = buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorBtn');
  btnPasador.listeners.click[0]({ preventDefault() {} });
  const panelPasador = buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorPanel');
  const inputZip = buscarPorId(panelPasador, 'iesCraftPasadorZip');
  assert.ok(inputZip, 'selector de ZIP en el panel del pasador');

  // ZIP con carpeta de mundo (exportado tal cual) que choca con el que ya hay.
  const zip1 = zipDesde([
    { nombre: 'MiMundo/level.dat', datos: Buffer.from([10, 20, 30]), metodo: 0 },
    { nombre: 'MiMundo/region/r.0.0.mca', datos: Buffer.from([1, 2, 3, 4]), metodo: 0 },
    { nombre: 'worlds_list.txt', datos: Buffer.from('MiMundo\n'), metodo: 0 },
  ]);
  inputZip.files = [{ name: 'MiMundo.zip', arrayBuffer: async () => bufferDe(zip1) }];
  inputZip.listeners.change[0]();
  await vaciarCola(10);
  assert.ok(textosEn(panelPasador).some((t) => t.includes('Mundos en el ZIP seleccionado')), 'el ZIP se analiza y lista el mundo');
  buscarBotonesPorTexto(panelPasador, 'Pasar los seleccionados a la 26.2')[0].listeners.click[0]({ preventDefault() {} });
  await vaciarCola(15);
  let filas = fakeIDB.filas(destino);
  assert.ok(filas.get('MiMundo (2)/level.dat'), 'el mundo del ZIP se copia renombrado: ' + [...filas.keys()].join(','));
  assert.deepEqual([...Buffer.from(filas.get('MiMundo (2)/level.dat').data)], [10, 20, 30]);
  assert.deepEqual([...Buffer.from(filas.get('MiMundo (2)/region/r.0.0.mca').data)], [1, 2, 3, 4]);
  let lista = Buffer.from(filas.get('worlds_list.txt').data).toString('utf8');
  assert.ok(lista.includes('MiMundo (2)'), 'la lista fusiona la linea del ZIP ya renombrada: ' + JSON.stringify(lista));

  // ZIP con level.dat en la raiz: la carpeta sale del nombre del archivo.
  const zip2 = zipDesde([
    { nombre: 'level.dat', datos: Buffer.from([40, 50]), metodo: 0 },
    { nombre: 'region/r.0.0.mca', datos: Buffer.from([5, 6]), metodo: 0 },
  ]);
  inputZip.files = [{ name: 'OtroMundo.zip', arrayBuffer: async () => bufferDe(zip2) }];
  inputZip.listeners.change[0]();
  await vaciarCola(10);
  buscarBotonesPorTexto(panelPasador, 'Pasar los seleccionados a la 26.2')[0].listeners.click[0]({ preventDefault() {} });
  await vaciarCola(15);
  filas = fakeIDB.filas(destino);
  assert.ok(filas.get('OtroMundo/level.dat'), 'level.dat en la raiz usa el nombre del ZIP como carpeta: ' + [...filas.keys()].join(','));
  assert.deepEqual([...Buffer.from(filas.get('OtroMundo/level.dat').data)], [40, 50]);
  assert.deepEqual([...Buffer.from(filas.get('OtroMundo/region/r.0.0.mca').data)], [5, 6]);
  lista = Buffer.from(filas.get('worlds_list.txt').data).toString('utf8');
  assert.ok(lista.includes('OtroMundo'), 'la raiz tambien entra en la lista de mundos');
});

test('al pasar un mundo a la 26.2 tambien se descarga su ZIP al dispositivo', async () => {
  cargarPanel();
  const PREFIJO = '_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_';
  const destino = PREFIJO + 'worlds';
  globalThis.eaglercraftXOpts.screenChanged('SelectWorldScreen', 854, 480, 854, 480, 1);
  buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorBtn').listeners.click[0]({ preventDefault() {} });
  const panelPasador = buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorPanel');
  const inputZip = buscarPorId(panelPasador, 'iesCraftPasadorZip');

  // Captura el Blob que el panel descarga como ZIP.
  let zipCapturado = null;
  const createOriginal = URL.createObjectURL;
  URL.createObjectURL = (blob) => { zipCapturado = blob; return 'blob:fake'; };
  try {
    const zip1 = zipDesde([
      { nombre: 'MiMundo/level.dat', datos: Buffer.from([10, 20, 30]), metodo: 0 },
      { nombre: 'MiMundo/region/r.0.0.mca', datos: Buffer.from([1, 2, 3, 4]), metodo: 0 },
    ]);
    inputZip.files = [{ name: 'MiMundo.zip', arrayBuffer: async () => bufferDe(zip1) }];
    inputZip.listeners.change[0]();
    await vaciarCola(10);
    buscarBotonesPorTexto(panelPasador, 'Pasar los seleccionados a la 26.2')[0].listeners.click[0]({ preventDefault() {} });
    await vaciarCola(15);
    await new Promise((r) => setTimeout(r, 400)); // descarga automatica del ZIP ya pasado
    await vaciarCola(8);
    assert.ok(fakeIDB.filas(destino).get('MiMundo/level.dat'), 'el mundo quedo en la 26.2');
    assert.ok(zipCapturado && zipCapturado.size > 0, 'se genero la descarga del ZIP del mundo');
    const bytesZip = Buffer.from(await zipCapturado.arrayBuffer());
    assert.ok(bytesZip.includes('MiMundo/level.dat'), 'el ZIP descargado trae la carpeta del mundo, listo para volver a pasarlo');
    assert.ok(textosEn(panelPasador).some((t) => t.includes('Su ZIP se ha descargado')), 'el panel confirma la descarga');
    const btnDescarga = buscarBotonesPorTexto(panelPasador, '⬇ Descargar «MiMundo» (.zip)')[0];
    assert.ok(btnDescarga, 'boton manual para re-descargar el ZIP si el navegador bloqueo la automatica');
    btnDescarga.listeners.click[0]({ preventDefault() {} });
    await vaciarCola(10);
    assert.ok(textosEn(panelPasador).some((t) => t.includes('✓ ZIP de «MiMundo» descargado')), 'el boton manual tambien descarga el ZIP');
  } finally {
    URL.createObjectURL = createOriginal;
  }
});

test('un mundo 1.8 del ZIP se convierte a formato moderno al pasar a la 26.2', async () => {
  cargarPanel();
  const PREFIJO = '_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_';
  const destino = PREFIJO + 'worlds';
  globalThis.eaglercraftXOpts.screenChanged('SelectWorldScreen', 854, 480, 854, 480, 1);
  buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorBtn').listeners.click[0]({ preventDefault() {} });
  const panelPasador = buscarPorId(fakeDocGuardado.body, 'iesCraftPasadorPanel');
  const inputZip = buscarPorId(panelPasador, 'iesCraftPasadorZip');

  // NBT minimo para fabricar un mundo 1.8 sintetico (sin DataVersion).
  function tagNombre(n, t) { const nb = Buffer.from(n, 'utf8'); const b = Buffer.alloc(1 + 2 + nb.length); b[0] = t; b.writeUInt16BE(nb.length, 1); nb.copy(b, 3); return b; }
  function nLong(v) { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(v), 0); return b; }
  function nInt(v) { const b = Buffer.alloc(4); b.writeInt32BE(v, 0); return b; }
  function nStr(s) { const sb = Buffer.from(s, 'utf8'); const b = Buffer.alloc(2 + sb.length); b.writeUInt16BE(sb.length, 0); sb.copy(b, 2); return b; }
  function nByteArr(arr) { const b = Buffer.alloc(4 + arr.length); b.writeInt32BE(arr.length, 0); Buffer.from(arr).copy(b, 4); return b; }
  function payloadLista(elem) { const b = Buffer.alloc(5); b[0] = 10; b.writeInt32BE(elem.length, 1); return Buffer.concat([b, ...elem]); }
  function payloadComp(nombre, partes) { return Buffer.concat([...partes, Buffer.from([0])]); }
  function nComp(nombre, partes) { return Buffer.concat([tagNombre(nombre, 10), ...partes, Buffer.from([0])]); }

  const { gzipSync } = zlib;
  const jugador = nComp('Player', []);
  const data = nComp('Data', [
    Buffer.concat([tagNombre('LevelName', 8), nStr('MundoViejo')]),
    Buffer.concat([tagNombre('RandomSeed', 4), nLong(42)]),
    Buffer.concat([tagNombre('SpawnX', 3), nInt(8)]),
    Buffer.concat([tagNombre('SpawnY', 3), nInt(64)]),
    Buffer.concat([tagNombre('SpawnZ', 3), nInt(8)]),
    jugador,
  ]);
  const levelDat18 = gzipSync(Buffer.concat([tagNombre('', 10), data, Buffer.from([0])]));

  // Chunk 1.8: seccion Y=0 con piedra (id 1) en toda la base y hierba (id 2) encima.
  const blocks = new Array(4096).fill(1);
  for (let i = 0; i < 16; i++) blocks[256 + i] = 2; // y=1, primera fila: grass
  const seccion = payloadComp('', [
    Buffer.concat([tagNombre('Y', 1), Buffer.from([0])]),
    Buffer.concat([tagNombre('Blocks', 7), nByteArr(blocks)]),
    Buffer.concat([tagNombre('Data', 7), nByteArr(new Array(2048).fill(0))]),
  ]);
  const level = nComp('Level', [
    Buffer.concat([tagNombre('xPos', 3), nInt(0)]),
    Buffer.concat([tagNombre('zPos', 3), nInt(0)]),
    Buffer.concat([tagNombre('TerrainPopulated', 1), Buffer.from([1])]),
    Buffer.concat([tagNombre('Sections', 9), payloadLista([seccion])]),
  ]);
  const chunkNbt = gzipSync(Buffer.concat([tagNombre('', 10), level, Buffer.from([0])]));
  const mca = Buffer.alloc(8192 + 5 + chunkNbt.length + 4096);
  mca.writeInt32BE((2 << 8) | 1, 0); // offset del sector 2 (cabecera 2 sectores), 1 sector
  mca.writeInt32BE(chunkNbt.length + 1, 8192);
  mca[8196] = 1; // gzip
  chunkNbt.copy(mca, 8197);

  const zip = zipDesde([
    { nombre: 'MundoViejo/level.dat', datos: levelDat18, metodo: 0 },
    { nombre: 'MundoViejo/region/r.0.0.mca', datos: mca, metodo: 0 },
  ]);
  inputZip.files = [{ name: 'MundoViejo.zip', arrayBuffer: async () => bufferDe(zip) }];
  inputZip.listeners.change[0]();
  await vaciarCola(10);
  buscarBotonesPorTexto(panelPasador, 'Pasar los seleccionados a la 26.2')[0].listeners.click[0]({ preventDefault() {} });
  await vaciarCola(20);
  // La conversion usa streams reales: espera hasta que el .mca este en destino.
  for (let intento = 0; intento < 40; intento++) {
    await new Promise((r) => setTimeout(r, 100));
    await vaciarCola(6);
    if (fakeIDB.filas(destino).has('MundoViejo/region/r.0.0.mca')) break;
  }

  const filas = fakeIDB.filas(destino);
  const ld = filas.get('MundoViejo/level.dat');
  assert.ok(ld, 'el mundo 1.8 quedo copiado en la 26.2: ' + [...filas.keys()].join(','));
  const { gunzipSync } = zlib;
  const ldTexto = gunzipSync(Buffer.from(ld.data)).toString('latin1');
  assert.ok(ldTexto.includes('DataVersion'), 'el level.dat convertido lleva DataVersion (ya no es 1.8)');
  assert.ok(ldTexto.includes('WorldGenSettings'), 'el level.dat convertido trae la configuracion moderna');
  const mcaOut = Buffer.from(filas.get('MundoViejo/region/r.0.0.mca').data);
  // Descomprime el primer chunk de la region para inspeccionar su NBT.
  const sector0 = mcaOut.readUInt32BE(0) >> 8;
  const iniChunk = sector0 * 4096;
  const lenChunk = mcaOut.readInt32BE(iniChunk);
  const tipoChunk = mcaOut[iniChunk + 4];
  const crudoChunk = mcaOut.subarray(iniChunk + 5, iniChunk + 4 + lenChunk);
  let chunkTexto;
  if (tipoChunk === 1) chunkTexto = zlib.gunzipSync(crudoChunk).toString('latin1');
  else if (tipoChunk === 2) chunkTexto = zlib.inflateSync(crudoChunk).toString('latin1');
  else chunkTexto = crudoChunk.toString('latin1');
  assert.ok(chunkTexto.includes('block_states'), 'el chunk convertido usa block_states modernos');
  assert.ok(chunkTexto.includes('minecraft:grass_block'), 'el bloque de hierba 1.8 se tradujo a grass_block');
  assert.ok(chunkTexto.includes('minecraft:stone'), 'la piedra 1.8 se tradujo a stone moderno');
});

test('descubre la base real del juego (prefijo PlatformFilesystem) por el pack previo', async () => {
  cargarPanel();
  const prefijo = '_net_lax1dude_eaglercraft_v1_8_internal_PlatformFilesystem_1_8_8_';
  const packsReal = prefijo + 'resourcePacks';
  const worldsReal = prefijo + 'worlds';
  fakeIDB.sembrar(packsReal, 'resourcepacks/OldPack/pack.mcmeta', Buffer.from('{"pack":{}}'));
  fakeIDB.sembrar(worldsReal, 'options.txt', Buffer.from('resourcePacks:["vanilla"]\n'));

  const zip = zipDesde([{ nombre: 'pack.mcmeta', datos: Buffer.from('{"pack":{"description":"Nuevo"}}'), metodo: 0 }]);
  const r = await instalar(bufferDe(zip), 'NewPack.zip');
  assert.equal(r.carpeta, 'NewPack');
  assert.equal(r.bases.length, 1, 'instala solo en la base con precedente');
  assert.equal(r.bases[0].db, packsReal);
  assert.deepEqual(r.bases[0].roots, ['resourcepacks/']);
  assert.ok(fakeIDB.filas(packsReal).has('resourcepacks/NewPack/pack.mcmeta'));
  assert.equal(fakeIDB.filas('resourcePacks').size, 0, 'no se crea ni se usa la base literal equivocada');
  const opciones = Buffer.from(fakeIDB.filas(worldsReal).get('options.txt').data).toString('utf8');
  assert.ok(opciones.includes('"file/NewPack"'), 'el options.txt de la base worlds real queda activado');
  assert.equal(r.activado, true);
});
