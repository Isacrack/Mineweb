const state = {
  config: null,
  statuses: new Map(),
  toastTimer: null
};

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

function statusLabel(status) {
  return ({
    reachable: 'Gateway disponible',
    offline: 'Sin conexión',
    disabled: 'Desactivado',
    unconfigured: 'Sin configurar',
    unknown: 'No se pudo comprobar',
    checking: 'Comprobando…'
  })[status] || 'Comprobando…';
}

function playHref(server) {
  const params = new URLSearchParams({ server: server.id });
  if (state.config.school.setupMode) params.set('join', '0');
  return `/play?${params.toString()}`;
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = value;
}

function applyConfig() {
  const { school, client, servers } = state.config;
  document.title = `${school.name} — ${school.tagline}`;
  setText('brand-name', school.name);
  setText('footer-brand', school.name);
  setText('hero-course', school.course || 'Red educativa');
  setText('hero-announcement', school.announcement || school.tagline);
  setText('hero-server-count', servers.filter((server) => server.enabled).length);
  setText('quick-version', `EaglercraftX ${client.version}`);
  byId('setup-banner').hidden = !school.setupMode;

  const network = state.config.network;
  if (network) {
    const lan = network.lanUrls?.[0] || `http://localhost:${network.port || 3000}`;
    setText('network-info', network.publicIp
      ? `Dirección del portal — Esta red: ${lan} · Internet: ${network.publicUrl} (si el puerto ${network.port} está reenviado en el router)`
      : `Dirección del portal — Esta red: ${lan} · IP pública: no detectada`);
  }

  const contact = byId('contact-link');
  if (school.contactEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(school.contactEmail)) {
    contact.href = `mailto:${school.contactEmail}`;
    contact.hidden = false;
  }

  for (const server of servers) state.statuses.set(server.id, 'checking');
  renderServers();
  renderStatusList();
}

function renderServers() {
  if (!state.config) return;
  const setupMode = state.config.school.setupMode;
  byId('servers-grid').innerHTML = state.config.servers.map((server) => {
    const status = state.statuses.get(server.id) || 'checking';
    const action = !server.enabled ? 'Desactivado' : setupMode ? 'Abrir cliente' : 'Conectar';
    const mainAction = server.enabled
      ? `<a class="button button-dark" href="${escapeHTML(playHref(server))}">${icon('play')}${escapeHTML(action)}</a>`
      : `<button class="button button-dark" type="button" disabled>${escapeHTML(action)}</button>`;
    return `
      <article class="server-card accent-${escapeHTML(server.accent)}">
        <div class="server-card-top">
          <span class="server-icon">${icon(server.icon)}</span>
          <span class="server-category">${escapeHTML(server.category)}</span>
        </div>
        <h3>${escapeHTML(server.name)}</h3>
        <p>${escapeHTML(server.shortDescription)}</p>
        <div class="server-meta">
          <span class="status-badge ${escapeHTML(status)}">${escapeHTML(statusLabel(status))}</span>
          <span class="server-capacity">${icon('users')}Hasta ${Number(server.capacity)} plazas</span>
        </div>
        <div class="server-actions">
          ${mainAction}
          <button class="icon-button" type="button" data-copy="${escapeHTML(server.id)}" aria-label="Copiar dirección de ${escapeHTML(server.name)}" title="Copiar dirección">${icon('copy')}</button>
          <button class="button button-ghost details-button" type="button" data-details="${escapeHTML(server.id)}" aria-label="Ver detalles de ${escapeHTML(server.name)}" title="Ver detalles">${icon('info')}</button>
        </div>
      </article>`;
  }).join('');
}

function renderStatusList() {
  if (!state.config) return;
  const rows = state.config.servers.map((server) => {
    const status = state.statuses.get(server.id) || 'checking';
    const latency = state.latencies?.get(server.id);
    const detail = status === 'reachable' && latency ? `${server.category} · ${latency} ms` : server.category;
    return `<div class="status-row">${icon('server')}<div><strong>${escapeHTML(server.name)}</strong><small>${escapeHTML(detail)}</small></div><span class="${escapeHTML(status)}">${escapeHTML(statusLabel(status).toUpperCase())}</span></div>`;
  }).join('');
  byId('status-list').innerHTML = `
    <div class="status-row">${icon('globe')}<div><strong>Portal y cliente local</strong><small>HTTP · archivos autocontenidos</small></div><span class="reachable">OPERATIVO</span></div>
    ${rows}`;
}

async function refreshStatus() {
  if (!state.config) return;
  const button = byId('refresh-status');
  button.classList.add('loading');
  button.disabled = true;
  try {
    const data = await fetchJSON('/api/status');
    state.latencies = new Map();
    for (const server of data.servers) {
      state.statuses.set(server.id, server.status);
      if (server.latencyMs) state.latencies.set(server.id, server.latencyMs);
    }
    const time = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(data.checkedAt));
    setText('status-updated', `Última comprobación: ${time} · Solo se verifica el alcance del gateway, no los jugadores conectados.`);
  } catch {
    for (const server of state.config.servers) state.statuses.set(server.id, 'unknown');
    setText('status-updated', 'No se pudo consultar el monitor. Reintenta en unos segundos.');
  } finally {
    renderServers();
    renderStatusList();
    button.classList.remove('loading');
    button.disabled = false;
  }
}

function showToast(message) {
  const toast = byId('toast');
  clearTimeout(state.toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  state.toastTimer = setTimeout(() => { toast.hidden = true; }, 2800);
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('No se pudo copiar');
}

async function copyServerAddress(id) {
  const server = state.config?.servers.find((item) => item.id === id);
  if (!server) return;
  try {
    await copyText(server.publicAddress);
    showToast(`Dirección de ${server.name} copiada.`);
  } catch {
    showToast('No se pudo copiar. Selecciona la dirección desde los detalles.');
    openDetails(id);
  }
}

function openDetails(id) {
  const server = state.config?.servers.find((item) => item.id === id);
  if (!server) return;
  const status = state.statuses.get(id) || 'checking';
  const action = server.enabled
    ? `<a class="button button-dark" href="${escapeHTML(playHref(server))}">${icon('play')}${state.config.school.setupMode ? 'Abrir cliente' : 'Conectar'}</a>`
    : '<button class="button button-dark" disabled>Desactivado</button>';
  byId('dialog-content').innerHTML = `
    <div class="dialog-inner">
      <form method="dialog"><button class="icon-button dialog-close" aria-label="Cerrar">${icon('close')}</button></form>
      <span class="dialog-server-icon">${icon(server.icon)}</span>
      <h2 id="dialog-title">${escapeHTML(server.name)}</h2>
      <span class="dialog-category">${escapeHTML(server.category)} · ${escapeHTML(statusLabel(status))}</span>
      <p class="dialog-description">${escapeHTML(server.description)}</p>
      <div class="dialog-address"><span>DIRECCIÓN WEBSOCKET</span><code>${escapeHTML(server.publicAddress)}</code></div>
      <ul class="dialog-rules">${server.rules.map((rule) => `<li>${icon('check')}<span>${escapeHTML(rule)}</span></li>`).join('')}</ul>
      <div class="dialog-actions">${action}<button class="button button-outline" type="button" data-copy="${escapeHTML(server.id)}">${icon('copy')}Copiar dirección</button></div>
    </div>`;
  const dialog = byId('server-dialog');
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function renderConfigError() {
  byId('servers-grid').innerHTML = '<div class="status-card config-error"><div><h2>No se pudo cargar la configuración</h2><p>Comprueba que el servidor Node está activo y vuelve a intentarlo.</p><button class="button button-dark" id="retry-config" type="button">Reintentar</button></div></div>';
  byId('retry-config').addEventListener('click', init);
  byId('status-list').innerHTML = '<div class="status-loading">Monitor no disponible.</div>';
}

async function init() {
  try {
    state.config = await fetchJSON('/api/config');
    applyConfig();
    await refreshStatus();
  } catch (error) {
    console.error(error);
    renderConfigError();
  }
}

byId('refresh-status').addEventListener('click', refreshStatus);
byId('dismiss-setup').addEventListener('click', () => { byId('setup-banner').hidden = true; });
byId('menu-button').addEventListener('click', () => {
  const nav = byId('mobile-nav');
  const open = nav.hidden;
  nav.hidden = !open;
  byId('menu-button').setAttribute('aria-expanded', String(open));
});
byId('mobile-nav').addEventListener('click', (event) => {
  if (event.target.closest('a')) {
    byId('mobile-nav').hidden = true;
    byId('menu-button').setAttribute('aria-expanded', 'false');
  }
});

document.addEventListener('click', (event) => {
  const copyButton = event.target.closest('[data-copy]');
  if (copyButton) copyServerAddress(copyButton.dataset.copy);
  const detailsButton = event.target.closest('[data-details]');
  if (detailsButton) openDetails(detailsButton.dataset.details);
});

byId('server-dialog').addEventListener('click', (event) => {
  if (event.target === byId('server-dialog')) byId('server-dialog').close();
});

const observedSections = document.querySelectorAll('main section[id]');
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      document.querySelectorAll('.desktop-nav a').forEach((link) => {
        link.classList.toggle('active', link.getAttribute('href') === `#${entry.target.id}`);
      });
    }
  }, { rootMargin: '-20% 0px -65% 0px' });
  observedSections.forEach((section) => observer.observe(section));
}

init();
setInterval(() => {
  if (document.visibilityState === 'visible') refreshStatus();
}, 30000);
