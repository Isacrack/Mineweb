// Panel de administracion del portal: quien entra y con que nombre.
//
// - Registra visitas a las paginas del portal y del juego, conexiones del
//   gateway (con el nombre de jugador leido del login) y nombres detectados
//   por el navegador (beacon desde el cliente).
// - Todo queda en un registro JSONL en data/activity.jsonl del PC del
//   servidor (fuera de git). Al reiniciar, el historial se conserva.
// - El acceso esta protegido con contrasena: por defecto la de la variable
//   ADMIN_PASSWORD o su SHA-256 en ADMIN_PASSWORD_HASH; si no hay ninguna,
//   se usa el hash fijado abajo (la contrasena en claro nunca va en el repo).
//   Para cambiarla: define ADMIN_PASSWORD en el entorno (ver .env.example).
//
// Ojo: este panel solo funciona con el servidor Node en marcha (npm start).
// La copia estatica de GitHub Pages no tiene servidor y no puede registrar.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';

// SHA-256 de la contrasena inicial del panel (Isacrack2013). Cambiala con
// ADMIN_PASSWORD en el entorno del servidor; el hash viaja en el repo pero
// la contrasena en claro, no.
export const DEFAULT_ADMIN_PASSWORD_HASH =
  '050a487e0064899804dceac309b46b3232b01c5aa732393713cd9799fd542549';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const COOKIE_NAME = 'ies_admin';
const MAX_FAILS = 5;
const LOCK_MS = 2 * 60 * 1000;
const BEACON_DEFAULTS = new Set(['steve', 'guest', 'player', 'alex', 'undefined', 'null', 'true', 'false']);

export function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password), 'utf8').digest('hex');
}

export function clientIp(req) {
  const raw = String(req?.ip || req?.socket?.remoteAddress || 'desconocida');
  return raw.replace(/^::ffff:/, '').slice(0, 64) || 'desconocida';
}

// Paginas que cuentan como "alguien se ha metido".
export function esPaginaDeVisita(pathname) {
  if (pathname === '/' || pathname === '/play' || pathname === '/play/') return true;
  if (pathname === '/client' || pathname === '/client/' || pathname === '/client/index.html') return true;
  return /^\/client\/[a-z0-9]+\/?(index\.html)?$/i.test(pathname);
}

function clip(value, max = 300) {
  return typeof value === 'string' ? value.slice(0, max) : value;
}

export function createActivityStore(filePath) {
  let dirReady = false;
  function ensureDir() {
    if (dirReady) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    dirReady = true;
  }
  return {
    filePath,
    record(event) {
      try {
        ensureDir();
        const clean = { ts: new Date().toISOString() };
        for (const [key, value] of Object.entries(event || {})) {
          if (value === undefined || value === null || value === '') continue;
          clean[key] = typeof value === 'string' ? clip(value) : value;
        }
        fs.appendFileSync(filePath, JSON.stringify(clean) + '\n', 'utf8');
      } catch {
        // El registro nunca debe tumbar el portal.
      }
    },
    readRecent(limit = 400) {
      let text;
      try {
        const stat = fs.statSync(filePath);
        const tail = 1024 * 1024;
        if (stat.size > tail) {
          const fd = fs.openSync(filePath, 'r');
          try {
            const buf = Buffer.alloc(tail);
            fs.readSync(fd, buf, 0, tail, stat.size - tail);
            text = buf.toString('utf8');
          } finally {
            fs.closeSync(fd);
          }
        } else {
          text = fs.readFileSync(filePath, 'utf8');
        }
      } catch {
        return [];
      }
      const events = [];
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          events.push(JSON.parse(trimmed));
        } catch {
          // Linea corrupta (escritura interrumpida): se ignora.
        }
      }
      return events.slice(-limit);
    }
  };
}

// Nombre que el navegador cree haber detectado. Se valida en serio: fuera
// marcas por defecto del juego y cualquier cosa con simbolos raros.
export function validateBeacon(body) {
  if (!body || typeof body !== 'object') return null;
  const username = String(body.username || '').trim().slice(0, 32);
  if (!/^[A-Za-z0-9_.\- ]{1,32}$/.test(username)) return null;
  if (BEACON_DEFAULTS.has(username.toLowerCase())) return null;
  const client = typeof body.client === 'string' ? body.client.trim().slice(0, 30) : '';
  return { username, client };
}

function parseCookies(req) {
  const header = String(req.headers?.cookie || '');
  const out = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

function setAdminCsp(res) {
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; '),
    'Cache-Control': 'no-store'
  });
}

function loginHtml(error) {
  return '<!doctype html><html lang="es"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>Panel de administración — IES Craft</title>'
    + '<style>'
    + 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#10241c;color:#eef5ef;font-family:system-ui,Segoe UI,Roboto,sans-serif}'
    + '.card{background:#173328;border:1px solid #2b5a44;border-radius:16px;padding:28px;width:min(92vw,360px);box-shadow:0 18px 50px rgba(0,0,0,.45)}'
    + 'h1{font-size:20px;margin:0 0 6px}p{color:#bcd6c4;font-size:14px;margin:0 0 18px}'
    + 'label{display:block;font-size:13px;margin-bottom:6px;color:#bcd6c4}'
    + 'input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid #2b5a44;background:#0d2018;color:#fff;font-size:16px}'
    + 'button{width:100%;margin-top:14px;padding:12px;border:0;border-radius:10px;background:#57c785;color:#0b1f14;font-weight:700;font-size:15px;cursor:pointer}'
    + '.error{background:#4a1f1f;border:1px solid #8a3a3a;color:#ffd7d7;padding:10px 12px;border-radius:10px;font-size:14px;margin-bottom:14px}'
    + '</style></head><body><main class="card">'
    + '<h1>Panel de administración</h1><p>Acceso solo para el responsable del portal.</p>'
    + (error ? '<div class="error">' + error + '</div>' : '')
    + '<form method="post" action="/admin/login">'
    + '<label for="password">Contraseña</label>'
    + '<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>'
    + '<button type="submit">Entrar</button></form>'
    + '</main></body></html>';
}

function panelHtml() {
  const css = ''
    + 'body{margin:0;background:#0d1f17;color:#eef5ef;font-family:system-ui,Segoe UI,Roboto,sans-serif}'
    + '.wrap{max-width:1080px;margin:0 auto;padding:20px 16px 48px}'
    + 'header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}'
    + 'h1{font-size:22px;margin:0}.sub{color:#9fc3ab;font-size:13px;margin-top:2px}'
    + '.actions{display:flex;gap:8px;flex-wrap:wrap}'
    + 'button,a.boton{background:#1d4530;color:#eef5ef;border:1px solid #2f6b4a;border-radius:9px;padding:8px 14px;font-size:14px;cursor:pointer;text-decoration:none}'
    + 'button:hover,a.boton:hover{background:#26593d}'
    + '.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:18px 0}'
    + '.card{background:#143325;border:1px solid #24513a;border-radius:14px;padding:14px 16px}'
    + '.card .n{font-size:28px;font-weight:800;color:#7fe2a8}.card .t{font-size:13px;color:#bcd6c4;margin-top:2px}'
    + '.toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:6px 0 12px}'
    + 'input[type=search]{flex:1;min-width:200px;padding:10px 12px;border-radius:10px;border:1px solid #2b5a44;background:#0a1a12;color:#fff;font-size:15px}'
    + '.nota{font-size:12px;color:#8fb39c}'
    + 'table{width:100%;border-collapse:collapse;background:#102a1d;border:1px solid #24513a;border-radius:14px;overflow:hidden}'
    + 'th,td{text-align:left;padding:9px 12px;font-size:14px;border-bottom:1px solid #1b3d2a;vertical-align:top}'
    + 'th{background:#173a28;color:#bcd6c4;font-size:12px;text-transform:uppercase;letter-spacing:.04em}'
    + 'tr:last-child td{border-bottom:0}'
    + '.badge{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:700;background:#26593d;color:#d6ffe2;white-space:nowrap}'
    + '.badge.jugador{background:#2b5aa8;color:#dceaff}.badge.entrada{background:#7a5b12;color:#ffeec2}'
    + '.badge.salida{background:#5a3a3a;color:#ffdcdc}.badge.admin{background:#5a2b7a;color:#f0dcff}'
    + '.vacio{padding:22px;text-align:center;color:#9fc3ab}'
    + '@media(max-width:640px){th:nth-child(5),td:nth-child(5){display:none}}';

  const js = ''
    + 'var filtro="";'
    + 'function esc(s){return String(s==null?"":s).replace(/[&<>"\']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;","\'":"&#39;"}[c];});}'
    + 'function navegador(ua){ua=String(ua||"");'
    + ' if(/Edg\\//.test(ua))return "Edge";'
    + ' if(/OPR\\/|Opera/.test(ua))return "Opera";'
    + ' if(/Firefox\\//.test(ua))return "Firefox";'
    + ' if(/Chrome\\//.test(ua))return "Chrome";'
    + ' if(/Safari\\//.test(ua))return "Safari";'
    + ' return ua?"Otro":"—";}'
    + 'function dispositivo(ua){ua=String(ua||"");'
    + ' if(/Android/.test(ua))return "Android";'
    + ' if(/iPhone|iPad|iPod/.test(ua))return "iPhone/iPad";'
    + ' if(/Windows/.test(ua))return "Windows";'
    + ' if(/Macintosh|Mac OS/.test(ua))return "Mac";'
    + ' if(/Linux/.test(ua))return "Linux";'
    + ' return "—";}'
    + 'var ETIQUETAS={'
    + ' "visita":"Visita",'
    + ' "nombre":"Nombre detectado",'
    + ' "jugador":"Entró al juego",'
    + ' "conexion-juego":"Conexión al juego",'
    + ' "desconexion":"Salió del juego",'
    + ' "acceso-admin":"Acceso al panel"};'
    + 'var CLASES={"jugador":"jugador","conexion-juego":"entrada","desconexion":"salida","acceso-admin":"admin"};'
    + 'function detalle(e){'
    + ' if(e.type==="visita")return e.path||"";'
    + ' if(e.type==="nombre")return e.client?"Cliente: "+e.client:"";'
    + ' if(e.type==="jugador"||e.type==="conexion-juego"||e.type==="desconexion"){'
    + '  var s=e.servidor||e.servidorId||"";'
    + '  if(e.type==="desconexion"&&e.duracionMs!=null){var min=Math.round(Number(e.duracionMs)/60000*10)/10;s+=(s?" · ":"")+"duró "+min+" min";}'
    + '  return s;}'
    + ' return "";'
    + '}'
    + 'function hora(ts){try{return new Date(ts).toLocaleString("es-ES",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});}catch(x){return String(ts||"");}}'
    + 'function pinta(datos){'
    + ' var r=datos.resumen||{};'
    + ' document.getElementById("n-visitas").textContent=r.visitasHoy||0;'
    + ' document.getElementById("n-juego").textContent=r.entradasJuegoHoy||0;'
    + ' document.getElementById("n-nombres").textContent=(r.nombresDistintos||[]).length;'
    + ' document.getElementById("n-activos").textContent=datos.activas||0;'
    + ' var cuerpo=document.getElementById("filas");'
    + ' var ev=(datos.eventos||[]).slice().reverse();'
    + ' if(filtro){var q=filtro.toLowerCase();ev=ev.filter(function(e){var t=[e.username,e.ip,detalle(e),e.path,e.type].join(" ").toLowerCase();return t.indexOf(q)>=0;});}'
    + ' if(!ev.length){cuerpo.innerHTML="<tr><td colspan=\\"6\\" class=\\"vacio\\">Sin actividad registrada todavía.</td></tr>";return;}'
    + ' cuerpo.innerHTML=ev.map(function(e){'
    + '  var cl="badge "+(CLASES[e.type]||"");'
    + '  return "<tr><td>"+esc(hora(e.ts))+"</td>"'
    + '  +"<td><span class=\\""+cl+"\\">"+esc(ETIQUETAS[e.type]||e.type)+"</span></td>"'
    + '  +"<td>"+esc(e.username||"—")+"</td>"'
    + '  +"<td>"+esc(e.ip||"—")+"</td>"'
    + '  +"<td>"+esc(detalle(e))+"</td>"'
    + '  +"<td>"+esc(navegador(e.ua))+" · "+esc(dispositivo(e.ua))+"</td></tr>";'
    + ' }).join("");'
    + '}'
    + 'var ultimos=null;'
    + 'function carga(){'
    + ' fetch("/api/admin/data",{headers:{Accept:"application/json"}}).then(function(res){'
    + '  if(res.status===401){location.href="/admin";return null;}'
    + '  return res.json();'
    + ' }).then(function(d){if(d){ultimos=d;pinta(d);}}).catch(function(){});'
    + '}'
    + 'document.getElementById("buscar").addEventListener("input",function(ev){filtro=ev.target.value;if(ultimos)pinta(ultimos);});'
    + 'carga();setInterval(carga,15000);';

  return '<!doctype html><html lang="es"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>Panel de administración — IES Craft</title>'
    + '<style>' + css + '</style></head><body><main class="wrap">'
    + '<header><div><h1>Panel de administración</h1>'
    + '<div class="sub">Quién se mete en el portal y con qué nombre juega. Se actualiza solo cada 15 segundos.</div></div>'
    + '<div class="actions"><a class="boton" href="/api/admin/data.csv">Descargar registro (CSV)</a>'
    + '<form method="post" action="/admin/logout" style="margin:0"><button type="submit">Salir</button></form></div></header>'
    + '<section class="cards">'
    + '<div class="card"><div class="n" id="n-visitas">…</div><div class="t">Visitas hoy</div></div>'
    + '<div class="card"><div class="n" id="n-juego">…</div><div class="t">Entradas al juego hoy</div></div>'
    + '<div class="card"><div class="n" id="n-nombres">…</div><div class="t">Nombres distintos vistos</div></div>'
    + '<div class="card"><div class="n" id="n-activos">…</div><div class="t">Jugando ahora (gateway)</div></div>'
    + '</section>'
    + '<div class="toolbar"><input id="buscar" type="search" placeholder="Buscar por nombre, IP o página…">'
    + '<span class="nota">El nombre sale del login del servidor de juego cuando alguien entra en multijugador, y del navegador cuando el juego lo tiene guardado.</span></div>'
    + '<table><thead><tr><th>Hora</th><th>Actividad</th><th>Nombre</th><th>IP</th><th>Detalle</th><th>Navegador · equipo</th></tr></thead>'
    + '<tbody id="filas"><tr><td colspan="6" class="vacio">Cargando…</td></tr></tbody></table>'
    + '</main><script>' + js + '</script></body></html>';
}

export function createAdmin(options = {}) {
  const store = options.store;
  const configuredHash = String(
    options.passwordHash
    || process.env.ADMIN_PASSWORD_HASH
    || (process.env.ADMIN_PASSWORD ? hashPassword(process.env.ADMIN_PASSWORD) : DEFAULT_ADMIN_PASSWORD_HASH)
  ).toLowerCase();
  const sessions = new Map();
  const attempts = new Map();

  function checkPassword(password) {
    const digest = Buffer.from(hashPassword(password), 'hex');
    const expected = Buffer.from(configuredHash, 'hex');
    return digest.length === expected.length && crypto.timingSafeEqual(digest, expected);
  }

  function isAuthed(req) {
    const token = parseCookies(req)[COOKIE_NAME];
    if (!token) return false;
    const expiry = sessions.get(token);
    if (!expiry) return false;
    if (expiry <= Date.now()) {
      sessions.delete(token);
      return false;
    }
    return true;
  }

  function cookieValue(req, token, maxAgeSeconds) {
    const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
    const secure = req.secure || proto === 'https';
    return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
  }

  function registrar(req, type, extra = {}) {
    if (!store) return;
    store.record({
      type,
      ip: clientIp(req),
      ua: String(req.headers?.['user-agent'] || ''),
      ...extra
    });
  }

  function mount(app) {
    app.get('/admin', (req, res) => {
      setAdminCsp(res);
      if (isAuthed(req)) {
        res.type('html').send(panelHtml());
      } else {
        res.type('html').send(loginHtml(''));
      }
    });

    app.post('/admin/login', express.urlencoded({ extended: false, limit: '16kb' }), (req, res) => {
      setAdminCsp(res);
      const ip = clientIp(req);
      const now = Date.now();
      const att = attempts.get(ip);
      if (att && att.lockedUntil > now) {
        res.status(429).type('html').send(loginHtml('Demasiados intentos fallidos. Espera un par de minutos.'));
        return;
      }
      const password = String(req.body?.password || '');
      if (checkPassword(password)) {
        attempts.delete(ip);
        const token = crypto.randomBytes(32).toString('hex');
        sessions.set(token, now + SESSION_TTL_MS);
        registrar(req, 'acceso-admin');
        res.set('Set-Cookie', cookieValue(req, token, Math.floor(SESSION_TTL_MS / 1000)));
        res.redirect(302, '/admin');
        return;
      }
      const fails = (att?.fails || 0) + 1;
      attempts.set(ip, {
        fails,
        lockedUntil: fails >= MAX_FAILS ? now + LOCK_MS : 0
      });
      res.status(401).type('html').send(loginHtml('Contraseña incorrecta.'));
    });

    app.post('/admin/logout', (req, res) => {
      const token = parseCookies(req)[COOKIE_NAME];
      if (token) sessions.delete(token);
      res.set('Set-Cookie', cookieValue(req, '', 0));
      res.redirect(302, '/admin');
    });

    app.get('/api/admin/data', (req, res) => {
      if (!isAuthed(req)) {
        res.status(401).json({ ok: false, error: 'No autorizado.' });
        return;
      }
      const events = store ? store.readRecent(400) : [];
      const today = new Date().toISOString().slice(0, 10);
      let visitasHoy = 0;
      let entradasJuegoHoy = 0;
      const nombres = new Set();
      for (const event of events) {
        if (event.username) nombres.add(String(event.username).toLowerCase());
        if (String(event.ts || '').slice(0, 10) !== today) continue;
        if (event.type === 'visita') visitasHoy += 1;
        if (event.type === 'jugador' || event.type === 'conexion-juego') entradasJuegoHoy += 1;
      }
      let activas = 0;
      try {
        activas = Number(options.getActivas?.() || 0);
      } catch {
        activas = 0;
      }
      res.json({
        ok: true,
        generadoEn: new Date().toISOString(),
        activas,
        resumen: {
          visitasHoy,
          entradasJuegoHoy,
          nombresDistintos: [...nombres].sort()
        },
        eventos: events
      });
    });

    app.get('/api/admin/data.csv', (req, res) => {
      if (!isAuthed(req)) {
        res.status(401).type('text/plain').send('No autorizado.');
        return;
      }
      const events = store ? store.readRecent(5000) : [];
      const esc = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
      const lines = ['hora,tipo,nombre,ip,detalle,navegador'];
      for (const e of events) {
        const detalle = e.type === 'visita'
          ? (e.path || '')
          : [e.servidor, e.client].filter(Boolean).join(' ');
        lines.push([e.ts, e.type, e.username || '', e.ip || '', detalle, e.ua || ''].map(esc).join(','));
      }
      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="registro-ies-craft.csv"'
      });
      res.send(lines.join('\n') + '\n');
    });

    // Beacon del navegador: el cliente avisa del nombre que tiene guardado.
    app.post('/api/beacon', express.json({ limit: '8kb' }), (req, res) => {
      const valid = validateBeacon(req.body);
      if (valid) {
        registrar(req, 'nombre', { username: valid.username, client: valid.client || undefined });
      }
      res.json({ ok: Boolean(valid) });
    });
  }

  // Eventos que emite el gateway (ver src/gateway.js, options.onEvent).
  function registrarEventoGateway(event) {
    if (!store || !event) return;
    const base = {
      ip: event.ip || 'desconocida',
      servidor: event.serverName || undefined,
      servidorId: event.serverId || undefined,
      ua: event.ua || undefined
    };
    if (event.kind === 'conexion') {
      store.record({ type: 'conexion-juego', ...base });
    } else if (event.kind === 'nombre') {
      store.record({ type: 'jugador', username: event.username, ...base });
    } else if (event.kind === 'desconexion') {
      store.record({
        type: 'desconexion',
        username: event.username || undefined,
        duracionMs: event.durationMs || undefined,
        ...base
      });
    }
  }

  return { mount, isAuthed, checkPassword, registrarEventoGateway };
}
