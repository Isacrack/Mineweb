# Red Minecraft para el portal

El ZIP incluye un instalador para un backend privado —`supervivencia`— y carpetas separadas para plugins de servidor. **No incluye los JAR de Paper ni plugins adicionales de Modrinth**: el instalador descarga artefactos fijados en [`manifest.json`](manifest.json) y comprueba su tamaño y SHA-256.

## Perfiles y compatibilidad

| Perfil | Base | Cuándo usarlo | Estado |
|---|---|---|---|
| `paper1122` | Paper 1.12.2 + EaglerXServer 1.1.1 + ViaVersion/ViaBackwards/ViaRewind + AuthMe | Perfil recomendado para el cliente EaglercraftX 1.8.8 y plugins que declaren **Paper/Spigot 1.12.2** | Instalación y hashes probados; multijugador real pendiente |
| `paper188` | Paper 1.8.8 build 445 + EaglerXServer 1.1.1 | Plugins que declaren específicamente **Paper/Spigot 1.8.8** | **Experimental**; instalación y hashes probados, runtime y plugins pendientes |

Plugins base del perfil recomendado `paper1122`: además de los de la plantilla (EaglerXServer, ViaVersion/ViaBackwards/ViaRewind y AuthMe), las instalaciones nuevas incluyen **EssentialsX** (con EssentialsXChat y EssentialsXSpawn), **SkinsRestorer**, **Multiverse-Core**, **Vault**, **LuckPerms** y **WorldEdit**, descargados con tamaño y SHA-256 fijados desde sus fuentes oficiales (ver `manifest.json`; el perfil mezcla archivos del paquete plantilla con descargas URL verificadas). Vault es el puente de permisos/economía que usan EssentialsX, LuckPerms y Multiverse. Multiverse-Core es la 2.5.0 para 1.12.2 (los Multiverse modernos exigen 1.13+), descargada del archivo oficial que el mantenedor enlaza en BukkitDev; LuckPerms 5.4.145 y WorldEdit 6.1.9 vienen de Modrinth (WorldGuard y CoreProtect no tienen build para 1.12.2 y quedan fuera). Como el asset antiguo de Vault no publica digest, su SHA-256 —y el de Multiverse/LuckPerms/WorldEdit— se calculó sobre el archivo oficial al fijarlo en el manifiesto; el instalador verifica tamaño y hash en cada descarga. La whitelist se genera **desactivada**: actívala en la consola de Paper con `whitelist on` tras autorizar nombres con `whitelist add NOMBRE`. SkinsRestorer necesita salida a Internet del servidor para consultar perfiles de Mojang/MineSkin, y en clientes EaglercraftX la apariencia visible puede seguir mandándola el perfil del cliente/EaglerXServer. Ambos exigen el Java 17+ ya requerido por el perfil; su runtime en Paper 1.12.2 debe probarse en la instancia antes de darlo por verificado. En una instancia ya creada, el instalador no sobrescribe: copia los JAR nuevos a `plugins\` con Paper detenido (URL y hash en el manifiesto), cambia `white-list=true` por `white-list=false` en `server.properties` si quieres la whitelist desactivada, y reinicia.

Uso rápido de los plugins de administración (requieren ser operador: en la consola de Paper, `op NOMBRE`): Multiverse-Core crea mundos con `/mv create NOMBRE normal`, lista con `/mv list` y teletransporta con `/mv tp NOMBRE` (al primer arranque importa los mundos que ya existan). LuckPerms gestiona permisos y grupos, p. ej. `/lp user NOMBRE permission set CLAVE` o `/lp creategroup GRUPO`. WorldEdit edita construcciones: `//wand`, `//set BLOQUE`, `//copy`, `//paste`. Vault no tiene comandos: es el puente entre plugins. Todo esto está pendiente de prueba en el servidor real: si un plugin no carga, revisa `logs/latest.log` y quítalo de `plugins\` con Paper detenido.

La skin del jugador en la 1.8.8 es la del **perfil del cliente** (menú del juego → *Edit Profile*): se aplica al modelo 3D en tercera persona (F5) y EaglerXServer la comparte con el resto de jugadores Eaglercraft. El portal activa `allowFNAWSkins` para que también estén disponibles las skins FNAW 3D de alto polígono (más pesadas; el servidor puede desactivarlas en su configuración). Ojo: el *username* del perfil es el nombre de login; si ya tienes cuenta AuthMe registrada, debe coincidir con ella.

### Servidor 26.2 propio (LAN): puente + Paper 26.2

La 26.2 **no** entra en el Paper 1.12.2 de Supervivencia (EaglerXServer solo admite clientes 1.5.2/1.8/1.12.2), pero el proyecto incluye un servidor 26.2 propio para la misma red: el puente WebSocket de [`../bridge262/`](../bridge262/README.md) (protocolo 776, código MIT vendorizado y auditado) delante de un **Paper 26.2** en [`../server262/`](../server262/start.bat) (Java 25, `online-mode=false`, puerto 25565 solo en loopback). Es un servidor aparte de Supervivencia, **sin** los plugins del perfil 1.12.2.

| Cliente en `/play` | Servidor | Plugins |
|---|---|---|
| **1.8.8** | `paper1122` (recomendado) o `paper188` | Paper/Spigot según perfil (ver tabla superior) |
| **26.2 (zeus)** | `bridge262` + Paper 26.2 en `server262/` | NombreVisible (ver [`plugins-src/nombre-visible`](../plugins-src/nombre-visible/README.md)): al entrar pregunta qué nombre mostrar a todos y lo pone en chat, lista Tab, sobre la cabeza y en entrada/salida/muerte; y SkinsPersonalizadas (ver [`plugins-src/skins-personalizadas`](../plugins-src/skins-personalizadas/README.md)): tu skin PNG 64x64 guardada por UUID con `/skin` (desde la carpeta del servidor o una URL), sin zona Guest_. Los plugins de 1.12.2 no funcionan en 26.2 |

Puesta en marcha resumida (detalle y límites en [`../bridge262/README.md`](../bridge262/README.md)). En Windows, `SERVIDORES-WINDOWS.bat` lo hace todo con tres opciones: **10** instala lo que falte (cliente 26.2 y Paper), **13** arranca Paper 26.2 en su propia ventana (pregunta la EULA la primera vez, con confirmación expresa) y **14** arranca el puente en la suya:

1. `npm run server262:download` (raíz del repo) deja Paper 26.2 en `server262/server.jar`, o descárgalo a mano desde papermc.io. En el ZIP completo de Releases el cliente 26.2 (`public/client/v262/`) y el `server.jar` ya vienen instalados, y el puente no necesita dependencias (solo Node): estos pasos son para instalaciones desde git.
2. Arranca `server262\start.bat` con Java 25 (el portable `java25\` del ZIP si existe, o `IES_CRAFT_JAVA`), acepta la EULA la primera vez y espera al `Done`.
3. Arranca `bridge262\start-bridge.bat` (escucha `ws://0.0.0.0:8081` → `127.0.0.1:25565`).
4. Portal con `npm start` como siempre; tras actualizar, Ctrl+F5 en `/play` (la CSP de la 26.2 ya autoriza `ws://<host-del-portal>:8081`).
5. Jugadores: Multijugador del cliente zeus → añadir servidor con la dirección que la pestaña 26.2 del portal ya muestra calculada (botón «Copiar dirección»); en el mismo PC es `ws://localhost:8081`. La lista la guarda el propio juego, por eso se añade una sola vez. El cliente arranca en español, trae Edit Profile en su pantalla inicial (nombre y aspecto) y cambia la perspectiva con F4 o F5.

Mods Lua para la 26.2 (p. ej. nombre visible y skin locales): [`../zeus-mods/`](../zeus-mods/README.md).

Con `online-mode=false` los nombres no llevan contraseña: solo para una LAN de confianza, y no exponerlo a Internet.

### ¿Cómo consigo la dirección WSS para la 26.2?

No la genera tu PC ni este proyecto: **la publica el servidor 26.2 al que quieras entrar** (su comunidad o administrador). La única dirección `ws(s)://…/gateway/…` que sirve este portal es la de **Supervivencia**, y solo funciona con el cliente **1.8.8**, no con la 26.2.

Para entrar a un servidor 26.2 desde la pestaña 26.2:

1. Abre **Multijugador** dentro del cliente 26.2.
2. Elige uno de los servidores que ya trae su menú, o pulsa «Añadir servidor» y pega la dirección `wss://…` exacta que te haya dado ese servidor.

Si te dan una dirección y el cliente no conecta a través del portal, puede estar bloqueada por la red del centro o por la política de conexiones (`connect-src`) del portal. El responsable puede autorizar ese origen concreto en [`../config/servers.json`](../config/servers.json) —solo el origen, sin ruta— y reiniciar Node:

```json
"additionalConnectSources": ["wss://servidor-26-2.ejemplo.net"]
```

Sin esa autorización, la 26.2 sigue funcionando en modo individual («Un jugador») dentro del navegador.

Si el servidor 26.2 es el **propio** (`../bridge262/` + Paper 26.2), no hace falta esa autorización manual: la dirección se la pone el administrador del centro, `ws://IP-del-PC:8081`, y la CSP de `/client/v262/` ya autoriza automáticamente ese origen para el host desde el que se abrió el portal.

### LAN en la 26.2: mundos compartidos, no el Paper de Supervivencia

La 26.2 no entra en el Paper de este proyecto, pero su cliente sí puede compartir un mundo con otros dispositivos de tu red mediante su función de **mundo compartido** (señalización por un relay conocido y tráfico WebRTC entre navegadores):

1. Anfitrión, en la pestaña **26.2**: «Un jugador» → abre o crea un mundo → pausa → **Invite / Start Shared World**. Si está en tu misma WiFi, déjalo no oculto para que salga en la lista LAN, o comparte el código directamente.
2. Invitado, también en **26.2**: **Multijugador → Direct Connect → Join Shared World** y escribe el código.
3. Los dos deben tener el **mismo relay** en «Network Settings» del cliente; si no coinciden, no se encuentran.

Para que esto funcione a través del portal, la ruta del cliente 26.2 (`/client/v262/`) autoriza en su CSP los relays conocidos de mundos compartidos (`relay.lax1dude.net`, `relay.deev.is`, `relay.shhnowisnottheti.me`, `relay.eaglercraft.net`, `relay.rohita.workers.dev`, `relay.webmc.xyz`, `relay.webmc.fun`); la ruta 1.8.8 no los incluye y sigue limitada al gateway/destinos configurados. Ten en cuenta que el relay es un servicio externo: hace falta salida a Internet hacia ese relay aunque los jugadores estén en la misma red, y ese mundo compartido es independiente de Supervivencia (mundo, jugadores e inventario no son los de Paper).

Una etiqueta «1.8.8» en Modrinth **no garantiza compatibilidad**. Un plugin escrito solo para la API 1.8.8 puede fallar en Paper 1.12.2, y uno para 1.12.2 no pertenece al perfil nativo 1.8.8. Comprueba siempre:

- loader **Paper/Spigot/Bukkit**, no solo Forge/Fabric ni BungeeCord/Velocity;
- versión exacta de la API y de Java;
- dependencias como ProtocolLib, Vault, LuckPerms o una base de datos;
- licencia, permisos, servicios externos y datos que almacena;
- comportamiento solo en servidor. EaglerXServer traduce la conexión web, pero no convierte mods de cliente ni garantiza paquetes personalizados.

Para garantizar un plugin concreto hacen falta su **nombre y enlace**, además de probarlo con el perfil elegido. No se ha incluido ningún plugin adicional sin esa revisión.

## Qué se ha comprobado

En la preparación de esta entrega se descargaron los artefactos, se verificaron sus SHA-256 y se ejecutó el instalador completo en carpetas temporales para los dos perfiles. Las 27 pruebas automáticas pasan. El arranque de Paper 1.8.8 con OpenJDK 21 llegó hasta el aviso de EULA y se detuvo; **no se aceptó la EULA, no se cargó un mundo y no se probó el login WebSocket ni ningún plugin de terceros**. Los `.bat` deben probarse también en el Windows del centro.

Fuentes fijadas:

- Plantilla recomendada: https://github.com/Eaglercraft-Templates/Eaglercraft-Server-Paper/tree/aa9feab237068076786f8b6268d537c83491ca3c
- EaglerXServer: https://github.com/lax1dude/eaglerxserver/releases/tag/v1.1.1 y https://modrinth.com/plugin/eaglercraftxserver
- Paper 1.8.8 build 445: https://fill.papermc.io/v3/projects/paper/versions/1.8.8/builds
- Documentación de EaglerXServer: Java 17 o superior; la API nativa de Spigot se desarrolla sobre Paper 1.12.2.

Son versiones antiguas. Antes de producción, revisa vulnerabilidades y versiones posteriores compatibles en una ventana de mantenimiento; no cambies un JAR sin actualizar también su hash revisado en el manifiesto.

## Inicio en Windows

1. Descomprime el ZIP y abre la carpeta raíz. Instala **Node.js 20+** y **Java 17+**. Para el perfil 1.8.8, Java 17 es el punto de partida prudente; que Java 21 llegue al aviso de EULA no demuestra que el mundo funcione.
2. Ejecuta `INICIAR-WINDOWS.bat` una vez para instalar las dependencias del portal con `npm ci`. Puedes detenerlo con Ctrl+C después de comprobar que abre `http://localhost:3000`.
3. Ejecuta `SERVIDORES-WINDOWS.bat`:
   - opción **1** para preparar el perfil recomendado 1.12.2;
   - opción **2** para preparar el experimental 1.8.8.
4. Revisa `SEGURIDAD.txt`, `server.properties` y la configuración de plugins de cada instancia en `network/instances/<perfil>/<mundo>/`.
5. Lee https://www.minecraft.net/en-us/eula. Al iniciar en Windows, CMD listará los mundos pendientes y pedirá **`SI ACEPTO LA EULA`**. Escríbela solo si tú, como responsable autorizado, la has leído y la aceptas. Enter o otra respuesta cancela **sin modificar ningún `eula.txt`**. Tras confirmar se guarda una copia `eula.txt.before-acceptance`. También puedes cambiar manualmente `eula=false` por `eula=true`. Ningún script la activa sin confirmación expresa. Las opciones **11** (1.12.2) y **12** (1.8.8) del menú permiten hacer esta activación sin iniciar los servidores.
6. Añade plugins antes de arrancar si los has revisado; consulta la sección siguiente.
7. Inicia los backends con la opción 5 o 6 del menú. En cada consola Java usa `whitelist add NOMBRE` para autorizar jugadores, `whitelist on` para activar la whitelist (viene desactivada) y `stop` para detener el mundo.
8. Inicia el portal con `INICIAR-WINDOWS.bat`. Mantén `school.setupMode` en `true` en `config/servers.json` hasta que login, chunks, movimiento, inventario, chat y reconexión hayan pasado las pruebas.

Los dos perfiles usan el puerto 8082: **no los ejecutes simultáneamente**. El lanzador de Windows arranca el portal en `0.0.0.0` (accesible desde tu LAN; Windows Firewall puede pedir permiso para Node la primera vez). Para limitarlo a este PC, arranca con `HOST=127.0.0.1`. Para acceso desde otros dispositivos hacen falta HTTPS/WSS, cortafuegos y control de acceso; consulta `docs/DESPLIEGUE.md`.

La memoria inicial del backend es 512 MB y la máxima 2048 MB, más Node y el sistema operativo. La capacidad de 40 plazas es un valor configurable, no una promesa de rendimiento; reduce jugadores y `view-distance` si hace falta.

## Inicio manual en Linux/macOS

```bash
npm ci
npm run check
npm run server:setup -- --profile paper1122
# Revisa seguridad, plugins y EULA en network/instances/paper1122/*/
./network/instances/paper1122/supervivencia/start.sh
# En otra terminal:
HOST=127.0.0.1 npm start
```

Para una sola instancia:

```bash
node scripts/server-setup.js --profile paper188 --instance supervivencia
node scripts/server-setup.js --verify
```

`IES_CRAFT_JAVA` puede contener la ruta al ejecutable Java; si no, en Windows se usa el portable del ZIP (`java17\` o `java25\` según el servidor) si existe, después `JAVA_HOME/bin/java` y al final `java` del PATH.

## Instalar plugins de servidor

Las carpetas de entrada están en `network/plugins/<perfil>/<mundo>/`. Solo admiten archivos `.jar` en el primer nivel; los documentos se ignoran y los enlaces simbólicos se rechazan.

1. Detén Paper con `stop` y haz una copia de la instancia.
2. Descarga el plugin y **todas sus dependencias** desde las fuentes oficiales. Revisa licencia y hash/firma publicados por el autor.
3. Copia los JAR en la carpeta correspondiente. No uses mods Forge/Fabric de cliente, resource packs ni shaders.
4. Copia los nuevos JAR a la instancia sin descargar la base:

   ```bash
   node scripts/server-setup.js --profile paper1122 --plugins-only --instance supervivencia
   node scripts/server-setup.js --profile paper188 --plugins-only --instance supervivencia
   ```

   En Windows también están las opciones 3 y 4 de `SERVIDORES-WINDOWS.bat`.
5. Arranca, revisa la consola y prueba login, mundo, bloques, inventario, chat, comandos y reinicio. La configuración generada queda en `network/instances/<perfil>/<mundo>/plugins/`.

También puedes copiar el JAR directamente en el `plugins` de la instancia generada, con Paper detenido. El instalador no sobrescribe EaglerXServer, ViaVersion, AuthMe ni una versión distinta ya existente. Para desinstalar, detén Paper, haz copia y retira el JAR y su configuración de forma controlada.

## Descargas mediante el proxy autorizado del centro

El instalador usa HTTPS y no intenta eludir filtros. Si la red escolar bloquea una descarga, un administrador puede descargar manualmente la URL indicada en `network/manifest.json` y guardarla en `network/.cache/` con el valor exacto de `cacheName`:

| Perfil | `cacheName` | Tamaño |
|---|---|---:|
| `paper1122` | `eaglercraft-server-paper-aa9feab237068076786f8b6268d537c83491ca3c.zip` | 77.282.554 bytes |
| `paper188` | `paper-1.8.8-445.jar` | 19.520.829 bytes |
| `paper188` | `EaglerXServer-1.1.1.jar` | 8.787.134 bytes |

Después repite el instalador: volverá a verificar tamaño y SHA-256 antes de usar la caché. El primer arranque de Paper puede descargar componentes adicionales de Mojang; para ello también necesita una salida autorizada o un procedimiento de mantenimiento del centro.

## Seguridad y red privada

- Los `server.properties` generados usan `127.0.0.1`, whitelist desactivada por defecto (se activa con `whitelist on` tras autorizar nombres), PvP desactivado, RCON/query desactivados y cuatro chunks de visión.
- `online-mode=false` forma parte de la arquitectura Eaglercraft; **la whitelist no sustituye autenticación**. No lo cambies sin rediseñar y probar todo el acceso.
- El perfil 1.12.2 incluye AuthMe con registro por IP, longitudes y hash endurecido respecto a la plantilla, pero sus valores deben revisarse. El perfil 1.8.8 **no instala AuthMe automáticamente** y es solo para pruebas aisladas.
- No expongas Paper ni el 8082 a Internet. El gateway del portal solo reenvía a destinos allowlist; no es un proxy web abierto ni sirve para saltarse controles del instituto.
- Haz copias cifradas de mundos y bases de autenticación, minimiza datos de menores y prueba las restauraciones.

## Acceso público sin abrir puertos en el router (túnel SSH de Pinggy)

Si la IP pública que imprime el portal no funciona desde Internet (sin reenvío de puertos en el router, CGNAT del operador, o sin la clave del router) y solo necesitas abrir el **portal en casa** para probar con amigos, puedes usar un túnel. Esto no es un despliegue público ni sustituye a [`../docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md): no lo uses en la red del instituto ni para saltarte controles.

Pinggy, en su plan gratis (sin cuenta ni tarjeta), usa el SSH que Windows 10/11 ya trae (`ssh.exe` en CMD). Pasos:

1. Arranca el portal como siempre (`INICIAR-WINDOWS.bat` o `npm start`) y comprueba en tu PC que carga `http://localhost:3000`.
2. Abre **otra** ventana de CMD en la raíz del repo y ejecuta:

   ```bat
   ssh -p 443 -R0:127.0.0.1:3000 free@a.pinggy.io
   ```

   Si ese servidor cierra la conexión al entrar, prueba el otro, con un usuario normal sin acentos ni espacios (el usuario de Windows a veces lleva acento, p. ej. `isaías`, y eso rompe la conexión):

   ```bat
   ssh -p 443 -R0:127.0.0.1:3000 TU_USUARIO@free.pinggy.io
   ```

   En Windows usa `127.0.0.1` en vez de `localhost` (fallo conocido del cliente SSH de Windows, según Pinggy). La primera vez pregunta por la huella del servidor: escribe `yes` solo si coincide con la oficial de Pinggy, `SHA256:nFd5rfJMGuZXvfeRzJ/BtT3TfksAxTWMajcrHRcI7AM`. Cuando pida contraseña, pulsa Enter o escribe cualquier texto; no hay contraseña real.
3. Pinggy imprime una URL pública `https://….pinggy…`. Pásasela solo a quien quieras que entre; ahí abre el portal y, para jugar, entra en `/play`. Mantén abiertas las dos ventanas (portal y túnel): si cierras cualquiera, la dirección deja de funcionar. Para cerrar el túnel, Ctrl+C en su ventana.

### Y el servidor 26.2: ¿qué IP pongo en el juego?

El túnel de arriba solo lleva el portal (puerto **3000**). El servidor 26.2 propio escucha el puerto **8081** (el puente) y la dirección a poner en Multijugador depende de dónde esté quien entra:

- **En el mismo PC:** `ws://localhost:8081` (y el portal abierto en `http://localhost:3000`).
- **En tu misma WiFi/red:** la IP local del PC, `ws://192.168.x.x:8081`. La ves al arrancar el portal (la dirección `http://192.168…:3000` que imprime) o con `ipconfig` en CMD (campo «Dirección IPv4» del adaptador Wi-Fi). Abre el portal con esa misma IP (`http://192.168…:3000/play`) y, si Windows pregunta por el firewall para Node, permite redes privadas.
- **Desde fuera de tu casa:** hace falta un **segundo túnel solo para el 8081** (el del portal no lleva el juego) o reenviar el puerto 8081 en el router hacia el PC, si tu conexión no tiene CGNAT. Con Pinggy: otro CMD con `ssh -p 443 -R0:127.0.0.1:8081 free@a.pinggy.io`; Pinggy imprime una dirección `tcp://…:puerto` y en el juego se pone `ws://` + ese host y puerto. La CSP de la página 26.2 ya autoriza cualquier dirección `ws/wss` para el puente, así que da igual que la del portal y la del juego no coincidan.

Límites y seguridad del plan gratis:

- Cada túnel dura 60 minutos y cada arranque da una URL nueva: si se corta, repite el paso 2 y comparte el enlace nuevo.
- Quien tenga la URL puede abrir el portal: no la publiques ni la compartas con desconocidos. El túnel solo expone el puerto 3000 del portal (el gateway de Supervivencia va dentro de ese mismo puerto, en `/gateway/supervivencia`); aun así, los controles del servidor (AuthMe, whitelist) siguen aplicando.
- Es una salida para casa y pruebas temporales. Para uso continuo o en un centro, despliega con HTTPS/WSS y control de acceso según [`../docs/DESPLIEGUE.md`](../docs/DESPLIEGUE.md).

Problemas típicos:

- `Connection closed by …` nada más dar la contraseña: el usuario no es válido para ese servidor (con acentos o espacios, o `free@` apuntando a `free.pinggy.io`). Prueba el otro comando de arriba.
- La URL funciona a ratos: suele ser que el túnel cumplió los 60 minutos o que se cerró su ventana. Crea uno nuevo y comparte su URL.
- En tu propio PC `localhost:3000` tampoco carga: el problema es el portal, no el túnel. Revisa su ventana; si dice que el puerto 3000 ya está en uso, no inicies un segundo `npm start`, entra directamente en `http://localhost:3000`.

## Verificación y aceptación

```bash
npm run check
npm test
node scripts/server-setup.js --verify
```

`--verify` comprueba los artefactos base; no certifica plugins añadidos ni su configuración mutable. `/api/status` solo comprueba TCP. Antes de desactivar `setupMode`, prueba desde un Chromebook autorizado cada mundo, un origen no autorizado (403), reinicio de backend, recuperación de copia y desconexión limpia.
