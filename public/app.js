const $ = (sel) => document.querySelector(sel);

const MODE_HINTS = {
  wasm: 'Recomendado para Chromebooks y ordenadores modernos.',
  js: 'Compatible con equipos antiguos. Puede tener menos FPS.',
};

function getMode() {
  return localStorage.getItem('quenq-mode') === 'js' ? 'js' : 'wasm';
}

function setMode(mode) {
  localStorage.setItem('quenq-mode', mode);
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  const hint = $('#modeHint');
  if (hint) hint.textContent = MODE_HINTS[mode] ?? MODE_HINTS.wasm;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.json();
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderServers(publicConfig, status) {
  const select = $('#serverSelect');
  const grid = $('#serverGrid');
  const nameById = new Map((publicConfig?.servers ?? []).map((s) => [s.id, s]));
  const statusById = new Map((status?.servers ?? []).map((s) => [s.id, s]));

  if (select) {
    const current = select.value;
    select.innerHTML = '';
    for (const server of publicConfig?.servers ?? []) {
      const option = document.createElement('option');
      option.value = server.id;
      option.textContent = server.name;
      select.appendChild(option);
    }
    if (current && nameById.has(current)) select.value = current;
  }

  if (grid) {
    grid.innerHTML = '';
    for (const server of publicConfig?.servers ?? []) {
      const st = statusById.get(server.id);
      const online = Boolean(st?.online);
      const card = document.createElement('article');
      card.className = 'card';
      card.innerHTML = `
        <div class="server-top">
          <h3>${escapeHtml(server.name)}</h3>
          <span class="dot ${online ? 'is-online' : ''}" title="${online ? 'En línea' : 'Sin conexión'}"></span>
        </div>
        <p class="muted">${escapeHtml(server.description)}</p>
        <p>
          <span class="badge">${escapeHtml(server.gamemode || '—')}</span>
          <span class="badge">${online ? `En línea${st?.latencyMs != null ? ` · ${st.latencyMs} ms` : ''}` : 'Sin conexión'}</span>
          ${publicConfig.setupMode ? '<span class="badge badge-setup">Modo instalación</span>' : ''}
        </p>
        <div class="capacity-bar" aria-hidden="true"><div class="capacity-fill" style="width:${online ? '35' : '0'}%"></div></div>
        <p class="tiny">Capacidad configurada: ${escapeHtml(server.capacity)} jugadores (valor del servidor, no una medición en vivo).</p>
        <a class="btn btn-primary" href="/play?server=${encodeURIComponent(server.id)}">Jugar aquí</a>`;
      grid.appendChild(card);
    }
    if ((publicConfig?.servers ?? []).length === 0) {
      grid.innerHTML = '<p class="muted">No hay servidores configurados.</p>';
    }
  }

  const pill = $('#globalStatus');
  if (pill && status) {
    const onlineCount = (status.servers ?? []).filter((s) => s.online).length;
    if (publicConfig?.setupMode) {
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
  return nameById;
}

async function refreshStatus(publicConfig) {
  try {
    const status = await fetchJson('/api/status');
    renderServers(publicConfig, status);
  } catch {
    renderServers(publicConfig, null);
  }
}

function startCountdown() {
  const el = $('#countdown');
  const status = $('#launchStatus');
  if (!el) return;
  let n = 5;
  const timer = setInterval(() => {
    n -= 1;
    if (n <= 0) {
      clearInterval(timer);
      el.textContent = '¡listo!';
      if (status) status.innerHTML = 'Pulsa <strong>Jugar</strong> cuando quieras.';
      return;
    }
    el.textContent = String(n);
  }, 1000);
}

async function init() {
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => setMode(tab.dataset.mode));
  });
  setMode(getMode());
  startCountdown();

  $('#fullscreenBtn')?.addEventListener('click', async () => {
    const card = $('#launcherCard');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await card.requestFullscreen();
    } catch { /* el navegador puede bloquearlo sin gesto; lo intentamos en el clic */ }
  });

  $('#shareBtn')?.addEventListener('click', async () => {
    const btn = $('#shareBtn');
    try {
      await navigator.clipboard.writeText(window.location.href);
      btn.textContent = '¡Enlace copiado!';
    } catch {
      btn.textContent = 'Copia la URL de la barra';
    }
    setTimeout(() => { btn.textContent = 'Compartir'; }, 2000);
  });

  $('#serverSelect')?.addEventListener('change', (event) => {
    const playBtn = $('#playBtn');
    const heroBtn = $('#heroPlayBtn');
    const url = `/play?server=${encodeURIComponent(event.target.value)}`;
    if (playBtn) playBtn.href = url;
    if (heroBtn) heroBtn.href = url;
  });

  let publicConfig = null;
  try {
    publicConfig = await fetchJson('/api/config');
  } catch {
    publicConfig = null;
  }
  if (publicConfig) {
    if (publicConfig.site?.name) {
      document.title = `${publicConfig.site.name} — ${publicConfig.site.tagline || 'Minecraft en el navegador'}`;
      const nameEl = $('#siteName'); if (nameEl) nameEl.textContent = publicConfig.site.name;
      const tagEl = $('#siteTagline'); if (tagEl) tagEl.textContent = publicConfig.site.tagline || '';
      const descEl = $('#siteDescription'); if (descEl && publicConfig.site.description) descEl.textContent = publicConfig.site.description;
      const footEl = $('#footerSiteName'); if (footEl) footEl.textContent = publicConfig.site.name;
    }
    if (!publicConfig.clientInstalled) {
      const note = $('#clientNote');
      if (note) note.textContent = 'Cliente completo no instalado en el servidor: se abrirá la demo integrada jugable.';
    }
  }
  await refreshStatus(publicConfig);
  setInterval(() => refreshStatus(publicConfig), 15000);
}

init();

// PWA: permite instalar el portal en el móvil y abrir la demo sin conexión.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sin SW la página sigue funcionando */ });
  });
}
