# NombreVisible (plugin para el servidor 26.2)

Al entrar por primera vez, el plugin pregunta por el chat:

> **Antes de entrar: ¿qué nombre quieres mostrar a todos?** Escríbelo en el chat.

Ese nombre se guarda (por UUID, en `plugins/NombreVisible/nombres.yml`) y sale:

- como remitente en el chat,
- en la lista de jugadores (Tab) y como display name,
- **sobre tu cabeza**, delante de tu nombre de usuario (un servidor de Minecraft no puede cambiar el nombre de la cuenta: por eso se ve «TuNombre Usuario»),
- en los mensajes de entrada, salida y muerte.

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
