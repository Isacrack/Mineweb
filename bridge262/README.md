# Servidor 26.2 propio (LAN): puente WebSocket + Paper 26.2

Esto pone en marcha **un servidor Minecraft 26.2 para la pestaña 26.2 (zeus) del
portal**, en la misma red local. No sustituye a Supervivencia (esa sigue siendo
Paper 1.12.2 para la pestaña 1.8.8, con sus plugins): es un segundo servidor,
aparte, sin los plugins del perfil 1.12.2.

```
Jugador (navegador, pestaña 26.2 de /play)
  -- ws://IP-del-PC:8081 -->  bridge262/bridge.js (este puente, Node)
  -- TCP 127.0.0.1:25565 -->  Paper 26.2 (server262/, Java 25, online-mode=false)
```

El cliente zeus (protocolo **776**) no habla TCP: habla WebSocket. EaglerXServer no
admite la 26.2, así que entre el navegador y un Paper 26.2 hace falta un puente que
abra el WebSocket, reescriba el handshake/login al protocolo del servidor y traduzca
el flujo en ambas direcciones. Eso es exactamente `bridge.js`.

## Qué incluye esta carpeta

| Archivo | Qué es |
|---|---|
| `bridge.js` | El puente (Node, sin dependencias). Vendorizado del proyecto MIT de MadanaSnake (ver `LICENSE`); auditado al integrarlo, con parches locales documentados en su cabecera (loopback en `/api/config` y la inyección de skins de abajo). |
| `playerinfo-skin.js` | Inyecta la textura de la skin declarada por cada jugador en los paquetes Player Info Update que el puente reenvía, para que los demás la vean **sin plugin de servidor**. Solo reescribe si el paquete parsea exactamente como PlayerInfo (protocolo ≥768); ante cualquier duda lo deja intacto. |
| `skins-enlace.json` | (Se crea en tiempo de ejecución) `{ nombre: urlPng }` que escribe el portal cuando un jugador declara su skin al entrar. Está en `.gitignore`. |
| `package.json` | Marca esta carpeta como CommonJS: el repo raíz es ESM (`"type": "module"`) y el puente usa `require`. Sin esto no arranca. |
| `start-bridge.bat` / `start-bridge.sh` | Lanzadores con los valores de esta instalación (escucha LAN `0.0.0.0:8081` → `127.0.0.1:25565`, protocolo 776). |
| `LICENSE` | Licencia MIT del código original. |

No incluye el addon opcional de «online-mode» del proyecto original (authlib-injector
y autenticación propia): este servidor funciona en **modo offline**, pensado para una
LAN de confianza.

## Requisitos

- Node.js (el del resto del repo) en el PC servidor: `start-bridge.bat` detecta solo la carpeta `node\` portable del ZIP completo.
- **Java 25 o superior** para Paper 26.2 (Paper 26.1+ lo exige). El ZIP completo trae un JRE 25 portable de Temurin en `java25\` que
  `start.bat` usa si existe (y un JRE 17 en `java17\` para el Paper 1.12.2);
  si no, o si prefieres otro, se elige con `IES_CRAFT_JAVA` en la ventana.
- El cliente 26.2 en el portal: ya viene instalado en el ZIP completo de Releases; desde git, `npm run client:update:v262`.

## Puesta en marcha (PC servidor, Windows)

En Windows puedes hacerlo desde el menú de `SERVIDORES-WINDOWS.bat`: opción **10** (instalar lo que falte), **13** (Paper 26.2) y **14** (puente). Los pasos siguientes son el equivalente manual.

1. **Descarga el jar de Paper 26.2** en `server262/server.jar` (en el ZIP completo de Releases ya viene descargado: salta este paso; desde git, desde la raíz del repo):

   ```cmd
   npm run server262:download
   ```

   Verifica el SHA-256 incluido en la URL de PaperMC. Si la red lo impide, descárgalo
   a mano desde https://papermc.io/downloads/paper (versión 26.2) guardándolo como
   `server262\server.jar`.

2. **Arranca el servidor 26.2** (primera vez crea `server262\eula.txt` y se para;
   pon `eula=true` y vuelve a ejecutar hasta ver `Done`):

   ```cmd
   set IES_CRAFT_JAVA=C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot\bin\java.exe
   cd %USERPROFILE%\Desktop\Quenq-server\server262
   .\start.bat
   ```

   `start.bat` copia `server.properties.example` a `server.properties` si no existe
   (offline, puerto 25565 solo en loopback, survival). Ajusta la ruta de Java a tu
   carpeta JDK 25 real si difiere.

3. **Arranca el puente** (otra ventana; déjalo abierto):

   ```cmd
   cd %USERPROFILE%\Desktop\Quenq-server\bridge262
   .\start-bridge.bat
   ```

4. **Portal** como siempre (`npm start` en la raíz, si no está ya abierto). Tras
   actualizar el repo, recarga `/play` con **Ctrl+F5**: la política de conexiones
   de la pestaña 26.2 ya autoriza `ws://<host-del-portal>:8081` automáticamente.

5. **Jugadores**: en `/play`, pestaña **26.2**, dentro del juego:
   **Multijugador → Añadir servidor / Direct Connect** y como dirección
   `ws://IP-del-PC-servidor:8081` (en el mismo PC, `ws://localhost:8081`), con el
   nombre de su perfil de la 26.2.

La página del puente (http://localhost:8081 **en el PC servidor**) solo sirve para
comprobar estado con *Test Ping*: guardar cambios ahí exige estar en ese mismo PC
(loopback); desde la LAN la interfaz se ve pero no puede redirigir el puente.

## Puertos

| Puerto | Servicio | Alcance |
|---|---|---|
| 3000 | Portal (`/play`) | LAN (como hasta ahora) |
| 8081 | Puente 26.2 (`ws://`) | LAN |
| 8081 (túnel) | Puente 26.2 desde Internet | Solo con túnel TCP (Pinggy) o reenvío en el router: en el juego, `ws://<host-del-túnel>:<puerto>` |
| 25565 | Paper 26.2 (TCP) | Solo `127.0.0.1` (habla con el puente) |

## Límites honestos

- **`online-mode=false`**: el servidor acepta el nombre que diga cada cliente, sin
  contraseña. Cualquiera en la LAN podría usar el nombre de otro. Es el modo
  previsto para una red local de confianza; **no lo expongas a Internet**.
- **Protocolo exacto**: cliente y servidor tienen que ser ambos 26.2 (776). Un
  cliente 26.3 (777) no entra en este Paper 26.2, ni al revés; para 26.3 haría
  falta backend 26.3 y `MC_PROTOCOL=777`.
- **Sin plugins de Supervivencia**: AuthMe y demás plugins del Paper 1.12.2 no
  funcionan aquí. Los plugins propios para 26.2 (NombreVisible y SkinsPersonalizadas) vienen
  ya compilados en el ZIP de Releases en `server262/plugins/`; su arranque lo verifica el smoke test.
- **Solo LAN en claro (`ws://`)**: suficiente con el portal en `http://` dentro de
  la red local. Si algún día el portal se sirve por HTTPS público, el navegador
  bloqueará un `ws://` (contenido mixto) y haría falta el listener `wss://` del
  puente (puerto 8082) con un certificado de confianza: fuera del alcance LAN.

## Procedencia y verificación

`bridge.js` viene de [MadanaSnake/eaglercraft-bridgetcp](https://github.com/MadanaSnake/eaglercraft-bridgetcp)
(licencia MIT, ver `LICENSE`). Al integrarlo se auditó el código: sin `eval`, los
únicos procesos externos son `mkcert`/`openssl` con argumentos fijos y solo si se
activa el modo WSS (no usado aquí), y las salidas de red son únicamente las
conexiones TCP al servidor configurado. Parche local: `POST /api/config` exige
cliente loopback (en el upstream no lo tenía y, con la escucha en LAN, cualquiera
podría cambiar el destino del puente).

Comprobado en el entorno de desarrollo: arranque del puente, conversación
handshake/login contra un backend TCP falso (protocolo 776, UUID offline,
Login Acknowledged) y rechazo 403 a guardar configuración desde fuera de loopback.
Comprobado además en CI (workflow `smoke-262`): arranque real de Paper 26.2 con
Java 25, ping de protocolo TCP (776) y login completo por este puente hasta el
Login Success de Paper (`node scripts/smoke-test-262.js --i-accept-eula-test`;
es una prueba efímera que acepta la EULA solo en ese entorno y apaga todo al
terminar). El smoke test incluye además los plugins NombreVisible y SkinsPersonalizadas compilados y comprueba que Paper los habilita sin errores. Sigue pendiente la partida con el cliente zeus real en el navegador,
que se prueba en el PC del operador.
