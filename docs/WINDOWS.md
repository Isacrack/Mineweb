# Guía rápida para Windows

## 1. Solo portal y mundos locales

Requisitos: Windows 10/11 y **Node.js 20 o superior**. No hace falta instalar Minecraft Java para usar el cliente web.

1. Descomprime todo el ZIP en una carpeta sin permiso de solo lectura.
2. Haz doble clic en **`INICIAR-WINDOWS.bat`**.
3. Si faltan dependencias, el lanzador ejecuta `npm ci`. Deja la ventana abierta y abre **http://localhost:3000** cuando aparezca el mensaje de disponibilidad.
4. Pulsa **Ctrl+C** en esa ventana para detener el portal.

Si aparece `ERR_MODULE_NOT_FOUND: Cannot find package 'express'`, las dependencias no están instaladas. Abre CMD en la carpeta raíz y ejecuta:

```bat
npm ci
npm run check
npm start
```

Si `npm ci` falla por la red o el proxy autorizado, revisa el error; como alternativa puede probarse `npm install`, seguido de `npm run check` y `npm start`. No basta con que `npm run check` funcione si `node_modules` está incompleto.

**Node en zip (sin instalar):** vale igual. Descomprime `node-v…-win-x64.zip` dentro de esta carpeta del proyecto: los `.bat` detectan automáticamente las carpetas `node`, `nodejs` o `node-v*-win-x64` que haya junto a ellos y las usan sin tocar el PATH del sistema. Alternativa: añade la carpeta descomprimida al PATH de usuario (*Variables de entorno → Path → Nuevo*) y reabre CMD. En ambos casos `node --version` tiene que dar 20 o superior. Esas carpetas están en `.gitignore`: no se suben a git. Y si no quieres montar nada a mano, el ZIP completo de la última [Release](https://github.com/Isacrack/Quenq-server/releases) ya trae esa carpeta `node\`, las dependencias, el servidor 1.12.2 la 26.2 y todas las versiones extra del cliente preinstaladas (cliente zeus, Paper 26.2 con su puente y los HTML de 1.5.2, 1.12.2 y WASM-GC en `public\client\`): descomprimir y doble clic en `INICIAR-WINDOWS.bat`. La puesta en marcha de la 26.2 está en `network/README.md` (en Windows, opciones **10**, **13** y **14** de `SERVIDORES-WINDOWS.bat`).

El portal por sí solo no inicia Paper. Los mundos locales del navegador pueden probarse aunque el backend aparezca «Sin conexión».

## 2. Preparar los servidores

Si descargas el ZIP completo de la última [Release](https://github.com/Isacrack/Quenq-server/releases), la instancia `paper1122/supervivencia` ya viene instalada y verificada (Paper, plugins y configuración, con `eula=false` hasta que aceptes): no tienes que ejecutar el paso de descarga/preparación; te basta Java 17+ y arrancar con la opción **5** (o el `start.bat` de esa instancia). Sin ese ZIP, prepara la instancia en CMD como sigue.

Instala **Java 17 o superior** y comprueba en CMD:

```bat
java -version
node --version
```

Haz doble clic en **`SERVIDORES-WINDOWS.bat`**:

- **1**: descarga, verifica y prepara Paper 1.12.2, perfil recomendado.
- **2**: prepara Paper 1.8.8, perfil experimental para plugins de esa API.
- **3/4**: copian plugins nuevos a una instalación ya preparada.
- **5/6**: abren el backend de Supervivencia del perfil elegido.
- **7**: verifica los hashes de las bases instaladas.
- **8**: abre las carpetas donde se colocan plugins.
- **9**: inicia solo el portal.
- **11**: activa la EULA de los mundos 1.12.2, con confirmación y sin iniciarlos.
- **12**: activa la EULA de los mundos 1.8.8, con confirmación y sin iniciarlos.

La primera preparación necesita descargar archivos. Si el proxy del instituto lo bloquea, sigue la caché manual descrita en `network/README.md`; no se debe saltar el filtro.

**No uses las opciones 5 y 6 a la vez**: ambos perfiles comparten el puerto 8082.

## 3. Revisión manual obligatoria

El instalador crea:

```text
network\instances\paper1122\supervivencia\
```

o la equivalente `paper188`. En cada carpeta:

1. Lee `SEGURIDAD.txt` y revisa `server.properties`.
2. Revisa los plugins y, en 1.12.2, `plugins\AuthMe\config.yml`.
3. Lee la EULA en https://www.minecraft.net/en-us/eula.
4. Inicia con `SERVIDORES-WINDOWS.bat` (opción 5 o 6) o con el `start.bat` del mundo. CMD mostrará los `eula.txt` pendientes y preguntará:

   ```text
   Escribe SI ACEPTO LA EULA para activar los mundos listados (Enter cancela):
   ```

   Escribe **`SI ACEPTO LA EULA`** solo si eres responsable autorizado, la has leído y la aceptas. Pulsa Enter o escribe otra cosa para cancelar: **no se modificará ningún archivo y el servidor no se iniciará**.
5. Después de confirmar se guarda el original como `eula.txt.before-acceptance`. Como alternativa, puedes abrir `eula.txt` y cambiar manualmente `eula=false` por `eula=true`. Mientras siga en `false` y canceles la pregunta, Java no se ejecutará. Para activar solamente la EULA sin arrancar, usa la opción **11** (1.12.2) o **12** (1.8.8); tienen la misma pregunta y cancelación segura.

La whitelist viene **desactivada** por defecto. Con la consola de Paper abierta, autoriza cada nombre con `whitelist add NOMBRE` y actívala cuando quieras con `whitelist on` (`whitelist off` la desactiva de nuevo). Para apagar el mundo correctamente escribe **`stop`** y espera a que termine; no cierres la ventana a la fuerza.

## 4. Añadir un plugin de Modrinth

Ejemplo para un plugin revisado compatible con Paper 1.8.8 en `supervivencia`:

1. Detén Paper con `stop` y haz una copia de `network\instances\paper188\supervivencia`.
2. Comprueba que el archivo es un **plugin Paper/Spigot/Bukkit 1.8.8 de servidor**, no un mod Forge/Fabric de cliente. Revisa Java, dependencias y licencia.
3. Copia su JAR y los JAR de sus dependencias en:

   ```text
   network\plugins\Paper-1.8.8\supervivencia\
   ```

4. En `SERVIDORES-WINDOWS.bat` usa la opción **4**, o ejecuta en CMD:

   ```bat
   node scripts\server-setup.js --profile paper188 --plugins-only --instance supervivencia
   ```

5. Inicia solo ese backend desde su carpeta con `start.bat`. Revisa errores y prueba login, carga de chunks, movimiento, bloques, inventario, chat y reinicio.

Para el perfil recomendado utiliza `Paper-1.12.2`, `--profile paper1122` y la opción 3. **La etiqueta 1.8.8 no garantiza que funcione**: hacen falta el nombre/enlace del plugin y una prueba concreta. El instalador no descarga dependencias desconocidas ni sobrescribe plugins base.

## 5. Memoria, red y solución de problemas

El backend usa `-Xms512M -Xmx2048M` de forma predeterminada, más Node, navegador y Windows. Reduce `max-players` y `view-distance` en `server.properties` si el equipo se satura; las plazas mostradas en la web no garantizan capacidad real.

| Mensaje | Qué revisar |
|---|---|
| `'node' no se reconoce` | Instala Node.js 20+ y reabre CMD, o descomprime el zip portable como carpeta `node` junto a los `.bat` (ver **Node en zip** arriba) y vuelve a abrirlos. |
| `Cannot find package 'express'` | Ejecuta `npm ci`; después `npm run check` y `npm start`. |
| `npm ci` falla | Revisa conectividad, proxy autorizado, DNS y el mensaje completo; prueba `npm install` si corresponde. |
| `'java' no se reconoce` | Con el ZIP completo no hace falta instalar Java: los lanzadores usan el portable de las carpetas `java17\`/`java25\`. Desde el código git, instala Java 17+/25, reinicia CMD o configura `JAVA_HOME`/`IES_CRAFT_JAVA`. |
| El script muestra la pregunta de EULA | Lee el enlace; escribe `SI ACEPTO LA EULA` solo si la aceptas, o pulsa Enter para cancelar sin cambios. También puedes editar `eula.txt` manualmente. |
| `El archivo no contiene una EULA reconocible` | Actualiza `SERVIDORES-WINDOWS.bat` y `scripts\eula-tool.js` desde el último ZIP. Como solución manual, abre el `eula.txt` indicado, selecciona todo y escribe una sola línea `eula=false` (o `eula=true` solo si ya la aceptaste). Guarda como **UTF-8**, con el nombre exacto `eula.txt`, y repite la opción 11 o 12. |
| `Port already in use` / puerto ocupado | Detén el otro perfil o proceso; no uses 1.12.2 y 1.8.8 simultáneamente. Si es el puerto `3000` del portal, ya hay un portal abierto en otra ventana: entra en `http://localhost:3000` o para aquel con Ctrl+C. |
| `UnsupportedClassVersionError … class file version 61.0 … up to 52.0` al cargar plugins | Tu `java` por defecto es Java 8 y EaglerXServer/ViaVersion de estos perfiles están compilados para Java 17+. Usa el Java 17+ portable del paquete (carpeta `java17\`) o instala un JDK 17+ y arranca esa instancia con `set IES_CRAFT_JAVA=C:\ruta\jdk-17\bin\java.exe` antes de `.\start.bat` (o ajusta `JAVA_HOME`), sin tocar el EULA ya aceptado. |
| Un plugin no carga | Lee la primera excepción de la consola; comprueba API, Java y dependencias. Restaura la copia si hace falta. |
| `End of stream` en el navegador | Reduce visión, revisa Wi-Fi/WSS, límites de EaglerXServer y el gateway. |
| No entra un jugador | Revisa whitelist, AuthMe y logs; no desactives autenticación para «arreglarlo». |
| Entra pero no se mueve | Haz clic dentro del juego para darle el foco (WASD/Espacio). En el perfil 1.12.2, AuthMe congela al jugador sin registrar: en el chat, `/register clave clave` la primera vez y `/login clave` después. |
| Otro dispositivo no abre el portal por LAN | Que use la dirección `192.168.x.x:3000` que imprime el servidor (no `localhost` ni la IP pública), en la misma red sin aislamiento de clientes, y permite a Node en el Firewall de Windows (red privada). El `.bat` ya escucha en `0.0.0.0`; si arrancas con `npm start` tampoco lo limites con `HOST=127.0.0.1`. |

Para acceso desde Chromebooks u otros equipos no basta con abrir el puerto: configura HTTPS/WSS, cortafuegos, redes autorizadas y el despliegue de `docs/DESPLIEGUE.md`. El gateway no es un proxy abierto.
