# IES Craft · Campus virtual

Portal web propio para un instituto, con **EaglercraftX 1.8.8 en el navegador**, redes educativas configurables y un gateway WebSocket de destinos autorizados. No es una copia de QuenQ ni un proxy abierto.

## Qué incluye

- Portal responsive en español, con identidad editable, tarjetas de redes, normas, ayuda y monitor de estado.
- Cliente oficial autocontenido de EaglercraftX 1.8.8 (variante JS), servido desde el propio dominio.
- Selector **1.8.8 / 26.2 / 26.3 / 26.4 / Bedrock** en la pantalla de juego: las zeus (26.2, 26.3 y 26.4) se instalan aparte con `npm run client:update:v262` / `npm run client:update:v263` / `npm run client:update:v264` (no van en git) y tiene menú propio; **no** entra en los Paper 1.8.8, para eso está la 1.8.8.
- Al arrancar, la consola y la propia página muestran la **dirección LAN** (para otros dispositivos de tu red) y la **IP pública detectada** (usable desde Internet solo si reenvías el puerto en el router/VPN).
- Pantalla de juego con selector de redes, conexión automática opcional, pantalla completa y guía rápida.
- Gateway WebSocket binario con allowlist de destinos, validación de `Origin`, límites por IP y límite global.
- Comprobación TCP real de cada gateway. **No inventa jugadores conectados**: la capacidad mostrada es solo configurativa.
- Privacidad del cliente: voz, actualizaciones, redirecciones, cookies de servidor y servicios externos desactivados por defecto.
- **Lanzadores de Windows**, instalador verificable de backends y carpetas independientes para plugins de servidor.
- Dos perfiles: Paper 1.12.2 recomendado y Paper 1.8.8 nativo **experimental** para plugins de esa API.
- Pruebas automatizadas, configuración Nginx, unidad systemd y guías de despliegue.

## Empieza en Windows

Lee **[`LEEME-WINDOWS.txt`](LEEME-WINDOWS.txt)** o la [guía completa](docs/WINDOWS.md).

**Sin instalar nada (Windows):** descarga `IES-Craft-Windows-completo.zip` desde la última [Release](https://github.com/Isacrack/Quenq-server/releases) (trae Node.js portable en la carpeta `node\`, las dependencias ya instaladas, la 26.2 preinstalada (cliente zeus en `public\client\v262\` y Paper 26.2 en `server262\` con su puente `bridge262\`) y el servidor Supervivencia Paper 1.12.2 ya preparado en `network\instances\paper1122\supervivencia`, con la EULA en `false` hasta que la aceptes al arrancar), descomprime y haz doble clic en `INICIAR-WINDOWS.bat`. Java viene tambien incluido y portable (JRE 17 en `java17\` para los Paper 1.12.2/1.8.8 y JRE 25 en `java25\` para el Paper 26.2): no hay que instalar Java en el PC del paquete; los lanzadores lo detectan solos (y `IES_CRAFT_JAVA` sigue mandando si lo defines). En el código git eso no va incluido para no inflar el historial; ese ZIP lo genera el workflow [`paquete-windows`](.github/workflows/paquete-windows.yml).

En resumen:

1. Descomprime todo y ejecuta `INICIAR-WINDOWS.bat` para el portal. Instala las dependencias con `npm ci` si el lanzador lo solicita.
2. Abre `http://localhost:3000`; deja la ventana abierta y usa Ctrl+C para detenerla. Al arrancar verás también la dirección para otros dispositivos de tu red (`http://192.168.…:3000`) y la IP pública detectada; esa misma dirección sale en la home y en el lateral de `/play`.
3. Para Minecraft multijugador, instala Java 17+ y ejecuta `SERVIDORES-WINDOWS.bat`.
4. Prepara el perfil 1.12.2 recomendado o el 1.8.8 experimental y revisa la seguridad.

Al iniciar los backends, CMD mostrará los mundos que todavía tienen `eula=false` y el enlace de la EULA. Escribe **`SI ACEPTO LA EULA`** solo si la has leído, eres responsable autorizado y la aceptas. Pulsa Enter o escribe otra cosa para cancelar: **no se modificará ningún `eula.txt`**. Después de confirmar, se conserva una copia como `eula.txt.before-acceptance`. También puedes seguir editando el archivo manualmente. Para activar la EULA **sin iniciar los servidores**, usa la opción **11** (mundos 1.12.2) o **12** (mundos 1.8.8) de `SERVIDORES-WINDOWS.bat`; ambas exigen la misma confirmación expresa. La 26.2 propia se arranca desde ese mismo menú: opción **13** para Paper 26.2 (Java 25 portable incluido, pregunta la EULA la primera vez), **14** para el puente y **10** para instalar el cliente/Paper si faltan.

Si aparece `ERR_MODULE_NOT_FOUND: Cannot find package 'express'`, ejecuta en CMD desde esta carpeta:

```bat
npm ci
npm run check
npm start
```

Si `npm ci` falla por la red, revisa el proxy autorizado; como alternativa puede probarse `npm install`.

## Inicio manual

Requisitos del portal: **Node.js 20 o superior**. Los instaladores de cliente usan Node (`adm-zip`); solo regenerar la 1.8.8 necesita Python 3 para `prepare_client.py` (busca `python3`/`python`/`py`; en Windows `python3` no existe). Java 17+ y conexión de descarga autorizada son necesarios para preparar los backends desde el código (el paquete de Windows ya trae JRE 17 y 25 portables).

```bash
npm ci
npm run check
npm start
```

En Linux/macOS, para escuchar solo localmente:

```bash
HOST=127.0.0.1 npm start
```

El cliente ocupa unos 36 MB porque incluye sus recursos. La primera carga puede tardar; las respuestas grandes se comprimen cuando el navegador lo permite.

## Estado de esta entrega

La vista previa ejecuta el portal y el cliente. Se ha comprobado en Chromium el arranque hasta el menú principal y el selector de mundos, en escritorio y móvil, sin errores de consola ni peticiones externas en los recorridos probados. IndexedDB crea correctamente las bases de mundos y paquetes de recursos.

El único `upstream` de ejemplo apunta a `127.0.0.1:8082` (Supervivencia). **Esos servidores Minecraft no se están ejecutando en la vista previa**; por eso el monitor los marca como «Sin conexión». El gateway sí está probado con un servidor WebSocket binario real.

El instalador de los dos perfiles se ha ejecutado en carpetas temporales con artefactos reales y SHA-256 verificados. Las **27 pruebas automáticas pasan**. No se ha aceptado la EULA ni se ha probado login WebSocket, carga de mundos o plugins de terceros. Paper 1.8.8 con Java 21 llegó únicamente hasta el aviso de EULA. Por tanto, el perfil nativo 1.8.8 sigue siendo experimental y los `.bat` deben validarse en el Windows del centro.

## Backends y plugins

El ZIP no contiene `node_modules`, cachés, mundos generados ni JAR de Paper. El instalador descarga artefactos fijados en [`network/manifest.json`](network/manifest.json), verifica tamaño/SHA-256 y crea la instancia privada de Supervivencia. No arranca Java durante la instalación ni activa la EULA sin confirmación expresa en CMD.

```bash
# Perfil recomendado: Paper 1.12.2 + EaglerXServer/Via/AuthMe/EssentialsX/SkinsRestorer/Multiverse/Vault/LuckPerms/WorldEdit
npm run server:setup -- --profile paper1122

# Perfil nativo experimental: Paper 1.8.8 + EaglerXServer
npm run server:setup -- --profile paper188

# Copiar plugins revisados a una instancia ya preparada
node scripts/server-setup.js --profile paper188 --plugins-only --instance supervivencia

# Verificar artefactos base instalados
npm run server:verify
```

Atajos: `npm run server:setup:1122` / `server:setup:188` preparan cada perfil, y `npm run server:plugins:1122` / `server:plugins:188` copian los JAR revisados a las instancias (en Windows, lo mismo con las opciones 1–6 de `SERVIDORES-WINDOWS.bat`). **La 26.2 no usa esos Paper con plugins**: EaglerXServer admite clientes 1.5.2/1.8/1.12.2, no la 26.2 (zeus); tu red Supervivencia con plugins se usa con la pestaña **1.8.8**. La 26.2 tiene servidor LAN propio aparte (`bridge262` + Paper 26.2 en `server262/`, sin esos plugins). Ver [`network/README.md`](network/README.md).

Coloca plugins de servidor y sus dependencias en `network/plugins/<perfil>/<mundo>/`. Consulta **[`network/README.md`](network/README.md)** y [`network/plugins/LEEME.txt`](network/plugins/LEEME.txt) antes de instalarlos.

**Una etiqueta 1.8.8 de Modrinth no garantiza compatibilidad.** Deben coincidir API Paper/Spigot, Java y dependencias, y el plugin debe ser server-side. EaglerXServer no convierte mods Forge/Fabric de cliente, resource packs ni shaders. Para garantizar un plugin concreto hacen falta su nombre/enlace, revisión de licencia y pruebas; no se incluye ninguno adicional sin esa revisión. No ejecutes los perfiles 1.12.2 y 1.8.8 a la vez porque comparten puertos.

## Configurar el instituto

Edita [`config/servers.json`](config/servers.json) y reinicia el proceso:

1. Cambia `school.name`, `shortName`, `course`, `announcement` y, opcionalmente, `contactEmail`.
2. Revisa nombre, descripción, capacidad y normas de cada red.
3. Configura `upstream` con la dirección **interna** WS/WSS de EaglerXServer. No se publica en `/api/config`.
4. `publicPath` debe ser `/gateway/<id>`; el navegador recibe una URL pública `ws://` o `wss://` derivada del dominio.
5. Mantén `school.setupMode` en `true` mientras pruebas. Al terminar, cámbialo a `false` para permitir la conexión automática desde las tarjetas.
6. Añade en `gateway.allowedOrigins` únicamente orígenes adicionales necesarios. El mismo origen del portal se admite automáticamente.

Validar configuración, manifiesto y carpetas sin arrancar ni usar red:

```bash
npm run check
```

## Actualizar el cliente

El paquete incluido se verificó con SHA-256. Para descargar de nuevo la variante enlazada por la página oficial y comprobar el hash antes de instalarla:

```bash
npm run client:update
```

Para la pestaña **26.2 (zeus)**, que no forma parte del repo (ocupa ~57 MB), instálala en el PC del servidor:

```bash
npm run client:update:v262
```

Descarga el ZIP oficial con Node (sin Python) y verifica su SHA-256 fijado en el instalador (`fc4acefb…`, el del nombre oficial; si tu red bloquea el CDN, descarga el ZIP a mano y usa `npm run client:update:v262 -- --zip <ruta-del-zip>`). El ZIP trae algún HTML auxiliar además del cliente: el instalador elige el cliente y te dice cuál. Lo deja en `public/client/v262/index.html` y, tras reiniciar, la pestaña 26.2 se activa. Recuerda: la 26.2 tiene menú propio y **no** entra en los Paper 1.8.8 (Lobby/Supervivencia/Creativa van con la 1.8.8).

Para la pestaña **26.3 (zeus)**: `npm run client:update:v263` descarga el HTML directo (todavía sin ZIP oficial en la web de descargas) de un espejo público fijado por commit y verifica su SHA-256 antes de instalarlo (`6d3b6c34…`, el mismo hash en un segundo espejo independiente). Viene empaquetado en plano (EPK `G` sin el brotli `-br` de la 26.2/26.4), y tanto `scripts/patch-zeus-epk.py v263` como `buildZeusHtml` ya cubren ese empaquetado: el archivo versionado va horneado igual que los de la 26.2/26.4 (español completo, packs, pasador, música externa, F4 y sin copyright). Como las demás zeus, tiene menú propio y **no** entra en los Paper 1.8.8.

Para la pestaña **26.4 (zeus)**: `npm run client:update:v264` descarga el HTML directo (todavía sin ZIP oficial en la web de descargas) de un repo público fijado por commit y verifica su SHA-256 antes de instalarlo (`36d1b23d…`). El archivo versionado en git va horneado como el de la 26.2 (español completo en el EPK con `scripts/patch-zeus-epk.py v264` y la inyección de `buildZeusHtml`), con packs, pasador de mundos, música externa, F4 y modo sin copyright; en GitHub Pages abre con todo eso ya metido. Como la 26.2, tiene menú propio y **no** entra en los Paper 1.8.8.

Después reinicia Node. Consulta [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) antes de distribuir el paquete fuera del entorno autorizado del centro.

## Versiones del cliente

El selector de versiones del portal trae todas las versiones posibles, ademas de las redes del centro:

- **1.8.8 · IES Craft** y **quenq-server**: el EaglercraftX 1.8.8 de siempre, ya conectado a tus servidores al elegir red (quenq-server es esa misma version bajo ese nombre; viene en el paquete, sin descargar nada, y la APK lo muestra igual porque abre este portal).
- **26.2, 26.3 y 26.4 (zeus)**: con espanol por defecto (horneado en el EPK con `scripts/patch-zeus-epk.py v262|v263|v264` y las claves nuevas de cada version ya traducidas en `lang-es/minecraft.json`, p. ej. la *Bola de hielo* de la 26.4), menu de arranque y F4 de perspectiva inyectados al servirlo (ver `buildZeusHtml` en `src/config.js`): packs, pasador de mundos, musica externa y modo sin copyright incluidos en las tres.
- **Bedrock (cronus)**: puerto de terceros de la edicion Bedrock en el navegador (todavia sin descarga oficial: la oficial corre solo hospedada en eaglercraft.com con cabeceras COOP/COEP). Se instala con `npm run client:update:vbedrock` (HTML fijado por commit y SHA-256, mas su `coi-serviceworker.js`), tiene menu y cuenta Xbox propios, carga sus assets desde Internet (sin conexion no arranca el juego) y no lleva la inyeccion zeus (packs/pasador) porque su motor no es el de Java. El portal le sirve de relay de red (DNS, HTTP, WS y tunel UDP en `src/bedrock-relay.js`) para entrar en servidores Bedrock de la LAN o publicos, y su musica suena con `cronus-music.zip` construido desde las EPK de la 26.2 (`npm run music:cronus`; el instalador de la Bedrock lo genera solo si estan instaladas).
- **VBV 26.4 (con shaders)**: cliente de terceros (melonman106, GPL-3.0) basado en la 26.4, con mods y un motor de shader packs experimental (dibuja el terreno y el agua del Overworld; entidades, mano y demas los sigue dibujando el juego). Se instala con `npm run client:update:vbv` (el HTML unico de su release de GitHub, fijado por SHA-256; sin hornear: su interfaz viene en ingles todavia) y el shader pack se activa dentro del juego desde *Opciones → Modded Settings → Shader Packs* (importar el ZIP del dispositivo o elegir uno ya importado; el launcher tambien busca packs en Modrinth antes de jugar). En GitHub Pages ya esta publicado como «26.4 VBV» en `/vbv/`: como pesa 184 MB (GitHub no deja pushear archivos de mas de 100 MB) no va en el repo, y el workflow de Pages lo baja de la release oficial verificando el mismo SHA-256 fijado en cada despliegue; en el PC del servidor se instala igual con `client:update:vbv`. En PCs modestos (p. ej. un i3) conviene activar dentro del juego *Modded Settings → Performance → **Low-End Mode*** (el gobernador *Auto Quality* ya viene activo y baja la distancia de render si caen los FPS; si aun asi se queda sin memoria, *20 Chunk Mode* mantiene la vista con un heap pequeno). En las 26.x zeus, el preset ligero es: distancia de render 6-8, graficos Rapidos, nubes desactivadas, particulas minimas e iluminacion suave minima, con las demas pestanas de Chrome cerradas.

**Instancias y mods.** Los clientes zeus (26.2/26.3/26.4) admiten perfiles separados con `?instancia=<nombre>` (desde la seccion Instancias de la pagina de packs o de la portada de Pages): cada instancia guarda sus mundos y packs en bases IndexedDB propias (`worlds-<nombre>`), como las instancias de CurseForge, y arranca con los ajustes de fabrica. El resto de clientes comparte un solo guardado (VBV trae sus instancias en su launcher inicial). Ningun cliente ejecuta mods `.jar` de Forge/Fabric (son builds WASM cerrados sin cargador de Java); VBV acepta mods en su formato propio `.zip` de datos (sin Java), importados en el juego desde *Modded Settings → CLIENT MOD SETTINGS → Imported Mods... → Import .zip*: los ejemplos oficiales de VBV (GPL-3.0) y tres packs propios estan en `public/vbv-mods/` (regenerables con `python3 scripts/build-mods-vbv.py`): decoracion (bloques con luz y recetas), mobs (trofeos de criaturas; VBV aun no registra mobs nuevos) y morph (disfraces lite con efectos al usar el item; el morph de verdad no es posible en su formato), enlazados desde la pagina de packs. Para los clientes zeus hay ademas un pack Xray en `public/xray-pack.zip` (texturas de rocas transparentes generadas por `scripts/build-xray-pack.py`; los minerales quedan visibles) y un interruptor Fullbright en el panel de controles tactiles (seccion Vision, apagado por defecto). En GitHub Pages, un service worker (`pages/sw.js`, con la cache versionada por commit en cada despliegue) guarda los clientes ya visitados para que volver a entrar no re-descargue 80-184 MB.
- **1.5.2**, **1.12.2** y **1.12.2 WASM-GC** (PeytonPlayz585), **1.8.8 WASM-GC**: builds oficiales de eaglercraft.com/downloads, un HTML por ZIP con SHA-256 fijado. Los builds JS de la **1.5.2** y la **1.12.2** solo traían el inglés (`en_US.lang`/`en_us.lang`): en git van **horneados en español** con `scripts/patch-lang-epk.py v152|v1122` (inyecta `lang-es/v152-es_ES.lang` / `lang-es/v1122-es_es.lang` en su EPK y, en la 1.12.2, fuerza `lang: "es_es"` al arrancar); tras `client:update:v152|v1122` hay que re-aplicarlo. y un test verifica que la 1.12.2 horneada no deja ni una clave del inglés sin traducir. Los **WASM-GC** no se parchean: su contenedor `EAG$WASM` no es el EPK plano de los JS (la 1.8.8 WASM comparte el mismo juego de assets que la 1.8.8 JS, que sí incluye su `es_ES.lang` de Mojang; por defecto arrancan en el idioma de su menú propio).

**LAN Bedrock:** el portal incluye el relay que cronus usa para salir a la red (`__cronus/dns`, `__cronus/http`, `__cronus/ws` y `__cronus/udp`): no hay proceso aparte, basta el portal arrancado. Para jugar en LAN hace falta un servidor Bedrock (BDS) en la red local: `npm run bedrock:download` (o la opcion 16 de `SERVIDORES-WINDOWS.bat`) lo descarga en `bedrock-server\` e imprime su SHA-256; arranca `bedrock_server.exe`, deja abierta su ventana y permite el UDP 19132 en el firewall. En el juego: Multijugador -> Anadir servidor -> IP del PC y puerto 19132 (o el nombre del servidor). El relay tambien deja salir a servidores Bedrock publicos con Internet. La musica de la Bedrock se construye con `npm run music:cronus` desde las EPK de la 26.2 y se sirve junto a la pagina; en GitHub Pages la construye la CI en cada despliegue. Cuando un error deja algo mudo o roto sin avisar en pantalla, el boton flotante **🐞** de la pantalla de juego (pensado para el movil) recoge los errores del portal y del juego —incluidos los avisos de arranque de cronus— y los copia o comparte con un toque (`public/errores.js`; se pone solo a la Bedrock al servirla y en Pages al copiarla).

En el paquete de la Release vienen **preinstaladas todas las versiones** (las oficiales siempre, con su SHA-256 verificado al compilar): sus pestanas salen activas sin descargar nada en el PC. Si partes del codigo en git, quieres actualizarlas, la opcion **15** de `SERVIDORES-WINDOWS.bat` las descarga todas en Windows; en cualquier sistema, `npm run client:update:v152` (y `v188w`, `v1122`, `v1122w`). El cliente no oficial Gaius llego a estar preparado, pero su repositorio fue deshabilitado por una notificacion DMCA (respondia 451) y se retiro. Cada una deja su HTML en `public/client/<version>/index.html` (fuera de git) y la pestana se activa tras reiniciar el portal. Todas salvo 1.8.8/quenq-server tienen menu propio: no entran en las redes Paper del centro (usan sus relays/servidores; la 26.2 zeus si entra en tu Paper 26.2 con el puente, como hasta ahora). Tras actualizar el paquete, cierra el portal anterior (Ctrl+C en su ventana) y abrelo de nuevo: los cambios se aplican al servir las paginas, no en una ventana ya abierta.

**Respaldo sin servidor (GitHub Pages):** https://isacrack.github.io/Quenq-server/ publica los clientes HTML que estan en el propio repo (`public/client/<id>/index.html`, descargados del CDN oficial con SHA-256 fijado; tambien puedes bajarlos directamente desde GitHub): si el PC servidor no esta encendido, el juego abre en individual en el navegador; las redes del centro siguen necesitando el servidor local. Hay que activarlo una sola vez en Ajustes -> Pages -> Source: GitHub Actions.

## Pruebas

```bash
npm test
```

Las pruebas cubren configuración, privacidad del cliente, serialización segura, direcciones públicas, estado TCP, reenvío WebSocket binario, hashes, extracción, rutas seguras, copia de plugins sin sobrescritura, pregunta expresa de EULA en CMD y cancelación sin cambios.

## Despliegue en producción

- [Guía rápida de Windows](docs/WINDOWS.md).
- [Guía general con HTTPS/WSS y systemd](docs/DESPLIEGUE.md).
- [Red Minecraft, plugins y caché manual](network/README.md).
- [Configuración Nginx de ejemplo](deploy/nginx.conf).

Variables principales: `PORT`, `HOST`, `PUBLIC_BASE_URL`, `TRUST_PROXY`, `CONFIG_PATH`, `CLIENT_PATH`, `CLIENT_V262_PATH`, `DISABLE_PUBLIC_IP_LOOKUP` y `ALLOW_NULL_ORIGIN`. Usa `.env.example` como referencia.

## Android (APK)

En la misma Release que el ZIP de Windows viene `IES-Craft.apk`, la app para móvil (proyecto Capacitor en `android/` + página local en `android-app/`; la compila el workflow `apk-android.yml`).

Instalación: descarga el APK en el móvil, permite instalar desde orígenes desconocidos y ábrelo. La primera vez te pide **la dirección del portal de tu PC**: es la que el portal muestra en su lateral («Esta red: http://192.168.x.x:3000»); escribe solo la IP y el puerto, por ejemplo `192.168.1.132:3000`. Al guardar, la app abre el portal directamente en la pestaña 26.2 contra el servidor de tu PC (en el PC deben estar en marcha el portal y las opciones 13 y 14 del menú). El móvil y el PC tienen que estar en la misma WiFi. Para cambiar la dirección (p. ej. si cambia la IP del PC), usa el botón «⚙ Servidor» dentro de la app.

Notas: el APK va firmado con la clave debug (uso personal); al instalar una versión nueva, si Android protesta por la firma, desinstala antes la anterior. El cliente zeus 26.2 es pesado y en móviles modestos puede ir lento; la pestaña 1.8.8 del portal es mucho más ligera. Para compilarlo en local hacen falta Node, Java 17 y el Android SDK (`npm run android:apk`).

## Seguridad y uso educativo

Este proyecto está pensado para una **red autorizada por el centro**, no para eludir filtros o controles. Publica el portal solo en la red interna, VPN o detrás del sistema de identidad del instituto. No expongas directamente Paper ni el puerto 8082. La única excepción documentada es temporal y doméstica: un túnel SSH gratuito (Pinggy) que abre solo el portal sin tocar el router; ver la sección del túnel en [`network/README.md`](network/README.md). No lo uses en la red del centro.

Los backends generados usan loopback y la whitelist **desactivada por defecto**: se activa en la consola de Paper con `whitelist on`, tras autorizar cada nombre con `whitelist add NOMBRE`. `online-mode=false` forma parte de la arquitectura Eaglercraft y **no sustituye autenticación**. El perfil 1.12.2 incluye AuthMe con valores endurecidos respecto a la plantilla, pero deben revisarse; el 1.8.8 no instala AuthMe automáticamente y es solo para pruebas aisladas. Configura autenticación, whitelist, límites, actualizaciones, copias de seguridad y tratamiento de datos conforme a la política del centro.

---

Proyecto educativo independiente. No afiliado a Mojang ni Microsoft. Eaglercraft, Minecraft y los demás componentes pertenecen a sus respectivos autores.
