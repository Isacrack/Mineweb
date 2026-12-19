# Móvil: jugar, APK y «servidor desde el teléfono»

Hay tres cosas distintas que conviene no mezclar:

| Qué quieres | Cómo |
|---|---|
| Jugar en el móvil ya, sin compilar nada | **PWA / navegador** (abajo) |
| Una app «Quenq Server» instalable en Android | **APK** de `android/` (WebView) |
| Que el *servidor* corra en el propio teléfono | **Modo «Servidor en este móvil» de la APK** o **Termux** (portal + demo, abajo) |

> La APK es el **cliente** para jugar/ver el servidor desde el móvil y, además, puede **servir el portal + demo desde el propio teléfono** (menú «Servidor en este móvil»). El servidor completo (portal + backends Paper) sigue corriendo en el PC o VPS de siempre: un teléfono no es un buen anfitrión para tres servidores Paper con Java (RAM, batería, calor y paquetes ARM antiguos). Lo que sí puede hacer un teléfono —con la APK o con Termux— es servir el **portal + demo** para que otros dispositivos de la misma WiFi entren a jugar la demo desde su IP.

## 1. En el navegador (sin APK): PWA instalable

El portal ya es responsive y es una **PWA** (`public/manifest.webmanifest` + service worker):

1. En el PC arranca el servidor (`INICIAR-WINDOWS.bat` o `npm start`) y anota la IP que imprime la consola.
2. En el móvil (misma WiFi/red) abre en Chrome `http://<IP>:3000/play`.
3. Menú de Chrome → **«Instalar aplicación»** (o «Añadir a pantalla de inicio»). Queda un icono «Quenq» como una app más, a pantalla completa, y la demo se puede abrir sin conexión gracias a la caché del service worker.

Controles en móvil de la demo: botones ◀ ▶ ▲ en pantalla + selector **⛏ Romper / 🧱 Colocar** (tocar un bloque rompe o coloca según lo elegido) y paleta de bloques de 44px. Con el cliente completo de EaglercraftX instalado en el servidor, sus propios controles táctiles aparecen dentro del juego.

## 2. APK (`android/`): compilar en GitHub (sin Android Studio) ⭐

El repo incluye el workflow **`.github/workflows/android-apk.yml`**: GitHub pone Java 17 + Android SDK en un runner y compila la APK por ti. No necesitas Android Studio en tu PC.

- **Descargar la APK ya compilada**: en la pestaña **Releases** del repo está `quenq-server.apk` (firmada con clave *debug* de CI: se instala en el móvil sin problemas; no sirve para Play Store, que exige tu propio keystore). Copia el archivo al teléfono e instálalo.
- **Compilar una nueva versión**: pestaña **Actions → Android APK → Run workflow** (elige la rama que quieras; si rellenas `release_tag`, p. ej. `v1.0.0`, además crea la Release con el APK). Cada push a `main`/a la rama de trabajo también compila y deja el APK como **artefacto descargable** de la ejecución (90 días).
- **Publicar una Release**: crea una etiqueta `v*` (p. ej. `v1.0.0`) apuntando al commit que quieras; el workflow compila y adjunta `quenq-server.apk` a la Release automáticamente.

En el primer arranque la app pide la dirección de tu servidor (la IP que imprime la consola del PC) y la recuerda; se cambia desde el menú ⋮ sin recompilar.

### Alternativa: compilar en tu PC con Android Studio

Este entorno de desarrollo no tiene Java ni Android SDK, así que el `.apk` tampoco se compila aquí; si prefieres hacerlo en local:

1. Instala **Android Studio** (incluye SDK 35 y JDK 17).
2. Abre la carpeta **`android/`** del repo como proyecto. Android Studio sincroniza Gradle (descarga AGP/Kotlin la primera vez) y genera el wrapper si hace falta.
3. (Opcional) Cambia `DEFAULT_SERVER_URL` en `android/app/build.gradle.kts` por la IP de tu PC. En realidad ni hace falta: la primera vez que abras la app pide la dirección y la recuerda.
4. **Build → Build APK(s)** → el archivo queda en `android/app/build/outputs/apk/debug/app-debug.apk`.
5. Copia el APK al móvil e instálalo (permite «instalar apps de orígenes desconocidos» solo para este archivo). La app es una WebView a pantalla completa, sin dependencias: pide `INTERNET`, permite tráfico claro (`http://` de tu red local) y soporta pantalla completa dentro del juego.

Para publicar una versión *release* firmada necesitarás tu propio keystore (Build → Generate Signed Bundle/APK); el debug sirve para tu clase sin tienda.

En la app: menú ⋮ → **Cambiar servidor…** (para poner otra IP/dominio sin recompilar) y **Recargar**.

### Modo «Servidor en este móvil» (hostear desde la APK)

Sin salir de la app: menú ⋮ → **Servidor en este móvil** (también está en el diálogo inicial de la IP). La APK levanta un mini servidor HTTP integrado (`PhoneServer.kt`, puerto 3000) que sirve el portal y la demo **desde el propio teléfono**, e imprime en pantalla las URLs para otros dispositivos:

```text
Página: http://192.168.1.42:3000/
Jugar:  http://192.168.1.42:3000/play
```

- Otros PC/móviles de la misma WiFi pueden abrir esas direcciones mientras la app esté abierta (no lo cierres; la pantalla puede bloquearse pero el proceso sigue en segundo plano hasta que Android lo mate).
- Los archivos servidos son la copia de `public/` sincronizada en `assets/web` al compilar (en CI lo hace el workflow; en local, `sh scripts/sync-android-assets.sh`, ignorado por git).
- Alcance: portal + demo + estado «sin conexión» de los backends. El multijugador real con cliente EaglercraftX y los tres mundos Paper necesita el portal del PC/VPS (gateway en `/ws/...`); el modo del teléfono no sustituye eso, pero permite «montar el servidor» y jugar la demo en clase sin ningún PC.

### ¿Por qué en el móvil solo sale la demo 2D? Qué hace falta para Eaglercraft multijugador

Si en el móvil `/play` abre la **demo 2D** en vez del juego de Eaglercraft, casi siempre es una de estas dos cosas:

- El portal que estás mirando está servido **desde el propio teléfono** (modo «Servidor en este móvil» de la APK o Termux). Ahí nunca hay cliente original: la APK no lo incluye (no cabe en git ni en la APK) y ese modo es **solo portal + demo a propósito**. `/play` lo avisa con un banner propio.
- El cliente original **no está instalado en el PC/VPS** que sirve el portal (falta el paso 1 de «Activar el multijugador real» del README).

Para jugar a **Eaglercraft multijugador desde el móvil** hacen falta las cuatro piezas, todas en el PC/VPS (el móvil solo pone el navegador/WebView):

1. **Cliente original instalado en el servidor**: en el PC/VPS, `npm run download:client:wasm` y, para móviles/WebViews antiguos, también `npm run download:client:js`. Queda en `public/client/wasm|js/` y el portal lo sirve en `/client/`. Reinicia el portal.
2. **Backend arrancado**: Paper + EaglerXServer corriendo en ese PC (`npm run setup:backends` + scripts de arranque, con Java). Sin backend, el cliente abre pero Multijugador no conecta. Cada mundo es un proceso Paper (Lobby/Supervivencia/Creativa).
3. **Abrir en el móvil la dirección del PC**, no la del teléfono: `http://IP-del-PC:3000/play` (en la APK: menú «Cambiar servidor»). Si el portal va por HTTPS, la dirección del servidor dentro del juego debe ser `wss://…` (el navegador bloquea `ws://` desde HTTPS).
4. **Dentro del juego**: Multijugador → Añadir servidor → pega la dirección que muestra la página `/play` (p. ej. `ws://192.168.x.x:3000/ws/lobby`).

Notas de móvil: la build **WASM-GC** necesita un Chromium/WebView reciente y bastante RAM; `/play` detecta si tu WebView soporta WASM-GC y, si no, baja solo a la variante **JS** (más lenta, pero arranca en casi todo). Mantén actualizado «Android System WebView»/Chrome para mejores resultados. La demo 2D sigue ahí para móviles flojos o sin red.

## 3. «Hacer el server desde ahí»: Termux en el teléfono

Si quieres que el **portal** lo sirva el propio móvil:

1. Instala **Termux** desde F-Droid o su GitHub oficial (la versión de Play Store está abandonada).
2. En Termux, clona el repo y ejecuta el script de un comando (instala Node si falta, `npm ci` y arranca en `0.0.0.0:3000`):
   ```bash
   git clone <URL-de-tu-repo> quenq-server   # o copia la carpeta al teléfono
   cd quenq-server && sh scripts/host-termux.sh
   ```
   El script es `scripts/host-termux.sh`; equivale a `pkg install nodejs git && npm ci && npm start`, y la consola imprime la IP del teléfono para otros dispositivos.
3. Abre en el navegador del teléfono `http://127.0.0.1:3000/play` (o la APK/PWA apuntando a esa dirección): la demo funciona igual, guardada en el propio teléfono.
4. Con el móvil en la misma WiFi, otros dispositivos pueden entrar con la IP que imprime la consola, como con un PC. Mantén Termux abierta (recomendado: sin optimizar la batería para Termux en los ajustes de Android) mientras haya jugadores.

Limitaciones honestas: sin Java ARM adecuado no prometemos los backends Paper en el teléfono (Paper 1.12.2/1.8.8 son de la era Java 8; en PC/VPS con Java 8–11 sí encajan). Termux + portal + demo es la parte que funciona en el móvil; el multijugador serio sigue en PC/VPS.

## Los 3 mundos: Lobby, Supervivencia y Creativa

Cada tarjeta del portal es un **servidor Paper independiente** (proceso, carpeta `network/instances/<perfil>/<mundo>/`, mundo y datos de jugador propios). Eliges uno en el portal al jugar; no hay viaje entre mundos dentro del juego (para eso haría falta un proxy tipo BungeeCord, no incluido). El gateway expone cada uno en su ruta pública:

| Mundo | Ruta pública | Backend (local) | Modo de juego | Notas |
|---|---|---|---|---|
| Lobby | `/ws/lobby` | `127.0.0.1:8081` | Aventura (`gamemode=2`) | Punto de encuentro; spawn protegido, sin PvP |
| Supervivencia | `/ws/supervivencia` | `127.0.0.1:8082` | Supervivencia (`gamemode=0`) | PvP desactivado, dificultad fácil |
| Creativa | `/ws/creativa` | `127.0.0.1:8083` | Creativa (`gamemode=1`) | Mundo **plano** para construir sin límites |

Comparten configuración base: `max-players` = capacidad de `config/servers.json`, PvP off, RCON/query off, 4 chunks de visión y la EULA automática de este repo. Los plugins que copies con el menú (opciones 3/4) se copian a los tres mundos sin sobrescribir versiones distintas.
