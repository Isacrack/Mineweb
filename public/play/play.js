import { startDemo } from './demo.js';

// PWA instalada en el móvil: cachea el shell para abrir la demo offline.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sin SW el juego sigue funcionando */ });
  });
}

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(window.location.search);

const MODE_HINTS = {
  wasm: 'la versión rápida, para PCs modernos con Chrome. Si se queda en blanco, prueba la JS.',
  js: 'la versión compatible: funciona en casi todo (móvil incluido), aunque puede ir más lenta.',
  v262: 'el Eaglercraft 26.2 (zeus): se juega en solitario en el navegador; no entra en los mundos Paper de este portal (Lobby/Supervivencia/Creativa son para el cliente 1.8.8).',
};

const MODE_LABELS = { wasm: 'WASM-GC', js: 'JS', v262: '26.2' };

function getMode() {
  const stored = localStorage.getItem('quenq-mode');
  return stored === 'js' || stored === 'v262' ? stored : 'wasm';
}

/**
 * ¿Soporta este navegador/WebView WASM-GC (lo necesita la build wasm de
 * EaglercraftX)? Truco clásico: validar un módulo mínimo con un tipo struct.
 * En móviles con WebView antiguo suele dar false → mejor la variante JS.
 */
let wasmGcSupported = null;
function supportsWasmGc() {
  if (wasmGcSupported === null) {
    try {
      const bytes = new Uint8Array([
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // \0asm, versión 1
        0x01, 0x05, 0x01, 0x5f, 0x01, 0x7d, 0x01,       // sección de tipos: (type (struct (field i32 mut)))
      ]);
      wasmGcSupported = typeof WebAssembly !== 'undefined' && WebAssembly.validate(bytes);
    } catch {
      wasmGcSupported = false;
    }
  }
  return wasmGcSupported;
}

/**
 * Modo realmente usable según lo instalado y lo que el navegador aguanta.
 * Si el usuario quiere WASM-GC pero su WebView no lo soporta y hay JS, se
 * usa JS sin pisar su preferencia guardada (puede volver con la pestaña).
 */
function resolveEffectiveMode(variants, desired = getMode()) {
  if (desired === 'wasm' && variants?.wasm && !supportsWasmGc() && variants?.js) return 'js';
  return desired;
}

/** Ruta del cliente ORIGINAL según el modo elegido (igual que en Quenq). */
function clientSrcForMode(mode, variants) {
  if (variants?.[mode]) return `/client/${mode}/`;
  if (variants?.wasm) return '/client/wasm/';
  if (variants?.js) return '/client/js/';
  if (variants?.v262) return '/client/v262/';
  return '/client/';
}
function setMode(mode, { store = true } = {}) {
  if (store) localStorage.setItem('quenq-mode', mode);
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  const text = $('#countdownText');
  if (text) text.textContent = `Modo ${MODE_LABELS[mode] ?? mode} · ${MODE_HINTS[mode] ?? ''}`;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function buildPlayUrl(serverId) {
  const url = new URL(window.location.href);
  url.searchParams.set('server', serverId);
  return url.toString();
}

async function init() {
  let clientVariants = null;
  let clientInstalled = false;
  let activeMode = getMode();

  function applyClientMode() {
    if (!clientInstalled) return;
    const frame = $('#clientFrame');
    if (!frame) return;
    const src = clientSrcForMode(activeMode, clientVariants);
    if (frame.src !== new URL(src, window.location.href).href) frame.src = src;
  }

  setMode(activeMode);
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeMode = tab.dataset.mode;
      setMode(activeMode);
      applyClientMode();
    });
  });

  $('#fullscreenBtn')?.addEventListener('click', async () => {
    const stage = $('#stage');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch { /* requiere gesto del usuario; ya estamos en un clic */ }
  });

  $('#shareBtn')?.addEventListener('click', async () => {
    const btn = $('#shareBtn');
    try {
      await navigator.clipboard.writeText(window.location.href);
      btn.textContent = '¡Enlace copiado!';
    } catch {
      btn.textContent = 'Copia la URL';
    }
    setTimeout(() => { btn.textContent = 'Compartir'; }, 2000);
  });

  // Cuenta atrás estilo lanzador: 5…4…3… y se abre el juego (o se puede saltar).
  const overlay = $('#countdownOverlay');
  const big = $('#bigCountdown');
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    overlay.hidden = true;
  };
  $('#skipBtn')?.addEventListener('click', finish);

  let config = null;
  let status = null;
  try { config = await fetchJson('/api/config'); } catch { /* demo igualmente */ }
  try { status = await fetchJson('/api/status'); } catch { /* demo igualmente */ }

  const servers = config?.servers ?? [];
  const select = $('#serverSelect');
  let chosenId = params.get('server');
  if (select) {
    select.innerHTML = '';
    for (const server of servers) {
      const option = document.createElement('option');
      option.value = server.id;
      option.textContent = server.name;
      select.appendChild(option);
    }
    if (!chosenId || !servers.some((s) => s.id === chosenId)) chosenId = servers[0]?.id ?? null;
    if (chosenId) select.value = chosenId;
    select.addEventListener('change', (event) => {
      history.replaceState(null, '', buildPlayUrl(event.target.value));
      updateConnectionInfo(event.target.value);
    });
  }

  clientInstalled = Boolean(config?.clientInstalled);
  clientVariants = config?.clientVariants ?? null;
  if (config?.setupMode) $('#setupBanner').hidden = false;

  if (clientInstalled) {
    const frame = $('#clientFrame');
    const canvas = $('#demoCanvas');
    canvas.hidden = true;
    $('#demoTools').hidden = true;
    $('#touchControls').hidden = true;
    frame.hidden = false;
    // Cliente ORIGINAL de EaglercraftX: /client/<variante>/ según la pestaña.
    // Sin preferencias guardadas en ESTE navegador, manda la del servidor (la
    // que eligió quien arrancó el portal, p. ej. el menú de INICIAR-WINDOWS.bat).
    if (!localStorage.getItem('quenq-mode') && MODE_LABELS[config?.preferredMode]) {
      activeMode = config.preferredMode;
      setMode(activeMode, { store: false });
    }
    // En un móvil/WebView sin WASM-GC se baja solo a la variante JS si está instalada.
    activeMode = resolveEffectiveMode(clientVariants, activeMode);
    if (activeMode !== getMode()) setMode(activeMode, { store: false });
    frame.src = clientSrcForMode(activeMode, clientVariants);
    try { localStorage.setItem('quenq-client-mode', activeMode); } catch { /* sin almacenamiento */ }
  } else {
    const banner = $('#clientBanner');
    banner.hidden = false;
    if (config?.phoneHosted) {
      // Portal servido desde el propio teléfono (APK/Termux): ahí nunca hay
      // cliente original; el aviso tiene que decirlo, no pedir un npm en el móvil.
      banner.innerHTML = 'Servidor en este móvil: aquí solo funciona la <strong>demo 2D</strong> ' +
        '(el cliente original de EaglercraftX no va dentro de la APK). Para jugarlo multijugador abre en este ' +
        'móvil la dirección del PC/VPS (<code>IP-del-PC:3000/play</code>): en el menú de la APK, ' +
        '«Cambiar servidor» apunta a ese PC, donde sí está instalado el cliente y arrancados los backends Paper.';
    }
    const info = $('#demoInfo');
    startDemo($('#demoCanvas'), {
      onInfo: (text) => { if (info) info.textContent = text; },
    });
  }

  function updateConnectionInfo(serverId) {
    const el = $('#connectionInfo');
    if (!el) return;
    const server = servers.find((s) => s.id === serverId);
    const st = (status?.servers ?? []).find((s) => s.id === serverId);
    if (!server) {
      el.textContent = 'Sin servidor configurado: solo demo local.';
      return;
    }
    const state = st?.online ? 'en línea' : 'sin respuesta (backend apagado o en instalación)';
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const gatewayUrl = `${scheme}://${window.location.host}${server.publicPath}`;
    el.textContent = `Servidor ${server.name}: estado: ${state}. ` +
      (clientInstalled
        ? `En el cliente original (Multijugador → Añadir servidor) pega: ${gatewayUrl}`
        : `Con el cliente completo, el multijugador usa ${gatewayUrl} a través del gateway del portal.`);
  }
  updateConnectionInfo(chosenId);

  const pill = $('#globalStatus');
  if (pill && status) {
    const onlineCount = (status.servers ?? []).filter((s) => s.online).length;
    if (config?.setupMode) {
      pill.textContent = 'Modo instalación';
      pill.className = 'status-pill is-warn';
    } else if (onlineCount > 0) {
      pill.textContent = `${onlineCount} servidor(es) en línea`;
      pill.className = 'status-pill is-ok';
    } else {
      pill.textContent = 'Backends sin respuesta · demo disponible';
      pill.className = 'status-pill is-warn';
    }
  }

  // Cuenta atrás visible (el juego ya está cargando debajo).
  let n = 5;
  const timer = setInterval(() => {
    n -= 1;
    if (n <= 0) {
      clearInterval(timer);
      finish();
      return;
    }
    if (big) big.textContent = String(n);
  }, 1000);
}

init().catch((error) => {
  console.error(error);
  // Fallback: la demo debe abrirse aunque falle la API.
  try {
    startDemo($('#demoCanvas'), {});
    const overlay = $('#countdownOverlay');
    if (overlay) overlay.hidden = true;
  } catch { /* sin canvas, nada que hacer */ }
});
