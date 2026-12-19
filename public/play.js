const playState = {
  config: null,
  statuses: new Map(),
  selectedId: null,
  allowJoin: true,
  loadTimer: null,
  toastTimer: null
};

const byId = (id) => document.getElementById(id);
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
})[character]);
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${escapeHTML(name)}"/></svg>`;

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
  byId('play-server-list').innerHTML = playState.config.servers.map((server) => {
    const status = playState.statuses.get(server.id) || 'checking';
    return `<button class="play-server-button accent-${escapeHTML(server.accent)} ${playState.selectedId === server.id ? 'active' : ''}" type="button" data-server="${escapeHTML(server.id)}" ${server.enabled ? '' : 'disabled'}>
      <span class="play-server-icon">${icon(server.icon)}</span>
      <span><strong>${escapeHTML(server.name)}</strong><small>${escapeHTML(server.category)}</small></span>
      <span class="status-dot ${escapeHTML(status)}" title="${escapeHTML(status)}"></span>
    </button>`;
  }).join('');
  byId('singleplayer-button').classList.toggle('active', !playState.selectedId);
}

function updateCurrentServer() {
  const server = selectedServer();
  const status = server ? playState.statuses.get(server.id) || 'checking' : '';
  byId('current-server-name').textContent = server ? server.name : 'Menú principal';
  byId('current-server-category').textContent = server ? server.category : `Modo individual · EaglercraftX ${playState.config.client.version}`;
  byId('current-status-dot').className = `status-dot ${status}`;
  byId('current-status-dot').hidden = !server;
  byId('copy-current').hidden = !server;
  document.title = `${server ? server.name : 'Jugar'} — ${playState.config.school.name}`;
}

function loadClient() {
  if (!playState.config) return;
  const server = selectedServer();
  const shouldJoin = Boolean(server && playState.allowJoin && !playState.config.school.setupMode);
  const params = new URLSearchParams({ join: shouldJoin ? '1' : '0' });
  if (server) params.set('server', server.id);

  const loading = byId('game-loading');
  clearTimeout(playState.loadTimer);
  loading.hidden = false;
  loading.classList.remove('is-hidden');
  byId('game-error').hidden = true;
  byId('loading-message').textContent = server
    ? `Abriendo el cliente para ${server.name}. ${shouldJoin ? 'La conexión se iniciará automáticamente.' : 'Podrás entrar desde el menú de multijugador.'}`
    : `Cargando EaglercraftX ${playState.config.client.version}. La primera descarga puede tardar unos segundos.`;

  const query = params.toString();
  byId('game-frame').src = `/client/?${query}`;
  const publicQuery = new URLSearchParams(params);
  history.replaceState(null, '', `/play?${publicQuery.toString()}`);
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
    for (const server of playState.config.servers) playState.statuses.set(server.id, 'checking');
    byId('play-brand').textContent = playState.config.school.name;
    byId('play-version').textContent = playState.config.client.version;
    renderServerList();
    loadClient();
    refreshStatus();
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
byId('singleplayer-button').addEventListener('click', () => {
  playState.selectedId = null;
  loadClient();
  closeSidebar();
});
byId('copy-current').addEventListener('click', copyCurrentAddress);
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
byId('game-frame').addEventListener('load', () => {
  clearTimeout(playState.loadTimer);
  const loading = byId('game-loading');
  loading.classList.add('is-hidden');
  setTimeout(() => { loading.hidden = true; }, 350);
});

init();
setInterval(() => {
  if (document.visibilityState === 'visible') refreshStatus();
}, 30000);
