# SkinsPersonalizadas (plugin para el servidor 26.2)

Otro plugin propio del servidor Paper 26.2 (hermano de NombreVisible): cada
jugador puede tener **su skin personalizada**, guardada por su UUID en el
servidor. Al entrar, el plugin reaplica tu skin (los demás jugadores la ven en
tu modelo); si no tienes ninguna guardada, no toca tu perfil y se ve la skin
por defecto del cliente.

## Zona Guest_ quitada

Este plugin **no tiene zona de invitados**: no crea ni aplica skins a perfiles
automáticos `Guest_…` ni guarda ninguna entrada con ese nombre (ajuste
`saltar-usuarios-guest: true` en `config.yml`; ponlo a `false` solo si un día
quieres permitirlos). Si tu navegación entra como `Guest_…`, entra con tu
nombre de usuario real y luego usa `/skin`: todo se guarda por tu UUID real.

## Subir tu skin (PNG)

La plantilla debe ser una skin de Minecraft de **64×64** (moderna) o **64×32**
(antigua), y el archivo no puede pasar de 1 MB. Tienes dos formas:

1. **Desde el PC servidor (carpeta):** copia tu PNG a
   `server262\plugins\SkinsPersonalizadas\skins\<TuNombre>.png` (con tu nombre
   de usuario exacto) y en el juego escribe **`/skin aplicar`**.
2. **Desde el chat (URL):** sube el PNG a cualquier alojamiento de imágenes y
   pega su **enlace directo** al `.png` con **`/skin <url-del-png>`**
   (p. ej. el enlace directo de ImgBB, no la página de la imagen).

Al aplicar, el plugin valida el PNG, lo guarda como `skins\<uuid>.png` y lo
recuerda en `skins.yml` para tus siguientes entradas. La primera línea del
chat te explica todo si escribes solo `/skin`.

## Desde el juego: el menú `/skin`

Escribiendo **`/skin`** en el chat se abre un menú dentro del juego (un cofre), pensado para meter y elegir la skin sin salir del juego:

- **Primera fila — skins preparadas del servidor:** cada PNG que el admin deje en `plugins/SkinsPersonalizadas/presets/` sale como una cabeza; un clic y te la pones (se guarda como tu skin). El nombre del archivo es el título que se ve.
- **«Usar mi PNG de la carpeta»:** aplica el PNG que ya subiste y está en `skins/<TuNombre>.png` (subido desde el portal de `/play` o copiado en el PC servidor).
- **«Pegar la URL de mi PNG»:** se cierra el menú y pegas en el chat el enlace directo a tu imagen; ese mensaje **no se publica** en el chat y solo se usa para descargar tu skin. Escribiendo `cancelar` (o `/skin cancelar`) se aborta.
- **«Modelo de brazos»:** alterna clásico/slim con un clic. **«Quitar mi skin»:** vuelve a la skin por defecto.

Y tu PNG llega al servidor de tres formas (todas se aplican luego con un clic en el menú):

1. **Desde la página del juego:** en `/play`, pestaña 26.2, la caja «Servidor 26.2 de este PC» tiene «Subir mi skin al servidor»: eliges el archivo con el selector del navegador, escribes tu nombre del juego y el portal lo deja en `skins/<TuNombre>.png`.
2. Pegando la URL directa al PNG en el chat: `/skin <url-del-png>`.
3. Copiándolo a mano en el PC servidor (lo de siempre).

Nota honesta: un servidor de Minecraft no puede abrir el selector de archivos de tu dispositivo dentro del cliente (el protocolo no tiene subida de archivos), por eso el archivo se elige en la página del portal —a un clic, con el juego abierto— y dentro del juego todo son clics en el menú.

## Comandos

| Comando | Qué hace |
|---|---|
| `/skin` | Muestra tu estado y cómo subir tu skin. |
| `/skin aplicar` | Registra el PNG de la carpeta `skins\<TuNombre>.png` (o reaplica el guardado) y lo pone en tu perfil. |
| `/skin <url-png>` | Descarga el PNG de esa URL (solo `http/https` directos a imagen), lo valida y lo guarda. |
| `/skin modelo clasico\|slim` | Elige el modelo de brazos (por defecto, clásico). |
| `/skin quitar` | Borra tu skin guardada y vuelves a la skin por defecto. |

Alias: `/piel`. Permiso: `skins.usar` (todos, por defecto).

## Cómo la descargan los demás clientes (`modo`)

Un servidor no puede incrustar el PNG dentro del perfil: la skin es una
**URL pública** (con o sin firma de Mojang) que el cliente de cada jugador
descarga. Hay dos modos en `plugins/SkinsPersonalizadas/config.yml`:

- **`modo: local` (por defecto, sin Internet).** El propio plugin sirve los
  PNG guardados en su puerto local (`puerto-local: 8092`) y tu perfil apunta a
  ellos **sin firmar**; en nuestro servidor offline (`online-mode=false`) los
  clientes lo aceptan. **`url-publica` vacía (o en `127.0.0.1`) se detecta
  sola**: el plugin usa la IP de LAN del PC servidor (p. ej.
  `http://192.168.1.50:8092`), que es la dirección que el navegador de cada
  jugador de tu red puede abrir para descargar tu skin. Si tus jugadores
  entran desde Internet (túnel), pon en `config.yml` la URL pública completa
  del túnel (`https://...`) hacia el `puerto-local`. Además, si el portal se
  abre por HTTPS y `url-publica` es HTTP de LAN, el navegador puede bloquear
  la textura: en ese caso usa `mineskin` o la URL HTTPS del túnel.
- **`modo: mineskin`.** El plugin sube el PNG a
  [MineSkin](https://api.mineskin.org/v2/generate) (integrado en el plugin)
  y guarda el par **valor + firma** que devuelve Mojang: todos los clientes
  descargan la skin desde `textures.minecraft.net`, también con túnel/HTTPS.
  Necesita salida a Internet del servidor. La clave API es **opcional**
  (`mineskin-api-key` en `config.yml`, de https://account.mineskin.org/keys);
  sin clave hay menos prioridad y límite de peticiones. El par firmado se
  cachea por UUID: no se vuelve a subir en cada entrada (solo al cambiar de
  PNG o de modelo).

Cambiar de modo se hace en `config.yml`, reiniciando Paper.

## Límites honestos

- **Tu propia vista puede tardar en refrescarse.** El servidor aplica la skin
  a tu perfil delante de los demás al momento, pero tu cliente puede seguir
  mostrando la anterior hasta que **reentres** al servidor (salir y volver).
- La skin se aplica a tu perfil **del servidor 26.2**. No cambia el perfil del
  cliente zeus (su pantalla de perfil) ni tu skin en la 1.8.8/Supervivencia;
  para el cliente 26.2 en solitario sigue existiendo el mod local de
  [`zeus-mods/nombre-y-skin.lua`](../../zeus-mods/nombre-y-skin.lua), que solo
  enseña una vista previa a ti.
- Con `modo: local`, la URL de cada skin es predecible
  (`<url-publica>/skins/<uuid>.png`) dentro de tu LAN; es un servidor de
  confianza, no lo expongas a Internet sin pensar en ello.
- La descarga por URL la hace el **servidor** (tu PC): solo pega URLs de
  confianza y solo se aceptan imágenes PNG de plantilla válida.

## Compilar

```bash
bash scripts/build-skins-personalizadas.sh            # deja el jar en plugins-src/skins-personalizadas/target/
bash scripts/build-skins-personalizadas.sh server262/plugins/SkinsPersonalizadas.jar
```

Necesita JDK 21+ y Maven (la API de Paper 1.21.11 se resuelve desde el
repositorio de PaperMC; el plugin corre en Paper 26.2 con `api-version: 1.21`).
En CI lo compilan los workflows `build-skins-personalizadas` (artefacto) y
`paquete-windows` (lo mete ya compilado en `server262/plugins/` del ZIP de
Releases); el smoke test de la 26.2 (`scripts/smoke-test-262.js`) comprueba
que Paper habilita este plugin (y NombreVisible) sin errores al arrancar.
