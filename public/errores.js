// Copiador de errores para el móvil (IES Craft).
//
// Recoge los errores de la página (window.onerror, promesas rechazadas y
// console.error/warn, más los avisos de arranque de cronus `[single] ...`,
// que cronus silencia en su pantalla) y los deja a un toque de distancia:
// botón flotante 🐞 → panel con la lista y «Copiar todo» / «Compartir…».
// Así, desde el móvil del aula, se puede pegar el error tal cual en el chat
// sin abrir la consola del navegador.
//
// La lista vive en sessionStorage: el portal y el juego (iframe en el
// mismo origen) comparten la sesión, así los errores del juego aparecen
// también en el botón del portal y viceversa. Si el juego no trae puesto
// este script (p. ej. las zeus), el portal engancha su ventana para
// recoger sus errores igualmente (solo en el marco superior).
//
// Este archivo nunca debe romper la página que lo carga: todo va envuelto
// en try/catch y se limita a observar.
(function () {
  'use strict';
  if (window.__quenqCopiador) return;
  window.__quenqCopiador = true;
  window.__quenqLocal = true; // el marco padre no duplica la recogida

  var CLAVE = 'quenq-errores-v1';
  var MAX = 400;
  var MAX_TEXTO = 600;
  var lista = [];
  try {
    var guardada = JSON.parse(sessionStorage.getItem(CLAVE) || '[]');
    if (Array.isArray(guardada)) lista = guardada;
  } catch (e) { /* sessionStorage no disponible: se sigue en memoria */ }

  function horaAhora() {
    var d = new Date();
    function dos(n) { return (n < 10 ? '0' : '') + n; }
    return dos(d.getHours()) + ':' + dos(d.getMinutes()) + ':' + dos(d.getSeconds());
  }

  function textoDe(valor) {
    try {
      if (valor instanceof Error) return (valor.stack || valor.message || String(valor)).toString();
      if (typeof valor === 'string') return valor;
      if (valor === undefined) return 'undefined';
      if (valor === null) return 'null';
      var json = JSON.stringify(valor);
      return json === undefined ? String(valor) : json;
    } catch (e) {
      try { return String(valor); } catch (e2) { return '(sin texto)'; }
    }
  }

  function guardar() {
    try { sessionStorage.setItem(CLAVE, JSON.stringify(lista)); } catch (e) { /* lleno o sin permiso */ }
  }

  // Cuando el panel está abierto se repinta al llegar errores nuevos.
  var panelAbierto = false;
  var boton = null;
  var listaEl = null;

  function pintarBoton() {
    if (!boton) return;
    boton.textContent = '🐞 ' + lista.length;
  }

  function lineaDe(e) {
    return '[' + e.h + '] (' + e.p + ') ' + e.t + ': ' + e.x;
  }

  function pintarLista() {
    if (!listaEl) return;
    listaEl.textContent = '';
    if (!lista.length) {
      var vacio = document.createElement('div');
      vacio.textContent = 'Todavía no se ha recogido ningún error.';
      listaEl.appendChild(vacio);
      return;
    }
    lista.forEach(function (e) {
      var div = document.createElement('div');
      div.style.cssText = 'white-space:pre-wrap;word-break:break-word;padding:4px 0;border-bottom:1px solid #333';
      div.textContent = lineaDe(e);
      listaEl.appendChild(div);
    });
    listaEl.scrollTop = listaEl.scrollHeight;
  }

  function registrar(pagina, tipo, texto) {
    try {
      var limpio = String(texto).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO);
      if (!limpio) return;
      var ultimo = lista[lista.length - 1];
      if (ultimo && ultimo.t === tipo && ultimo.x === limpio) return; // repetido seguido
      lista.push({ h: horaAhora(), p: pagina || location.pathname, t: tipo, x: limpio });
      if (lista.length > MAX) lista = lista.slice(lista.length - MAX);
      guardar();
      pintarBoton();
      if (panelAbierto) pintarLista();
    } catch (e) { /* nunca romper la pagina */ }
  }

  function textoCompleto() {
    var lineas = [
      'Errores recogidos en IES Craft (copiados desde el móvil)',
      'Página: ' + location.href,
      'Navegador: ' + navigator.userAgent,
      'Total: ' + lista.length + ' (mezcla portal y juego de la misma sesión)',
      ''
    ];
    lista.forEach(function (e) { lineas.push(lineaDe(e)); });
    return lineas.join('\n');
  }

  // --- Recogida en esta ventana -------------------------------------------
  function engancharVentana(win, pagina) {
    try {
      win.addEventListener('error', function (ev) {
        try {
          var texto = ev.message || '';
          if (!texto && ev.filename) texto = 'No cargó un recurso: ' + ev.filename;
          if (ev.lineno) texto += ' (' + (ev.filename || '') + ':' + ev.lineno + ':' + (ev.colno || 0) + ')';
          if (texto) registrar(pagina, 'error', texto);
        } catch (e) { /* noop */ }
      }, true);
      win.addEventListener('unhandledrejection', function (ev) {
        registrar(pagina, 'promesa', textoDe(ev.reason));
      });
      var cons = win.console || {};
      ['error', 'warn', 'log', 'info'].forEach(function (nivel) {
        var original = cons[nivel];
        if (typeof original !== 'function' || original.__quenq) return;
        var envuelto = function () {
          try {
            var partes = [];
            for (var i = 0; i < arguments.length; i++) partes.push(textoDe(arguments[i]));
            var texto = partes.join(' ');
            // console.log es muy ruidoso: solo lo que huele a arranque o a
            // problema (los `[single] ...` de cronus cuentan el fallo de la
            // música); error/warn se recogen siempre.
            var interesante = /^\s*\[single\]|did not load|playing without|not found|error|fail|warn|music|sounds|zip|http/i.test(texto);
            if (nivel === 'error' || nivel === 'warn' || interesante) {
              registrar(pagina, nivel, texto);
            }
          } catch (e) { /* noop */ }
          return original.apply(cons, arguments);
        };
        envuelto.__quenq = true;
        try { cons[nivel] = envuelto; } catch (e) { /* consola no escribible */ }
      });
    } catch (e) { /* ventana de otro origen: no se puede */ }
  }

  engancharVentana(window, location.pathname);
  registrar(null, 'info', 'Copiador activo en ' + location.pathname);

  // --- Marco superior: enganchar los iframe del juego sin copiador -------
  // (Las zeus no lo traen; cronus sí, y ahí __quenqLocal evita duplicar).
  if (window.parent === window) {
    var engancharMarco = function (marco) {
      try {
        var win = marco.contentWindow;
        if (!win || !win.document || win.__quenqLocal) return;
        if (win.__quenqDoc === win.document) return;
        win.__quenqDoc = win.document;
        engancharVentana(win, win.location.pathname);
      } catch (e) { /* otro origen */ }
    };
    var engancharMarcos = function () {
      document.querySelectorAll('iframe').forEach(function (marco) {
        engancharMarco(marco);
        marco.addEventListener('load', function () { engancharMarco(marco); });
      });
    };
    try {
      new MutationObserver(engancharMarcos).observe(document.documentElement, { childList: true, subtree: true });
      engancharMarcos();
    } catch (e) { /* sin MutationObserver: nada */ }
    // El portal y el juego escriben la misma lista: reflejar los cambios.
    window.addEventListener('storage', function (ev) {
      if (ev.key !== CLAVE) return;
      try {
        var nueva = JSON.parse(ev.newValue || '[]');
        if (Array.isArray(nueva)) { lista = nueva; pintarBoton(); if (panelAbierto) pintarLista(); }
      } catch (e) { /* noop */ }
    });
  }

  // --- Botón flotante y panel ---------------------------------------------
  function aviso(texto) {
    registrar(null, 'info', texto);
  }

  function mostrarManual(texto) {
    var area = document.getElementById('quenq-errores-manual');
    if (!area) return;
    area.value = texto;
    area.style.display = 'block';
    area.focus();
    try { area.select(); } catch (e) { /* noop */ }
  }

  function copiarTodo() {
    var texto = textoCompleto();
    function hecho() { aviso('Copiado al portapapeles (' + lista.length + ' errores).'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(function () { hecho(); }, function () { mostrarManual(texto); });
    } else {
      mostrarManual(texto);
    }
  }

  function compartirTodo() {
    var texto = textoCompleto();
    if (navigator.share) {
      navigator.share({ title: 'Errores de IES Craft', text: texto }).catch(function (e) {
        if (e && e.name !== 'AbortError') copiarTodo();
      });
    } else {
      copiarTodo();
    }
  }

  function crearUi() {
    if (boton || !document.body) return;
    boton = document.createElement('button');
    boton.type = 'button';
    boton.setAttribute('aria-label', 'Abrir el copiador de errores');
    boton.style.cssText = 'position:fixed;right:10px;bottom:calc(env(safe-area-inset-bottom, 0px) + 10px);'
      + 'z-index:2147483000;min-width:52px;height:44px;padding:0 10px;border-radius:22px;border:1px solid #00000055;'
      + 'background:#1d4ed8;color:#fff;font:600 15px system-ui,sans-serif;box-shadow:0 2px 8px #00000066';
    boton.addEventListener('click', function () { panel.style.display = panelAbierto ? 'none' : 'flex'; panelAbierto = !panelAbierto; if (panelAbierto) pintarLista(); });
    document.body.appendChild(boton);
    pintarBoton();

    var panel = document.createElement('div');
    panel.id = 'quenq-errores-panel';
    panel.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483001;display:none;flex-direction:column;'
      + 'max-height:72vh;background:#111827;color:#e5e7eb;font:14px system-ui,sans-serif;'
      + 'border-top:2px solid #374151;border-radius:14px 14px 0 0;box-shadow:0 -4px 18px #00000088';

    var cabecera = document.createElement('div');
    cabecera.style.cssText = 'display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #374151';
    var titulo = document.createElement('strong');
    titulo.textContent = '🐞 Errores recogidos';
    cabecera.appendChild(titulo);
    var cerrar = document.createElement('button');
    cerrar.type = 'button';
    cerrar.textContent = 'Cerrar';
    cerrar.style.cssText = 'margin-left:auto;padding:8px 12px;border-radius:8px;border:1px solid #4b5563;background:#1f2937;color:#e5e7eb;font:600 14px system-ui,sans-serif';
    cerrar.addEventListener('click', function () { panel.style.display = 'none'; panelAbierto = false; });
    cabecera.appendChild(cerrar);
    panel.appendChild(cabecera);

    listaEl = document.createElement('div');
    listaEl.style.cssText = 'overflow:auto;padding:8px 12px;font:12px ui-monospace,Menlo,Consolas,monospace;flex:1';
    panel.appendChild(listaEl);

    var manual = document.createElement('textarea');
    manual.id = 'quenq-errores-manual';
    manual.readOnly = true;
    manual.setAttribute('rows', '6');
    manual.setAttribute('aria-label', 'Texto para copiar a mano (mantén pulsado y copia)');
    manual.style.cssText = 'display:none;margin:0 12px 8px;width:calc(100% - 24px);box-sizing:border-box;'
      + 'background:#030712;color:#e5e7eb;border:1px solid #374151;border-radius:8px;font:12px ui-monospace,monospace';
    panel.appendChild(manual);

    var botones = document.createElement('div');
    botones.style.cssText = 'display:flex;gap:8px;padding:10px 12px calc(env(safe-area-inset-bottom, 0px) + 10px);border-top:1px solid #374151';
    function botonPanel(texto, accion, principal) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = texto;
      b.style.cssText = 'flex:1;padding:12px 8px;border-radius:10px;border:1px solid '
        + (principal ? '#2563eb' : '#4b5563') + ';background:' + (principal ? '#2563eb' : '#1f2937')
        + ';color:#fff;font:700 15px system-ui,sans-serif';
      b.addEventListener('click', accion);
      botones.appendChild(b);
      return b;
    }
    botonPanel('⧉ Copiar todo', copiarTodo, true);
    botonPanel('Compartir…', compartirTodo, false);
    botonPanel('Borrar', function () {
      lista = [];
      guardar();
      pintarBoton();
      pintarLista();
      aviso('Lista de errores borrada.');
    }, false);
    panel.appendChild(botones);
    document.body.appendChild(panel);
  }

  if (document.body) crearUi();
  else document.addEventListener('DOMContentLoaded', crearUi);

  // Para quien abra la consola: textoCompleto() a mano.
  window.__quenqCopiarErrores = textoCompleto;
})();
