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
  wasm: 'Recomendado para Chromebooks y ordenadores modernos.',
  js: 'Compatible con equipos antiguos. Puede tener menos FPS.',
};

function getMode() {
  return localStorage.getItem('quenq-mode') === 'js' ? 'js' : 'wasm';
}

/** Ruta del cliente ORIGINAL según el modo elegido (igual que en Quenq). */
function clientSrcForMode(mode, variants) {
  if (variants?.wasm && mode === 'wasm') return '/client/wasm/';
  if (variants?.js && mode === 'js') return '/client/js/';
  if (variants?.wasm) return '/client/wasm/';
  if (variants?.js) return '/client/js/';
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
  if (text) text.textContent = `Modo ${mode === 'wasm' ? 'WASM-GC (alto rendimiento)' : 'JS (compatibilidad)'} · ${MODE_HINTS[mode]}`;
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

  function applyClientMode() {
    if (!clientInstalled) return;
    const frame = $('#clientFrame');
    if (!frame) return;
    const src = clientSrcForMode(getMode(), clientVariants);
    if (frame.src !== new URL(src, window.location.href).href) frame.src = src;
  }

  setMode(getMode());
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setMode(tab.dataset.mode);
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
    // Cliente ORIGINAL de EaglercraftX: /client/wasm/ o /client/js/ según la pestaña.
    frame.src = clientSrcForMode(getMode(), clientVariants);
    try { localStorage.setItem('quenq-client-mode', getMode()); } catch { /* sin almacenamiento */ }
  } else {
    $('#clientBanner').hidden = false;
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
