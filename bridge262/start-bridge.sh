#!/bin/sh
# Puente 26.2: WebSocket ws://0.0.0.0:8081 hacia Paper 26.2 en 127.0.0.1:25565 (protocolo 776).
# Escucha en toda la red local (LAN). La pagina de configuracion solo se puede
# guardar desde este PC (loopback); los jugadores solo usan el puerto del juego.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "No se encontro Node.js (necesitas Node 14 o superior)."; exit 1; }
export BIND_HOST="${BIND_HOST:-0.0.0.0}"
export WS_PORT="${WS_PORT:-8081}"
export MC_HOST="${MC_HOST:-127.0.0.1}"
export MC_PORT="${MC_PORT:-25565}"
export MC_PROTOCOL="${MC_PROTOCOL:-776}"
echo "Iniciando el puente 26.2: ws ${WS_PORT} hacia ${MC_HOST}:${MC_PORT} (protocolo ${MC_PROTOCOL})..."
exec node bridge.js "$@"
