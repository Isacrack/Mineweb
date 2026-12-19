# Quenq Server — Minecraft en el navegador

> ## 📌 Versión actual: **v1.6.0** (19 de diciembre de 2026)
>
> **Lo que añade esta versión**
> - La pestaña **26.2** sirve **IES Craft** (el cliente que sí funciona, desde `ies-craft.zip` del repo): `npm run download:client:v262` lo instala verificando su SHA-256. Fuera el intento anterior con el zeus oficial.
> - El extractor de clientes admite `--entry` para sacar un HTML concreto de un ZIP con varios ficheros (como el ZIP de proyecto de IES Craft).
> - Los clientes grandes (decenas de MB) se sirven en streaming, sin cargar el fichero entero en memoria.
>
> **Cambios por versión** (historial completo en [Releases](https://github.com/Isacrack/Quenq-server/releases)):
>
> | Versión | Fecha | Qué añade |
> |---|---|---|
> | **v1.6.0** | 19/12/2026 | IES Craft en la pestaña 26.2 (fuera el zeus), `--entry` en el extractor, streaming de clientes grandes |
> | v1.5.0 | 19/12/2026 | `INICIAR-WINDOWS.bat` pregunta la versión (1.8.8 o 26.2) y la deja por defecto en `/play` (`preferredMode`) |
> | v1.4.0 | 19/12/2026 | Explicaciones claras en `/play` (qué es /play, WASM vs JS) y «En tu PC, paso a paso» + glosario en esta guía |
> | v1.3.0 | 19/12/2026 | Móvil: detección de WASM-GC con bajada automática a JS y aviso claro en modo «servidor en el móvil» |
> | v1.2.0 | 18/12/2026 | Cliente **original** de EaglercraftX 1.8.8 integrado en `/play` (presets WASM-GC/JS del CDN oficial) |
> | v1.1.0 | 18/12/2026 | Hostear desde el móvil: servidor integrado en la APK + Termux de un comando |
> | v1.0.0 | 18/12/2026 | Primera APK en Releases (sin Android Studio) + PWA y controles táctiles |
>
> Antes de v1.0.0: portal, gateway WebSocket, los 3 mundos (Lobby/Supervivencia/Creativa), EULA automática e IP de red local en la consola.

Portal web en español para jugar a **Minecraft (EaglercraftX 1.8.8) en el navegador**, inspirado funcionalmente en la página de Quenq (lanzador con cuenta atrás, modos **WASM-GC / JS**, pantalla completa, compartir y selector de servidor), pero con código propio y servidores **autorizados por tu centro**.

> **Aviso**: proyecto educativo sin afiliación con Mojang, Microsoft ni [quenq.com](https://quenq.com). Minecraft es marca de Mojang/Microsoft; EaglercraftX, Paper y demás componentes pertenecen a sus autores. Este repo **no incrusta quenq.com** (su CSP `frame-ancestors` lo impide, a propósito) ni incluye el cliente de Minecraft: lo aporta el operador (ver abajo).

## Qué incluye

- **Portal** responsive (Node ≥ 20, una sola dependencia: `ws`) con identidad editable, tarjetas de servidores con estado TCP real, normas de clase y ayuda.
- **Lanzador** en `/play` estilo QuenQ: cuenta atrás de 5, pestañas WASM-GC/JS/26.2 (preferencia guardada), selector de servidor, pantalla completa y compartir con enlace.
- **Se puede jugar también en 26.2**: además del 1.8.8 (WASM-GC y JS, los de los mundos multijugador), `/play` tiene la pestaña **26.2**, que sirve el cliente **IES Craft** (el del instituto que sí funciona, desde `ies-craft.zip` del repo). En Windows, `INICIAR-WINDOWS.bat` **pregunta qué versión de Minecraft quieres** al arrancar (1.8.8 o 26.2), prepara ese cliente si falta y lo deja como pestaña por defecto.
- **Demo integrada jugable** (voxel 2D en canvas: moverse, saltar, romper/colocar bloques, controles táctiles y guardado en el navegador). Es sincera: no es Minecraft ni multijugador; existe para que `/play` funcione antes de instalar el cliente y los backends.
- **Gateway WebSocket** (`src/gateway.js`) con allowlist (`/ws/lobby`, `/ws/supervivencia`, `/ws/creativa`), validación de `Origin`, límites globales y por IP, y reenvío binario. El navegador **nunca** recibe las direcciones internas de los backends.
- **Instalador de backends** (`scripts/server-setup.js`) para dos perfiles, que descarga artefactos a una caché verificando **SHA-256** cuando el manifiesto fija hash, crea instancias en `network/instances/` y **nunca arranca Java** (la EULA se acepta automáticamente, ver abajo):
  - `paper1122` — **recomendado**: Paper 1.12.2 + EaglerXServer 1.1.1.
  - `paper188` — **experimental**: Paper 1.8.8 build 445 + EaglerXServer 1.1.1. No instala AuthMe.
  Hashes/URLs fijados en [`network/manifest.json`](network/manifest.json). Si un hash es `null`, se avisa y debes verificar el artefacto por tu cuenta antes de usarlo.
- **EULA automática por defecto** (`"autoAcceptEula": true` en `config/servers.json`, ajustable): al preparar las instancias y al arrancar (`scripts/eula-tool.js ensure`, invocado por los `start.bat/sh` generados) el `eula.txt` queda en `true` solo, con respaldo del archivo anterior si cambia. Lee UTF‑8/BOM y UTF‑16 LE/BE (error real visto en Windows) y normaliza a UTF‑8 al aceptar. **Responsabilidad**: quien prepara/arranca con este modo es la persona responsable del servidor y debe haber leído antes <https://aka.ms/MinecraftEULA>; preparar/arrancar es su acto de aceptación. Para volver al modo manual: `"autoAcceptEula": false` o `QUENQ_MANUAL_EULA=1` — entonces solo se acepta escribiendo exactamente `SI ACEPTO LA EULA` (`eula-tool.js accept`) y los arranques se niegan si sigue en `false`. No hay flags tipo `-Dcom.mojang.eula.agree=true` en ninguna parte.
- **Copiador de plugins** seguro: solo JARs de servidor, rechaza enlaces simbólicos y nunca sobrescribe una versión distinta ya instalada.
- **Descargador de cliente** (`scripts/download-client.js`) con verificación SHA‑256 opcional.
- **Lanzadores Windows**: `INICIAR-WINDOWS.bat` (portal en `0.0.0.0`; la consola imprime la IP local de la página y de cada servidor `/ws/...` para otros PC) y `SERVIDORES-WINDOWS.bat` (menú 1–12). Detalle en [`LEEME-WINDOWS.txt`](LEEME-WINDOWS.txt).
- **Móvil**: portal responsive con controles táctiles en la demo (◀ ▶ ▲ + ⛏/🧱), **PWA instalable** (manifiesto + service worker: icono en pantalla de inicio y demo sin conexión) y proyecto **Android** (`android/`, WebView a pantalla completa; la app pide y recuerda la IP de tu servidor) que **GitHub Actions compila y publica en Releases** (`.github/workflows/android-apk.yml`, sin necesitar Android Studio: descarga `quenq-server.apk` desde Releases o ejecútalo desde Actions). Además, la APK puede **hospedar el portal+demo desde el propio móvil** (menú «Servidor en este móvil», puerto 3000) y hay script para Termux (`scripts/host-termux.sh`); los mundos Paper reales siguen en PC/VPS. Guía completa en [`docs/MOBILE.md`](docs/MOBILE.md).

## Arranque rápido

```bash
npm ci            # o: npm install
npm run check     # sintaxis de todos los .js
npm test          # 51 pruebas (config, EULA, gateway, instalador, HTTP/PWA, descarga, red)
npm start         # http://0.0.0.0:3000 — la consola imprime la IP local para otros PC (solo este PC: HOST=127.0.0.1 npm start)
```

Abre `http://localhost:3000/play`: verás la demo integrada. El portal arranca con `"setupMode": true` en [`config/servers.json`](config/servers.json): los backends aún no están listos y la UI lo dice claramente.

**IP para otros PC en la consola**: al arrancar, el servidor imprime en la ventana (CMD/terminal) las direcciones de tu red local — página (`http://192.168.x.x:3000/`), juego (`…/play`) y cada servidor (`ws://192.168.x.x:3000/ws/lobby`, etc.) — para que los demás equipos de la misma WiFi/red entren con esa IP. Si imprime «Solo este PC…», estás con `HOST=127.0.0.1`; arranca sin esa variable (defecto `0.0.0.0`, también en `INICIAR-WINDOWS.bat`) y permite Node en el firewall de Windows para redes privadas.

## Activar el multijugador real (cuatro piezas, en orden)

### En tu PC, paso a paso (resumen claro)

En el **PC que hace de servidor** (el tuyo), en este orden. Cada paso es un comando; el detalle de cada pieza está justo debajo.

> ⚠️ **La carpeta correcta:** al descomprimir el ZIP de GitHub queda una carpeta dentro de otra, ambas llamadas `Quenq-server-main`. Trabaja en la de **dentro** (la que contiene `package.json`). Si `npm ci` se queja de que falta `package-lock.json` o `npm` dice «Could not read package.json», estás en la exterior: entra con `cd Quenq-server-main` y comprueba con `dir package.json`. (Doble clic en `INICIAR-WINDOWS.bat` no tiene este problema: el .bat entra solo.)

1. **Instala el juego en el navegador** (una sola vez, ~13 MB): abre una terminal en la carpeta del proyecto y ejecuta `npm run download:client:wasm` y también `npm run download:client:js`. Deja el juego en `public/client/wasm/` y `public/client/js/`. *(Opcional: `npm run download:client:v262` instala también el IES Craft en la pestaña 26.2, desde el `ies-craft.zip` del repo.)* En Windows, `INICIAR-WINDOWS.bat` hace este paso solo según la versión que elijas en su menú inicial.
2. **Prepara los mundos** (una sola vez): `npm run setup:backends` — descarga Paper y el plugin EaglerXServer con su verificación de hashes y crea los 3 mundos (Lobby, Supervivencia, Creativa). No arranca nada todavía.
3. **Arranca los mundos** (cada vez que quieras jugar con amigos): los scripts `start.bat`/`start.sh` de cada carpeta `network/instances/paper1122/<mundo>/` (o el menú de `SERVIDORES-WINDOWS.bat`). Necesitas **Java** instalado en el PC. Déjalos corriendo.
4. **Arranca el portal**: `npm start` (o doble clic en `INICIAR-WINDOWS.bat`, que primero te pregunta qué versión de Minecraft quieres —1.8.8 o 26.2—, prepara ese cliente si falta y lo deja por defecto en `/play`). La ventana imprime la dirección para jugar.
5. **A jugar**: en cualquier navegador de la red (PC o móvil), abre `http://IP-del-PC:3000/play`, elige la pestaña **WASM-GC**, **JS** (1.8.8, multijugador) o **26.2** (IES Craft, el que funciona), y dentro del juego ve a **Multijugador → Añadir servidor** y pega la dirección que muestra la página (p. ej. `ws://192.168.x.x:3000/ws/lobby`).

Si te sale la **demo 2D** en vez de Minecraft, es que falta el paso 1 (o estás mirando el portal servido desde un teléfono: ahí solo hay demo, ver [`docs/MOBILE.md`](docs/MOBILE.md)). Si el juego abre pero Multijugador no conecta, falta el paso 3 (mundos apagados) o la dirección del paso 5 está mal copiada.

### Qué es qué (sin tecnicismos)

| Palabra | Qué es, en llano |
|---|---|
| **`/play`** | La **página del juego**. Todo el portal vive en `http://IP:3000/`; la raíz `/` es el escaparate con las tarjetas de servidores y `/play` (`…:3000/play`) es donde realmente se juega, en el navegador, sin instalar nada. |
| **Cliente** | El **juego en sí** (EaglercraftX): el programa que se abre en el navegador y que dibuja el mundo, mueve al jugador y habla con el servidor. En este proyecto no viene incluido: se descarga una vez en el PC (paso 1). |
| **WASM / WASM-GC** | Una de las dos **versiones del cliente**. WASM (WebAssembly) es como un «motor rápido» que ejecuta el juego dentro del navegador; la variante **WASM-GC** es la moderna y rápida (la de Quenq), pero exige un navegador reciente (Chrome/Edge actuales). |
| **JS** | La otra versión del cliente, hecha en **JavaScript**, el lenguaje clásico de las páginas web. Es la misma juego pero más **compatible**: funciona en casi cualquier navegador, incluido el del móvil, a cambio de ir algo más lenta. En `/play`: **WASM-GC** para PC moderno, **JS** para móvil o PC antiguo. |
| **26.2 (IES Craft)** | La tercera pestaña: sirve el cliente **IES Craft** del instituto (el que sí funciona, HTML 1.8.8 con sus servidores preconfigurados), extraído de `ies-craft.zip` de la raíz del repo con `npm run download:client:v262` (verifica su SHA-256). Como es base 1.8.8, entra en los mundos como WASM-GC/JS. (El zeus oficial se intentó antes y se retiró: 57 MB que no caben en la subida web de GitHub y sin conexión a nuestros mundos.) |
| **Backend** | Cada **servidor de mundo** corriendo en tu PC (Paper + EaglerXServer): guarda el mapa, los jugadores y las reglas. Hay tres procesos separados (Lobby, Supervivencia, Creativa), solo visibles dentro del PC. |
| **Gateway** | La «puerta» única del portal (`/ws/lobby`, `/ws/supervivencia`, `/ws/creativa`) que conecta tu navegador con el backend correcto del PC, sin exponer los puertos internos. Cuando el juego pide una dirección, es siempre una de estas. |
| **Demo** | Un **juego 2D de ejemplo** integrado en el portal (mover, saltar, poner/quitar bloques). No es Minecraft ni tiene multijugador: existe para que `/play` funcione antes de instalar el cliente y los backends, y para móviles flojos o sin red. |

### 1. Cliente ORIGINAL de EaglercraftX en el navegador (el de Quenq)

Este repo no versiona el cliente (tamaño y licencias). Si la raíz del proyecto trae **`1.8.8-b22437bf.zip`** (el ZIP oficial JS, subido por el operador), instálalo sin descargar nada con `npm run download:client:local` (verifica su SHA‑256 `b22437bf…` y lo deja en `public/client/js/`). Si no, se descarga **una sola vez** en tu PC/servidor desde el CDN oficial de [eaglercraft.com/downloads](https://eaglercraft.com/downloads) — el mismo origen que usa Quenq:

```bash
npm run download:client:wasm   # EaglercraftX 1.8.8 WASM-GC (pestaña por defecto, alto rendimiento)
npm run download:client:js     # EaglercraftX 1.8.8 JS (compatibilidad, equipos antiguos)
npm run download:client:v262   # 26.2: IES Craft desde ies-craft.zip del repo (el que funciona)
# equivalente: npm run download:client -- --preset wasm
# o tu propio HTML/ZIP: npm run download:client -- --url https://TU-ORIGEN/cliente.zip --sha256 <HASH>
```

El script verifica la descarga, extrae el HTML del ZIP oficial a `public/client/wasm/index.html` o `public/client/js/index.html` (fuera de git) e imprime su SHA‑256 (sin fijarlo: el CDN rota los nombres de objeto entre versiones). Reinicia el portal: en `/play`, las pestañas **WASM-GC / JS** cargan el cliente original de cada carpeta en `/client/wasm/` o `/client/js/` (con la CSP especial que EaglercraftX necesita; el resto del portal usa CSP estricta). Si no hay cliente instalado, `/play` sigue abriendo la demo integrada. La tercera pestaña, **26.2**, carga `public/client/v262/` (`npm run download:client:v262`): contiene el **IES Craft** (el HTML que sí funciona en el campus, dentro de `ies-craft.zip` de la raíz del repo; el preset verifica su SHA-256 `08753e9a…` y extrae solo `ies-craft/public/client/index.html`). Es base 1.8.8, así que entra en los mundos igual que WASM-GC/JS. (El intento anterior con el zeus oficial está retirado: su ZIP de ~57 MB no cabe en la subida web de GitHub y no conectaba con los mundos.)

Para entrar a un mundo: dentro del juego, **Multijugador → Añadir servidor** y pega la dirección del gateway que muestra la propia página `/play` (p. ej. `wss://TU-DOMINIO/ws/lobby`, o `ws://192.168.x.x:3000/ws/lobby` en red local). Nunca pegues direcciones internas de backends. Detalle completo en [`public/client/README-CLIENT.txt`](public/client/README-CLIENT.txt).

### 2. Backends Paper + EaglerXServer

```bash
npm run setup:backends        # perfil paper1122 (recomendado)
npm run verify:backends       # comprueba hashes conocidos
# perfil experimental: npm run setup:backends:188
```

Esto crea `network/instances/paper1122/<lobby|supervivencia|creativa>/` con `paper.jar`, `plugins/EaglerXServer.jar`, `server.properties` (127.0.0.1, 512–1024 MB vía scripts de arranque, PvP off, RCON/query off, 4 chunks), `eula=true` (automática si `autoAcceptEula=true`) y `start.bat/start.sh` regenerados en cada preparación. **No arranca Java.**

#### Los 3 mundos: Lobby, Supervivencia y Creativa

Cada tarjeta del portal es un **servidor Paper independiente** (proceso, carpeta, mundo y datos de jugador propios; se elige en el portal al jugar — no hay viaje entre mundos dentro del juego sin un proxy tipo BungeeCord, no incluido):

| Mundo | Ruta pública | Backend | Modo real en `server.properties` |
|---|---|---|---|
| Lobby | `/ws/lobby` | `127.0.0.1:8081` | Aventura (`gamemode=2`), spawn protegido: punto de encuentro |
| Supervivencia | `/ws/supervivencia` | `127.0.0.1:8082` | Supervivencia (`gamemode=0`), PvP off, dificultad fácil |
| Creativa | `/ws/creativa` | `127.0.0.1:8083` | Creativa (`gamemode=1`) en mundo **plano**, bloques ilimitados |

Los plugins copiados con el menú se instalan en los tres (sin sobrescribir versiones distintas). Detalle y límites en [`docs/MOBILE.md`](docs/MOBILE.md) (sección final para mundos) y en el paso 4 siguiente.

### 3. Plugins (solo servidor) y EULA (automática)

```bash
node scripts/server-setup.js plugins paper1122 /ruta/a/tus/jars   # Paper/Spigot/Bukkit, sin sobrescribir
node scripts/eula-tool.js check network/instances/paper1122/lobby  # solo lee: debe decir aceptada
# Solo en modo manual (autoAcceptEula=false o QUENQ_MANUAL_EULA=1):
node scripts/eula-tool.js accept --profile paper1122 --server lobby "SI ACEPTO LA EULA"
```

Lee antes la EULA: <https://aka.ms/MinecraftEULA>. Con la automática activada, preparar/arrancar es la aceptación de la persona responsable; si no debe ser así, desactívala como se indica arriba. En Windows, las opciones 11/12 de `SERVIDORES-WINDOWS.bat` la (re)aceptan en un clic para los tres mundos.

> `online-mode=false` forma parte de la arquitectura Eaglercraft actual y la whitelist no sustituye autenticación. Antes de producción, protege el acceso con el gateway y revisa autenticación de servidor (p. ej. AuthMe endurecido, obtenido de su proyecto oficial y probado). No expongas Paper directamente a Internet.

### 4. Arrancar y poner/publicar

Cada instancia genera `start.bat`/`start.sh` que ejecutan `eula-tool.js ensure` antes de Java: en modo automático aceptan la EULA al momento y arrancan; en modo manual exigen la aceptación previa. Configura el puerto WebSocket de EaglerXServer (8081 lobby · 8082 supervivencia · 8083 creativa, según `config/servers.json`) en su `config.yml` (que el plugin genera en su primer arranque). Después comprueba que `/api/status` marca los servidores *en línea* y pon `"setupMode": false` cuando todo funcione.

> La sonda de estado es TCP: que el puerto responda no garantiza que Minecraft haya terminado de cargar. Las «capacidades» (80/40/40) son valores configurativos, no mediciones de rendimiento: dimensiona para tu alumnado y tu red.

## Configuración

Todo el comportamiento público está en [`config/servers.json`](config/servers.json): nombre del centro, servidores (`display`, `publicPath`, `upstream`, capacidad) y límites. Variables de entorno útiles: `HOST`, `PORT`, `ALLOWED_ORIGINS` (orígenes extra del gateway, separados por comas; el mismo origen siempre se acepta), `CLIENT_URL`/`CLIENT_SHA256`. Ver [`.env.example`](.env.example).

Para producción, publica el portal tras **HTTPS** (TLS en un proxy inverso tipo Caddy/nginx) para que el gateway use `wss://`; el navegador solo verá el dominio público. No convirtás el gateway en un proxy abierto: la allowlist es la barrera.

## Seguridad y credenciales

- **Nunca** pegues tokens (PAT), contraseñas ni claves en el chat, en archivos del repo, en commits ni en issues. Si uno se expone, revócalo en <https://github.com/settings/tokens>: un token expuesto se considera comprometido aunque tenga alcance limitado a un repo.
- `.env`, `node_modules/`, `public/client/`, `network/.cache/` y `network/instances/` están en `.gitignore`.
- Este servidor no elude filtros escolares ni protecciones de terceros.

## Estructura

```
server.js                  Portal HTTP/CSS + rutas API + estáticos seguros
src/config.js              Carga/validación de config y vista pública (sin upstreams)
src/gateway.js             Proxy WebSocket binario con allowlist, Origin y límites
src/status.js              Sonda TCP real de backends
src/eula.js                Lectura UTF-8/16, chequeo y aceptación automática/manual de la EULA
src/server-installer.js    Instalador de instancias, caché con SHA-256, plugins
scripts/server-setup.js    CLI: prepare | verify | plugins
scripts/eula-tool.js       CLI: check | ensure (automática) | accept "SI ACEPTO LA EULA" (manual)
scripts/download-client.js Descarga del cliente aportado por el operador
public/                    Portal + lanzador + demo/PWA (sin dependencias externas)
android/                   App Android (WebView); el APK lo compila GitHub Actions y lo publica en Releases
.github/workflows/         android-apk.yml: compila quenq-server.apk en Releases sin Android Studio
network/manifest.json      URLs/hashes fijados de Paper y EaglerXServer
config/servers.json        Redes del centro y límites del gateway
INICIAR-WINDOWS.bat        Portal en Windows (npm ci si falta)
SERVIDORES-WINDOWS.bat     Menú: perfiles, plugins, arranque, EULA automática (11/12)
tests/                     51 pruebas con el test runner de Node
```

## Licencias / notas

Revisa las condiciones de Mojang/Microsoft, EaglercraftX, Paper, ViaVersion y AuthMe (si los usas) antes de redistribuir el cliente o binarios de terceros fuera de tu centro. Los mundos generados, la caché de descargas y el cliente instalado no forman parte de este repositorio.

## Limitaciones conocidas (sin humo)

- El **login multijugador real** (chunks, movimiento, inventario, chat, reconexión contra Paper/EaglerXServer) no está verificado por las pruebas automáticas: requiere las cuatro piezas de arriba en un equipo con Java.
- Los `.bat` se han comprobado estáticamente y por el comportamiento de los scripts Node que invocan, pero la interacción completa en CMD debe validarse en el PC Windows de destino.
- No se garantiza compatibilidad universal de plugins etiquetados «1.8.8»: revisa y prueba cada uno.
- Las versiones antiguas de Paper no son aptas para exposición directa a Internet sin revisar accesos.
