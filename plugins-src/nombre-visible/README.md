# NombreVisible (plugin para el servidor 26.2)

Al entrar por primera vez, el plugin pregunta por el chat:

> **Antes de entrar: ¿qué nombre quieres mostrar a todos?** Escríbelo en el chat.

Ese nombre se guarda (por UUID, en `plugins/NombreVisible/nombres.yml`) y sale:

- como remitente en el chat,
- en la lista de jugadores (Tab) y como display name,
- **sobre tu cabeza**, delante de tu nombre de usuario (un servidor de Minecraft no puede cambiar el nombre de la cuenta: por eso se ve «TuNombre Usuario»),
- en los mensajes de entrada, salida y muerte.

## Usuarios Guest_...

Si tu cliente entra con un perfil automático `Guest_…`, ese nombre **ya no sale** en ningún sitio visible (con `ocultar-usuarios-guest: true`, por defecto en `config.yml`):

- en el chat, la lista Tab y los mensajes de entrada, salida y muerte se te muestra como **Jugador** hasta que eliges nombre;
- sobre tu cabeza no se dibuja la etiqueta automática `Guest_…` (queda oculta a propósito);
- en cuanto respondes a la pregunta al entrar o usas `/nombre <texto>`, tu **nombre elegido** se ve en el chat, la lista Tab y los mensajes, y sobre la cabeza sigue sin salir el `Guest_…`.

Un servidor no puede renombrar la cuenta/perfil del cliente, pero sí puede dejar de mostrar ese nombre automático en todo lo que controla el servidor.

## Comandos con tu nombre elegido

Los comandos de jugador se escriben con tu **nombre elegido**, no con el de la
cuenta. Ejemplo: si tu cuenta entra como `Guest_321945` y elegiste llamarte
**Isacrack**, el comando es **`/tp Isacrack`** (y `/op Isacrack`, `/give Isacrack …`),
tanto en tu chat como en la consola del servidor. Funcionan con los nombres
guardados de jugadores que jugaron antes, aunque ahora estén desconectados
(para `/op` y similares).

Cómo funciona: el plugin mira los dos primeros argumentos de los comandos
`/tp`, `/teleport`, `/give`, `/gamemode`, `/op`, `/deop`, `/kick`, `/ban`,
`/pardon`, `/tell`, `/msg`, `/whisper`, `/kill`, `/clear`, `/effect`,
`/enchant`, `/title` y `/whitelist`; si coinciden con el nombre elegido de
alguien, los traduce a su nombre de cuenta antes de ejecutar el comando (el
resto del comando —motivos, mensajes, objetos— no se toca). Ajuste
`comandos-con-nombre-visible: true` en `config.yml` para apagarlo.

Ojo: esto cambia **cómo se escribe** el comando, no quién lo ejecuta: los
permisos siguen siendo los de siempre (hacer `/op` sigue exigiendo ser OP).

## Comandos

| Comando | Qué hace |
|---|---|
| `/nombre` | Muestra tu nombre visible; si aún no tienes, te lo vuelve a pedir. |
| `/nombre <texto>` | Cambia tu nombre visible (también vale responder por el chat la primera vez). |
| `/nombre <jugador> <texto>` | Cambia el de otro jugador (permiso `nombrevisible.admin`, por defecto OP). |

Alias: `/apodo`. Permisos: `nombrevisible.usar` (todos, por defecto) y `nombrevisible.admin` (OP).

Reglas del nombre: sin códigos de color, de 3 a 20 caracteres por defecto (`config.yml`: `longitud-maxima`) y sin repetir el de otra persona.

## Compilar

```bash
bash scripts/build-nombre-visible.sh            # deja el jar en plugins-src/nombre-visible/target/
bash scripts/build-nombre-visible.sh server262/plugins/NombreVisible.jar
```

Necesita JDK 21+ y Maven (la API de Paper 1.21.11 se resuelve desde el repositorio de PaperMC; el plugin corre en Paper 26.2 con `api-version: 1.21`). En CI lo compilan los workflows `build-nombre-visible` (artefacto) y `paquete-windows` (lo mete ya compilado en `server262/plugins/` del ZIP de Releases). El smoke test de la 26.2 (`scripts/smoke-test-262.js`) comprueba además que el plugin se habilita sin errores al arrancar el servidor.
