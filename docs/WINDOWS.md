# Windows: recorrido completo

> Este documento resume `LEEME-WINDOWS.txt` y el menú de `SERVIDORES-WINDOWS.bat`. La interacción completa en CMD debe validarse en el PC destino; los scripts Node que invocan los `.bat` sí están cubiertos por pruebas automáticas.

## Requisitos

- Node.js 20+ desde <https://nodejs.org/>.
- Java para los backends (8–11 recomendado para Paper 1.12.2; pruébalo en tu equipo).

## Paso a paso

1. **Portal**: doble clic en `INICIAR-WINDOWS.bat`. La primera vez ejecuta `npm ci` si falta `node_modules` (esto corrige el clásico `ERR_MODULE_NOT_FOUND: Cannot find package 'express'`). Escucha en `127.0.0.1:3000` salvo que definas `HOST`/`PORT`.
2. **Perfiles** (`SERVIDORES-WINDOWS.bat`):
   - `1` prepara Paper 1.12.2 (recomendado) en `network/instances/paper1122/<mundo>/`.
   - `2` prepara Paper 1.8.8 (experimental) en `network/instances/paper188/<mundo>/`.
   Ambos descargan verificando SHA‑256 cuando el manifiesto lo fija, **no arrancan Java** y dejan `eula=false`.
3. **Plugins**: opciones `3`/`4` copian JARs de servidor desde la carpeta que pegues. Nunca sobrescriben versiones distintas; rechazan enlaces simbólicos. Carpetas de referencia: `network/plugins/Paper-1.12.2/` y `network/plugins/Paper-1.8.8/`.
4. **Hashes**: opción `7` verifica caché e instancias (`ok` / `missing` / `mismatch` / `unverified`).
5. **EULA (manual)**: opciones `11` (1.12.2) y `12` (1.8.8). Tras leer <https://aka.ms/MinecraftEULA>, hay que escribir exactamente `SI ACEPTO LA EULA`. Enter u otra respuesta cancela sin tocar archivos. Se guardan respaldos `eula.txt.before-acceptance` (o `before-normalization` si el archivo venía en UTF‑16/BOM y ya estaba en `true`).
6. **Arranque**: opciones `5` (1.12.2) o `6` (1.8.8) — nunca ambas a la vez, comparten puertos 8081–8083. Cada `start.bat` comprueba la EULA con `scripts/eula-tool.js check` y se niega a arrancar si sigue en `false`.
7. **Cliente de navegador**: este repo no lo incluye. Sigue `public/client/README-CLIENT.txt` y colócalo en `public/client/index.html`. Sin él, `/play` usa la demo integrada (no es Minecraft ni multijugador).
8. **Solo portal**: opción `9`.

## Qué no hace el menú

- No acepta la EULA automáticamente ni usa flags tipo `-Dcom.mojang.eula.agree=true`.
- No abre puertos del router ni expone backends a Internet.
- No incluye credenciales: no pegues tokens en el chat ni en archivos; si uno se expone, revócalo en <https://github.com/settings/tokens>.
