const playState = {
  config: null,
  statuses: new Map(),
  selectedId: null,
  variant: 'v188',
  allowJoin: true,
  loadTimer: null,
  toastTimer: null
};

function clientVariants() {
  return Array.isArray(playState.config?.clients) && playState.config.clients.length > 0
    ? playState.config.clients
    : [{ id: 'v188', label: '1.8.8 · IES Craft', version: playState.config?.client?.version || '1.8.8', available: true, path: '/client/', kind: 'portal', stateLabel: 'Tus redes del centro' }];
}

function activeVariant() {
  return clientVariants().find((variant) => variant.id === playState.variant)
    || clientVariants().find((variant) => variant.id === 'v188')
    || clientVariants()[0];
}

function isPortalVariant(variant) {
  return variant?.kind === 'portal' || variant?.id === 'v188' || variant?.id === 'quenq';
}

function renderVariantSwitch() {
  const variants = clientVariants();
  document.querySelectorAll('.client-variant').forEach((button) => {
    const variant = variants.find((item) => item.id === button.dataset.variant);
    button.classList.toggle('active', button.dataset.variant === playState.variant);
    button.classList.toggle('unavailable', Boolean(variant && !variant.available));
  });
  document.querySelectorAll('[data-variant-state]').forEach((state) => {
    const variant = variants.find((item) => item.id === state.dataset.variantState);
    state.textContent = !variant || !variant.available
      ? 'sin instalar'
      : variant.stateLabel || 'menú propio';
  });
}

function renderNetworkInfo() {
  const network = playState.config?.network;
  const box = byId('network-info');
  if (!network || !box) return;
  const lan = network.lanUrls?.[0] || `http://localhost:${network.port || 3000}`;
  byId('network-lan').textContent = `Esta red: ${lan}`;
  byId('network-public').textContent = network.publicIp
    ? `Internet: ${network.publicUrl} (si el puerto ${network.port} está reenviado)`
    : '';
  box.hidden = false;
}

function zeusBridgeAddress() {
  const fromServer = playState.config?.zeusBridgeAddress;
  if (typeof fromServer === 'string' && fromServer) return fromServer;
  const host = !location.hostname || location.hostname === '::1' ? 'localhost' : location.hostname;
  return `ws://${host}:8081`;
}

function renderZeusBridgeInfo() {
  const box = byId('zeus-server-box');
  if (!box) return;
  byId('zeus-bridge-address').textContent = zeusBridgeAddress();
  const varianteZeus = activeVariant().id;
  box.hidden = varianteZeus !== 'v262' && varianteZeus !== 'v263' && varianteZeus !== 'v264';
  const bedrockBox = byId('bedrock-lan-box');
  if (bedrockBox) bedrockBox.hidden = varianteZeus !== 'vbedrock';
}

// Modo sin copyright: la 26.2 no descarga la musica oficial de Mojang/C418
// (audio con copyright). El interruptor de la caja zeus lo guarda en
// localStorage; el cliente lo lee al arrancar (o por ?sincopyright=1).
function sinCopyrightActivo() {
  try { return localStorage.getItem('iesCraftSinCopyright') === '1'; } catch { return false; }
}

async function copyText(text, message) {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    showToast(message);
  } catch {
    showToast(text);
  }
}

function copyZeusAddress() {
  return copyText(zeusBridgeAddress(), 'Dirección 26.2 copiada.');
}

const byId = (id) => document.getElementById(id);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
})[character]);
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#i-${escapeHTML(name)}"/></svg>`;

async function fetchJSON(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function selectedServer() {
  return playState.config?.servers.find((server) => server.id === playState.selectedId) || null;
}

function showToast(message) {
  const toast = byId('toast');
  clearTimeout(playState.toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  playState.toastTimer = setTimeout(() => { toast.hidden = true; }, 2800);
}

function closeSidebar() {
  byId('play-sidebar').classList.remove('open');
  byId('sidebar-scrim').hidden = true;
  byId('play-menu-button').setAttribute('aria-expanded', 'false');
}

function renderServerList() {
  if (!playState.config) return;
  const selected = isPortalVariant(activeVariant()) ? playState.selectedId : null;
  byId('play-server-list').innerHTML = playState.config.servers.map((server) => {
    const status = playState.statuses.get(server.id) || 'checking';
    return `<button class="play-server-button accent-${escapeHTML(server.accent)} ${selected === server.id ? 'active' : ''}" type="button" data-server="${escapeHTML(server.id)}" ${server.enabled ? '' : 'disabled'}>
      <span class="play-server-icon">${icon(server.icon)}</span>
      <span><strong>${escapeHTML(server.name)}</strong><small>${escapeHTML(server.category)}</small></span>
      <span class="status-dot ${escapeHTML(status)}" title="${escapeHTML(status)}"></span>
    </button>`;
  }).join('');
  byId('singleplayer-button').classList.toggle('active', !selected);
}

function updateCurrentServer() {
  const server = selectedServer();
  const variant = activeVariant();
  const status = server ? playState.statuses.get(server.id) || 'checking' : '';
  byId('current-server-name').textContent = server ? server.name : 'Menú principal';
  if (isPortalVariant(variant)) {
    byId('current-server-category').textContent = server ? server.category : `Modo individual · EaglercraftX ${playState.config.client.version}`;
  } else if (variant.id === 'v262' || variant.id === 'v263' || variant.id === 'v264') {
    byId('current-server-category').textContent = `Eaglercraft ${variant.label} (zeus) · menú propio, sin tus redes Paper`;
  } else {
    byId('current-server-category').textContent = `${variant.label} · menú propio, sin tus redes del centro`;
  }
  byId('current-status-dot').className = `status-dot ${status}`;
  byId('current-status-dot').hidden = !server || !isPortalVariant(variant);
  byId('copy-current').hidden = !server || !isPortalVariant(variant);
  document.title = `${server && isPortalVariant(variant) ? server.name : 'Jugar'} — ${playState.config.school.name}`;
}

// Aviso al panel de administración (/admin) del nombre que el jugador se ha
// puesto en el cliente. Se busca en el almacenamiento del navegador (el propio
// y el del iframe del juego, mismo origen) una clave tipo username/nombre con
// un valor con pinta de nombre de jugador. Es solo un aviso: el panel tambien
// lee el nombre del login cuando alguien entra en multijugador por el gateway.
// Si el cliente guarda el nombre en otro sitio, este aviso simplemente no salta.
let beaconNameGuardado = null;

function esNombreAvisable(valor) {
  return typeof valor === 'string'
    && /^[A-Za-z0-9_.\-]{3,24}$/.test(valor)
    && !['steve', 'guest', 'player', 'alex', 'undefined', 'null'].includes(valor.toLowerCase());
}

function buscarNombreEnObjeto(objeto, profundidad) {
  if (!objeto || typeof objeto !== 'object' || profundidad > 3) return null;
  for (const [clave, valor] of Object.entries(objeto)) {
    if (typeof valor === 'string' && /user|nick|name/i.test(clave) && esNombreAvisable(valor)) return valor;
    if (valor && typeof valor === 'object') {
      const encontrado = buscarNombreEnObjeto(valor, profundidad + 1);
      if (encontrado) return encontrado;
    }
  }
  return null;
}

function buscarNombreEnStorage(storage) {
  try {
    const total = Math.min(storage.length, 300);
    for (let i = 0; i < total; i++) {
      const clave = storage.key(i);
      if (!clave) continue;
      const raw = storage.getItem(clave);
      if (!raw || raw.length > 20000) continue;
      if (/user|nick|name|profile/i.test(clave)) {
        if (esNombreAvisable(raw)) return raw;
      }
      if (raw[0] === '{' || raw[0] === '[') {
        try {
          const encontrado = buscarNombreEnObjeto(JSON.parse(raw), 0);
          if (encontrado) return encontrado;
        } catch { /* no era JSON util */ }
      }
    }
  } catch { /* storage no accesible (cross-origin, etc.) */ }
  return null;
}

function avisarNombreDetectado() {
  let nombre = buscarNombreEnStorage(localStorage);
  if (!nombre) {
    const frame = byId('game-frame');
    try {
      if (frame?.contentWindow) nombre = buscarNombreEnStorage(frame.contentWindow.localStorage);
    } catch { /* iframe de otro origen: no se puede leer */ }
  }
  if (!nombre || nombre === beaconNameGuardado) return;
  beaconNameGuardado = nombre;
  fetch('/api/beacon', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: nombre, client: playState.variant || '' }),
    keepalive: true
  }).catch(() => { /* el registro es secundario: nunca molestar al juego */ });
}

// El teclado tiene que ir al juego: si el foco queda en un botón del portal
// (p. ej. el de la red elegida), WASD/Espacio no mueven al jugador.
function focusGameFrame() {
  const frame = byId('game-frame');
  if (!frame) return;
  if (document.activeElement && document.activeElement !== frame) document.activeElement.blur();
  try { frame.focus({ preventScroll: true }); } catch { frame.focus(); }
  try { if (frame.contentWindow) frame.contentWindow.focus(); } catch { /* cross-origen: basta el foco del elemento */ }
}

function loadClient() {
  if (!playState.config) return;
  const variant = activeVariant();
  renderZeusBridgeInfo();
  const server = isPortalVariant(variant) ? selectedServer() : null;
  const shouldJoin = Boolean(server && playState.allowJoin && !playState.config.school.setupMode);
  const params = new URLSearchParams({ join: shouldJoin ? '1' : '0' });
  if (server) params.set('server', server.id);
  if (!isPortalVariant(variant)) params.set('client', variant.id);

  const loading = byId('game-loading');
  clearTimeout(playState.loadTimer);
  loading.hidden = false;
  loading.classList.remove('is-hidden');
  byId('game-error').hidden = true;
  byId('loading-message').textContent = (variant.id === 'v262' || variant.id === 'v263' || variant.id === 'v264')
    ? `Cargando Eaglercraft ${variant.label} (zeus). Es un cliente grande: la primera vez puede tardar. Ojo: no entra en tus redes Paper 1.8.8.`
    : server
      ? `Abriendo el cliente para ${server.name}. ${shouldJoin ? 'La conexión se iniciará automáticamente.' : 'Podrás entrar desde el menú de multijugador.'}`
      : isPortalVariant(variant)
        ? `Cargando EaglercraftX ${playState.config.client.version}. La primera descarga puede tardar unos segundos.`
        : `Cargando ${variant.label}. Es un cliente grande: la primera vez puede tardar. Ojo: no entra en tus redes del centro (usa 1.8.8 o quenq-server).`;

  const frame = byId('game-frame');
  frame.title = (variant.id === 'v262' || variant.id === 'v263' || variant.id === 'v264') ? `Cliente Eaglercraft ${variant.label} (zeus)` : `Cliente ${variant.label}`;
  let rutaCliente = variant.path || `/client/${variant.id}/`;
  if ((variant.id === 'v262' || variant.id === 'v263' || variant.id === 'v264') && sinCopyrightActivo()) {
    rutaCliente += (rutaCliente.includes('?') ? '&' : '?') + 'sincopyright=1';
  }
  if (variant.id === 'vbedrock') {
    // Cronus enciende los efectos solo con ?sound=1 y la música solo si
    // no se pide ?music=0 (su cronus-music.zip va junto a la página).
    const paramsBedrock = new URLSearchParams({ sound: '1' });
    if (sinCopyrightActivo()) paramsBedrock.set('music', '0');
    rutaCliente += (rutaCliente.includes('?') ? '&' : '?') + paramsBedrock.toString();
  }
  frame.src = isPortalVariant(variant) ? `/client/?${params.toString()}` : rutaCliente;
  history.replaceState(null, '', `/play?${params.toString()}`);
  focusGameFrame();
  renderVariantSwitch();
  updateCurrentServer();
  renderServerList();

  playState.loadTimer = setTimeout(() => {
    if (!byId('game-loading').hidden) {
      byId('loading-message').textContent = 'La carga está tardando más de lo habitual. Comprueba tu conexión; no cierres esta pestaña.';
    }
  }, 45000);
}

function selectServer(id) {
  const server = playState.config.servers.find((item) => item.id === id && item.enabled);
  if (!server) return;
  playState.selectedId = id;
  // Las redes del centro son Paper 1.8.8: con un cliente de menu propio no se puede entrar.
  if (!isPortalVariant(activeVariant())) playState.variant = 'v188';
  loadClient();
  closeSidebar();
}

async function refreshStatus() {
  if (!playState.config) return;
  try {
    const data = await fetchJSON('/api/status');
    for (const server of data.servers) playState.statuses.set(server.id, server.status);
  } catch {
    for (const server of playState.config.servers) playState.statuses.set(server.id, 'unknown');
  }
  renderServerList();
  updateCurrentServer();
}

async function copyCurrentAddress() {
  const server = selectedServer();
  if (!server) return;
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(server.publicAddress);
    else {
      const textarea = document.createElement('textarea');
      textarea.value = server.publicAddress;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    showToast('Dirección WSS copiada.');
  } catch {
    showToast(server.publicAddress);
  }
}

async function init() {
  try {
    const params = new URLSearchParams(location.search);
    playState.config = await fetchJSON('/api/config');
    playState.allowJoin = params.get('join') !== '0' && params.get('join') !== 'false';
    const requested = params.get('server');
    playState.selectedId = playState.config.servers.some((server) => server.id === requested && server.enabled) ? requested : null;
    const requestedVariant = params.get('client') || localStorage.getItem('iescraft-client-variant') || 'v188';
    const wanted = clientVariants().find((variant) => variant.id === requestedVariant);
    playState.variant = wanted?.available ? wanted.id : 'v188';
    for (const server of playState.config.servers) playState.statuses.set(server.id, 'checking');
    byId('play-brand').textContent = playState.config.school.name;
    byId('play-version').textContent = playState.config.client.version;
    renderVariantSwitch();
    renderNetworkInfo();
    renderServerList();
    loadClient();
    refreshStatus();
    setInterval(() => {
      if (document.visibilityState === 'visible') avisarNombreDetectado();
    }, 4000);
  } catch (error) {
    console.error(error);
    byId('game-loading').hidden = true;
    byId('game-error').hidden = false;
    byId('game-error-message').textContent = 'No se pudo cargar la configuración del portal. Comprueba que el servicio está activo.';
  }
}

byId('play-server-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-server]');
  if (button) selectServer(button.dataset.server);
});
document.querySelectorAll('.client-variant').forEach((button) => {
  button.addEventListener('click', () => {
    const variant = clientVariants().find((item) => item.id === button.dataset.variant);
    if (!variant) return;
    if (!variant.available) {
      showToast(`${variant.label} sin instalar en el servidor. En su PC: ${variant.installCommand || 'npm run client:update:v262'} y reinicia.`);
      return;
    }
    if (playState.variant === variant.id) return;
    playState.variant = variant.id;
    beaconNameGuardado = null; // al cambiar de cliente, volver a avisar el nombre
    setTimeout(avisarNombreDetectado, 2000);
    try { localStorage.setItem('iescraft-client-variant', variant.id); } catch { /* sin storage */ }
    loadClient();
    closeSidebar();
  });
});
byId('singleplayer-button').addEventListener('click', () => {
  playState.selectedId = null;
  loadClient();
  closeSidebar();
});
byId('copy-current').addEventListener('click', copyCurrentAddress);
byId('copy-zeus-address').addEventListener('click', copyZeusAddress);
// Subir la skin desde la pagina del juego: se lee el PNG elegido en el
// navegador y el portal lo deja en la carpeta del plugin del servidor 26.2;
// dentro del juego se aplica con /skin («Usar mi PNG de la carpeta»).
// Texture packs (Modrinth/CurseForge) + skin por URL sin plugin.
function escaparHtmlPack(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function tamPack(bytes) {
  const n = Number(bytes) || 0;
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}
const VERSION_OBJETIVO_PACKS = '26.2';
let soloCompatiblesPacks = true;
let ultimasVersionesPacks = [];
function listaVersionesJuegoPack(v) {
  const origen = v?.juegoVersiones || v?.versions || v?.gameVersions || v?.game_versions;
  if (!Array.isArray(origen)) return [];
  const salida = [];
  for (const x of origen) {
    const s = String(x || '').trim();
    if (s && !salida.includes(s)) salida.push(s);
  }
  return salida;
}
function esVersionObjetivoPack(version) {
  const s = String(version || '').trim().toLowerCase();
  const o = VERSION_OBJETIVO_PACKS.toLowerCase();
  return s === o || s.startsWith(`${o}.`) || s.startsWith(`${o}-`);
}
function compatible26Pack(v) {
  if (typeof v?.compatible26 === 'boolean') return v.compatible26;
  return listaVersionesJuegoPack(v).some(esVersionObjetivoPack);
}
function textoVersionesJuegoPack(v) {
  const lista = listaVersionesJuegoPack(v);
  if (!lista.length) return 'sin versión del juego';
  const cortos = lista.slice(0, 4).join(', ');
  return lista.length > 4 ? `${cortos} +${lista.length - 4}` : cortos;
}
function metaPackVersion(v) {
  const lista = listaVersionesJuegoPack(v);
  const etiqueta = compatible26Pack(v)
    ? `Compatible con ${VERSION_OBJETIVO_PACKS}`
    : (lista.length ? `No marcada para ${VERSION_OBJETIVO_PACKS}` : 'Sin versión declarada');
  return `${v.tam ? `${tamPack(v.tam)} · ` : ''}Juego: ${textoVersionesJuegoPack(v)} · ${etiqueta}`;
}
function pintarVersionesPacks() {
  const vers = byId('pack-versiones');
  if (!vers) return;
  const ordenadas = ultimasVersionesPacks.slice().sort((a, b) => Number(compatible26Pack(b)) - Number(compatible26Pack(a)));
  const compatibles = ordenadas.filter(compatible26Pack);
  const visibles = soloCompatiblesPacks ? compatibles : ordenadas;
  const aPintar = visibles.slice(0, 25);
  const resumen = soloCompatiblesPacks
    ? `Mostrando ${aPintar.length} de ${ordenadas.length} · compatibles con ${VERSION_OBJETIVO_PACKS}`
    : `Mostrando todas: ${ordenadas.length} (${compatibles.length} compatibles con ${VERSION_OBJETIVO_PACKS})`;
  const toggle = `<button type="button" data-toggle-compat-pack="1">${soloCompatiblesPacks ? 'Ver todas' : `Solo compatibles con ${VERSION_OBJETIVO_PACKS}`}</button>`;
  let html = `<div class="pack-item"><span>${escaparHtmlPack(resumen)}</span>${toggle}</div>`;
  if (!aPintar.length) {
    html += `<span>Ninguna versión está marcada como compatible con ${VERSION_OBJETIVO_PACKS}. Pulsa «Ver todas» para ver el resto.</span>`;
  } else {
    html += aPintar.map((v) => `<div class="pack-item"><span>${escaparHtmlPack(v.nombre)} (${escaparHtmlPack(metaPackVersion(v))})</span><button type="button" data-descargar-pack="${escaparHtmlPack(ultimoPackFuenteId.fuente)}|${escaparHtmlPack(ultimoPackFuenteId.id)}|${escaparHtmlPack(v.versionId)}">Descargar</button></div>`).join('');
  }
  vers.innerHTML = html;
}
let ultimoPackFuenteId = { fuente: '', id: '' };
async function cargarPacksDescargados() {
  const cont = byId('pack-lista');
  if (!cont) return;
  try {
    const res = await fetch('/api/packs/lista');
    const datos = await res.json().catch(() => ({}));
    const packs = Array.isArray(datos.packs) ? datos.packs : [];
    cont.innerHTML = packs.length
      ? packs.map((p) => `<div class="pack-item"><span>${escaparHtmlPack(p.archivo)} (${tamPack(p.bytes)})</span><button type="button" data-copiar-pack="${escaparHtmlPack(location.origin + p.url)}">Copiar dirección</button></div>`).join('')
      : '<span>Aún no hay packs descargados.</span>';
  } catch {
    cont.innerHTML = '<span>No pude leer la lista de packs (portal apagado).</span>';
  }
}
byId('pack-buscar')?.addEventListener('click', async () => {
  const q = byId('pack-q')?.value.trim() || '';
  const fuente = byId('pack-fuente')?.value || 'modrinth';
  const cont = byId('pack-resultados');
  const vers = byId('pack-versiones');
  if (vers) vers.innerHTML = '';
  if (!cont) return;
  if (q.length < 2) { cont.innerHTML = '<span>Escribe al menos 2 letras del nombre.</span>'; return; }
  cont.innerHTML = '<span>Buscando…</span>';
  try {
    const res = await fetch(`/api/packs/buscar?fuente=${encodeURIComponent(fuente)}&q=${encodeURIComponent(q)}`);
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) { cont.innerHTML = `<span>${escaparHtmlPack(datos.error || `Error ${res.status} al buscar.`)}</span>`; return; }
    const lista = Array.isArray(datos.resultados) ? datos.resultados : [];
    cont.innerHTML = lista.length
      ? lista.map((r) => {
          const lj = listaVersionesJuegoPack(r);
          const metaJuego = lj.length ? ` · Juego: ${textoVersionesJuegoPack(r)} · ${compatible26Pack(r) ? `Compatible con ${VERSION_OBJETIVO_PACKS}` : `No marcada para ${VERSION_OBJETIVO_PACKS}`}` : '';
          return `<div class="pack-item"><span>${escaparHtmlPack(r.nombre)} · ${Number(r.descargas || 0).toLocaleString('es-ES')} desc.${escaparHtmlPack(metaJuego)}</span><button type="button" data-ver-pack="${escaparHtmlPack(r.fuente)}|${escaparHtmlPack(r.id)}">Versiones</button></div>`;
        }).join('')
      : '<span>Sin resultados. Prueba otro nombre.</span>';
  } catch {
    cont.innerHTML = '<span>No pude buscar (portal apagado).</span>';
  }
});
byId('pack-resultados')?.addEventListener('click', async (ev) => {
  const boton = ev.target.closest?.('[data-ver-pack]');
  if (!boton) return;
  const [fuente, id] = boton.dataset.verPack.split('|');
  const vers = byId('pack-versiones');
  if (!vers) return;
  vers.innerHTML = '<span>Cargando versiones…</span>';
  try {
    const res = await fetch(`/api/packs/versiones?fuente=${encodeURIComponent(fuente)}&id=${encodeURIComponent(id)}`);
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) { vers.innerHTML = `<span>${escaparHtmlPack(datos.error || `Error ${res.status}.`)}</span>`; return; }
    const lista = Array.isArray(datos.versiones) ? datos.versiones : [];
    ultimoPackFuenteId = { fuente, id };
    ultimasVersionesPacks = lista;
    if (lista.length) pintarVersionesPacks();
    else vers.innerHTML = '<span>Este pack no tiene versiones ZIP.</span>';
  } catch {
    vers.innerHTML = '<span>No pude cargar las versiones.</span>';
  }
});
byId('pack-versiones')?.addEventListener('click', async (ev) => {
  const toggle = ev.target.closest?.('[data-toggle-compat-pack]');
  if (toggle) {
    soloCompatiblesPacks = !soloCompatiblesPacks;
    pintarVersionesPacks();
    return;
  }
  const boton = ev.target.closest?.('[data-descargar-pack]');
  if (!boton) return;
  const [fuente, id, versionId] = boton.dataset.descargarPack.split('|');
  boton.disabled = true;
  const texto = boton.textContent;
  boton.textContent = 'Descargando…';
  try {
    const res = await fetch('/api/packs/descargar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ fuente, id, versionId })
    });
    const datos = await res.json().catch(() => ({}));
    if (res.ok && datos.ok) {
      showToast(`Pack descargado: ${datos.archivo} (${tamPack(datos.bytes)}). Copia su dirección abajo para usarlo en el juego.`);
      await cargarPacksDescargados();
    } else {
      showToast(datos.error || `Error ${res.status} al descargar.`);
    }
  } catch {
    showToast('No pude descargar el pack: revisa que el portal esté encendido.');
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
});
document.addEventListener('click', async (ev) => {
  const boton = ev.target.closest?.('[data-copiar-pack]');
  if (!boton) return;
  const url = boton.dataset.copiarPack;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Dirección del pack copiada.');
  } catch {
    showToast(`Copia esta dirección: ${url}`);
  }
});
byId('skin-enlace-guardar')?.addEventListener('click', async () => {
  const url = byId('skin-enlace-url')?.value.trim() || '';
  const nombre = byId('skin-username')?.value.trim() || '';
  try {
    if (url) localStorage.setItem('iesCraftSkinEnlace', url);
    else localStorage.removeItem('iesCraftSkinEnlace');
  } catch {}
  if (!nombre) { showToast('Escribe también tu nombre del juego en la caja de skin de arriba.'); return; }
  try {
    const res = await fetch('/api/skins/enlace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ nombre, url })
    });
    const datos = await res.json().catch(() => ({}));
    showToast(res.ok ? (url ? 'Tu skin quedó declarada: los demás la verán sin plugin.' : 'Declaración de skin quitada.') : (datos.error || `Error ${res.status}.`));
  } catch {
    showToast('Guardé la URL en este navegador, pero no pude avisar al servidor (portal apagado).');
  }
});
try {
  const enlacePrev = localStorage.getItem('iesCraftSkinEnlace');
  if (enlacePrev && byId('skin-enlace-url')) byId('skin-enlace-url').value = enlacePrev;
} catch {}
const sinCopyrightBoxes = document.querySelectorAll('.sin-copyright-toggle');
for (const sinCopyrightBox of sinCopyrightBoxes) {
  sinCopyrightBox.checked = sinCopyrightActivo();
  sinCopyrightBox.addEventListener('change', () => {
    try {
      if (sinCopyrightBox.checked) localStorage.setItem('iesCraftSinCopyright', '1');
      else localStorage.removeItem('iesCraftSinCopyright');
    } catch {}
    for (const otra of sinCopyrightBoxes) otra.checked = sinCopyrightBox.checked;
    showToast(sinCopyrightBox.checked
      ? 'Modo sin copyright activado: el juego arranca sin la música oficial.'
      : 'Modo sin copyright desactivado: el juego vuelve a cargar la música oficial.');
    const idActivo = activeVariant().id;
    if (idActivo === 'v262' || idActivo === 'v263' || idActivo === 'v264' || idActivo === 'vbedrock') loadClient();
  });
}
cargarPacksDescargados();
byId('skin-upload-button')?.addEventListener('click', async () => {
  const nombreUsuario = byId('skin-username')?.value.trim() || '';
  const file = byId('skin-file')?.files?.[0] || null;
  if (!nombreUsuario) { showToast('Escribe tu nombre del juego.'); return; }
  if (!file) { showToast('Elige primero tu PNG de skin (plantilla 64x64).'); return; }
  if (file.size > 1048576) { showToast('Ese PNG supera 1 MB.'); return; }
  const pngBase64 = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] || '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
  if (!pngBase64) { showToast('No pude leer ese archivo.'); return; }
  try {
    const response = await fetch('/api/skins/subir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ nombreUsuario, pngBase64 })
    });
    const data = await response.json().catch(() => ({}));
    showToast(response.ok ? (data.mensaje || 'Skin subida al servidor.') : (data.error || `Error ${response.status} al subir.`) );
  } catch {
    showToast('No pude subir la skin: revisa que el portal de este PC esté encendido.');
  }
});
byId('retry-button').addEventListener('click', () => playState.config ? loadClient() : init());
byId('help-button').addEventListener('click', () => byId('help-dialog').showModal());
byId('fullscreen-button').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      const target = byId('game-frame');
      if (target.requestFullscreen) await target.requestFullscreen();
      else await byId('game-stage').requestFullscreen();
    }
  } catch {
    showToast('El navegador no permite pantalla completa aquí. Prueba a abrir el cliente en una pestaña nueva.');
  }
});
byId('play-menu-button').addEventListener('click', () => {
  const open = !byId('play-sidebar').classList.contains('open');
  byId('play-sidebar').classList.toggle('open', open);
  byId('sidebar-scrim').hidden = !open;
  byId('play-menu-button').setAttribute('aria-expanded', String(open));
});
byId('sidebar-scrim').addEventListener('click', closeSidebar);
// Al salir de pantalla completa con Esc, el navegador devuelve el foco al
// botón del portal y WASD/Espacio dejan de llegar al juego («no me puedo
// mover»). Devolver el foco al iframe al entrar y al salir. El segundo
// intento a los 350 ms cubre el foco que el navegador restaura tarde.
let wasFullscreen = false;
function handleFullscreenChange() {
  const inFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  if (inFullscreen) {
    wasFullscreen = true;
    focusGameFrame();
    return;
  }
  if (!wasFullscreen) return;
  wasFullscreen = false;
  setTimeout(focusGameFrame, 50);
  setTimeout(focusGameFrame, 350);
}
document.addEventListener('fullscreenchange', handleFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
byId('game-stage').addEventListener('pointerdown', focusGameFrame);
byId('game-frame').addEventListener('load', () => {
  focusGameFrame();
  clearTimeout(playState.loadTimer);
  const loading = byId('game-loading');
  loading.classList.add('is-hidden');
  setTimeout(() => { loading.hidden = true; }, 350);
});

init();
setInterval(() => {
  if (document.visibilityState === 'visible') refreshStatus();
}, 30000);
