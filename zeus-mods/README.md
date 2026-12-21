# Mods Lua para la 26.2 (zeus)

Mods del sistema **Zeus** integrado en Eaglercraft 26.2/26.3: archivos `.lua` que se
importan desde el menú **Mods** del propio juego (no son mods de Forge/Fabric ni de
la 1.8.8).

## `nombre-y-skin.lua`

Abre un menú (**Nombre y skin**, en el título y en pausa, o el comando `/nombre`
en el chat) donde eliges:

- **Nombre visible**: se dibuja sobre tu cabeza en tercera persona. Vacío = tu
  nombre real. Se guarda en los ajustes del mod (Mods → este mod → Settings).
- **Skin local**: eliges un PNG de plantilla Minecraft (64x64 o 64x32) y ves tu
  skin de frente en el menú y en miniatura sobre la etiqueta en tercera persona.

### Instalar

1. En la pestaña **26.2** de `/play`, en el menú principal del juego pulsa **Mods**.
2. Pulsa **Import mod** y elige `nombre-y-skin.lua` de esta carpeta.
3. Actívalo (debe quedar en verde) y vuelve al título: arriba a la izquierda tendrás
   el botón **Nombre y skin**. También puedes crear el mod a mano con *Create mod* y
   pegar el contenido del archivo en el editor, con *Save & reload*.

### Límites (importantes)

- **No cambia tu cuenta.** La API Lua no puede cambiar el nombre con el que entras
  a un servidor ni la skin que ven los demás: eso lo sigue fijando la pantalla de
  perfil del propio zeus (la que sale la primera vez que arrancas el cliente). Este
  mod solo cambia **lo que ves tú** (etiqueta en tercera persona y vista previa).
  En multijugador, otros jugadores verán tu nombre/skin del perfil.
- La **skin local dura solo la sesión**: al cerrar el juego se pierde y hay que
  volver a elegir el PNG (el nombre visible sí se guarda en los ajustes).
- Solo funciona en la **26.2/26.3** (menú Mods). La 1.8.8 no tiene mods Lua.

El código usa solo funciones documentadas de la API de Zeus
(`eaglercraft.com/docs/modding`): `settings.text/toggle`, `ui.screen`, widgets
`textField/canvas/button/label`, `files.open`, `textures.fromData/release`,
`camera.project` y `hud.add`. No comprueba red ni carga nada externo.

## `español (1.3.1).zip` — Español (pack de idioma, inyectado)

Paquete Zeus con el idioma **Español (España)** para la 26.2, ya inyectado:
el cliente zeus oficial solo trae inglés (en_us) y chino (zh_cn), y la API
de mods no permite fijar el idioma (`game.setOption` no admite `language`),
así que el paquete trae las traducciones **dos veces**: como
`assets/<namespace>/lang/es_es.json` (registradas en su `pack.mcmeta`, para
que aparezca «Español (España)» en la lista) y como
`assets/<namespace>/lang/en_us.json` con el mismo contenido. Zeus carga los
assets del mod como un resource pack por encima del juego, así que con el
idioma por defecto (en_us) el juego **ya se ve en español nada más activar
el mod**, sin tocar Options → Language. Namespaces: `minecraft` (el `es_es.json` de Mojang, reparado a JSON estricto
escapando sus comillas y saltos de línea literales: el gestor vanilla de
`zeus_mods` salta los archivos inválidos, «Skipped language file»), `eagler` e `iris` (traducción completa
de sus textos). Se distribuye solo como este zip, llamado
`español (X.Y.Z).zip` con la version actual (tras subir la version en su
`metadata.json`, `npm run rename:espanol` lo renombra; el test del paquete
falla si nombre y version no coinciden). Los idiomas fuente están en
`../lang-es/`.

Instalar:

1. En la pestaña **26.2** de `/play` (o en el cliente zeus oficial), menú
   principal del juego → **Mods** → **Import mod** → elige
   `zeus-mods/español (1.3.1).zip`.
2. Actívalo y **recarga la página** (Ctrl+F5): los archivos de idioma se
   cargan al arrancar el juego. Al volver, el juego ya está en español.
   (Si tu juego tenía otro idioma guardado, como zh_cn, elige una vez
   **English** o **Español (España)** en Options → Language.)

El mod tiene el ajuste **Activar español** (Mods → Español → Settings):
activado intenta además fijar el idioma a Español (España) al cargar (con
reintentos a los 1 y 4 segundos, por si la API lo admite en el futuro);
desactivado intenta volver a en_us. Ojo: como el pack trae el español
también como en_us, **para volver al inglés hay que desactivar el mod en
la lista de mods** (el ajuste solo no basta). También puedes usar
`/espanol on` y `/espanol off` en el chat.

Si no se ve en español, recarga la página con el mod activado (sin
recargar, el pack de idioma no se ha aplicado) y comprueba en
**Mods → Español → Log** que cargó sin error (imprime «Mod Espanol
cargado»). Ten en cuenta que las claves muy nuevas de la 26.2 que no estén
en el `es_es` de Mojang se verán en inglés (respaldo automático del
juego). En la build de la 26.2 de este repo el español ya va integrado en
el cliente, así que ahí el mod es redundante pero inofensivo; es útil en
clientes zeus oficiales sin modificar.

## `tnt_texturas.zip` — TNT con texturas propias

Paquete Zeus completo (`metadata.json` + `main.lua` + `icon.png` +
`textures/tnt_side.png`, `tnt_top.png`, `tnt_bottom.png` de 16x16). La carpeta
`tnt_texturas/` de este repo es el contenido fuente del zip. También está el
mismo paquete como código para pegar: `tnt_texturas.ZEUS1.txt` (útil si no
puedes descargar el zip).

Instalar:

1. Si ya tenías el mod antiguo «TNT con texturas» (id `tnt-texturas`), bórralo
   primero: en **Mods** → selecciónalo → **Delete**. La 1.0.1 usa un id nuevo
   (`tnt_texturas`) para no arrastrar un registro roto.
2. En la pestaña **26.2** de `/play`, menú principal del juego → **Mods** →
   **Import mod** → elige `zeus-mods/tnt_texturas.zip` (con una versión
   anterior ya instalada, reimportar el mismo id actualiza el mod; la
   versión actual es la 1.0.3). (Alternativa: pega el contenido de
   `tnt_texturas.ZEUS1.txt` en el cuadro de **Import pasted text**.) Al
   actualizar hay bloques nuevos, así que el paso 3 (recarga) es obligatorio
   también aquí.
3. Actívalo y **recarga la página** (Ctrl+F5). Esto es obligatorio: los
   bloques se registran cuando el juego arranca; sin recargar, el bloque
   nuevo no existe todavía. Hay que recargar también al activarlo/desactivarlo.
4. Abre un mundo **tuyo en un jugador** (crear mundo nuevo en creativo) y en
   el inventario creativo busca «TNT (texturas propias)» en la pestaña
   **Redstone**. También `/give @s tnt_texturas:tnt` o
   `/setblock ~ ~ ~ tnt_texturas:tnt`.

Si no aparece, comprueba en orden:

- ¿Estás en un mundo en solitario del cliente 26.2? En un servidor
  (Supervivencia 1.8.8, tu Paper 26.2 o cualquier servidor ajeno) el servidor
  no conoce el bloque: el inventario creativo lo oculta y `/give` falla ahí.
- ¿Recargaste la página después de instalar/activar, como dice el paso 3?
  (El botón **Reload** del menú de mods no basta: los bloques solo se
  registran al arrancar el juego, o sea con recarga de página.)
- En **Mods** → «TNT con texturas» → **Log**: al cargar, el mod imprime
  `TNT con texturas cargado: 10 tipos de TNT (...)`. Si ves
  `Failed to load` o un error, ese texto exacto es el diagnóstico.
- Si el Log dice `… is new since the game started: reload the page to add
  it`, el registro ha ido bien pero el bloque se ha registrado con el juego
  ya arrancado: falta la **recarga de página** (Ctrl+F5 en `/play`). Tras
  recargar, el aviso no debe salir en la carga nueva y el bloque ya existe;
  no uses el botón **Reload** del menú de mods para esto.

Diagnóstico rápido con la variante simple (`tnt_texturas_simple.lua`, un
solo archivo, sin zip ni PNGs, textura de vainilla para todas las caras):

1. Pega su contenido en **Import mod** → cuadro de texto → **Import pasted
   text**, actívalo y recarga la página (Ctrl+F5).
2. En tu mundo en solitario prueba `/give @s tnt_texturas_simple:tnt`.
3. Si la variante simple **sí** da el bloque, el fallo está en el paquete
   (zip/texturas); si **tampoco** aparece, el fallo es de entorno (mundo que
   no es tuyo en solitario, o falta la recarga de página). En ambos casos,
   pasa el contenido del **Log** de los dos mods y se corrige sobre eso.

Comportamiento (clic derecho sin agacharte; agachado + clic derecho no
activa, para colocar bloques contra él):

| Tipo | Id (`/give @s tnt_texturas:…`) | Al activarlo | Receta (5 pólvora + 4 de…) |
| --- | --- | --- | --- |
| TNT (texturas propias) | `tnt` | Explota con mecha de 80 ticks, como el de vainilla | arena |
| TNT rapida | `tnt_rapida` | Mecha cortísima (15 ticks) | grava |
| TNT lenta | `tnt_lenta` | Mecha larguísima (240 ticks) | arcilla |
| TNT nuclear | `tnt_nuclear` | 27 TNT primados en cubo 3×3×3. ¡Lejos! | resto de netherita |
| TNT incendiaria | `tnt_incendiaria` | Prende fuego alrededor y explota (mecha 40) | carga de fuego |
| TNT de hielo | `tnt_hielo` | No explota: congela el agua cercana en hielo | hielo compacto |
| TNT empapada | `tnt_empapada` | No explota: salpica y apaga el fuego cercano | esponja húmeda |
| TNT flash | `tnt_flash` | No explota: ceguera para ti y brillo para lo cercano | polvo de glowstone |
| TNT saltarina | `tnt_saltarina` | La TNT primada sale lanzada hacia arriba | bolas de slime |
| TNT de fiesta | `tnt_fiesta` | No explota: corazones, llamas, salpicadura y sonido de fuegos artificiales | azúcar |

Todas las recetas son el damero clásico `GSG/SGS/GSG` con `G` = pólvora y
`S` = el material de la tabla. Romper cualquier bloque lo devuelve como
bloque, como el TNT de siempre.

Límites: los bloques de mods solo funcionan en **tus mundos** (un jugador o LAN
abierta por ti); en un servidor ajeno el servidor no conoce el bloque y el mod
no puede ejecutar comandos. El permiso que pide al instalar es `commands`,
porque el encendido usa `commands.run` en tu propio mundo.
