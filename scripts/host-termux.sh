#!/bin/sh
# Hospeda Quenq-server DESDE el móvil con Termux (portal + demo).
#
# Uso dentro de Termux, con el repo clonado/copiado en el teléfono:
#   sh scripts/host-termux.sh
#
# Instala Node.js si falta, instala dependencias (npm ci) y arranca el portal
# en 0.0.0.0:3000. La consola imprime la IP del teléfono para otros dispositivos
# de la misma WiFi (http://<IP>:3000/play). Detener con Ctrl+C.
#
# Alcance: esto sirve el portal y la demo desde el teléfono. Los mundos
# multijugador reales (Paper en 8081-8083) siguen necesitando un PC/VPS con
# Java; en el móvil quedarían en modo instalación/demo.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if command -v pkg >/dev/null 2>&1; then
  echo "Actualizando Termux e instalando git/nodejs si faltan..."
  pkg update -y >/dev/null 2>&1 || true
  command -v git >/dev/null 2>&1 || pkg install -y git
  command -v node >/dev/null 2>&1 || pkg install -y nodejs
else
  echo "Aviso: no se detecta pkg (Termux). Se asume que Node.js ya está instalado."
fi

if ! command -v node >/dev/null 2>&1; then
  echo "No se encuentra Node.js. Instala Termux desde F-Droid/GitHub y ejecuta este script dentro de él."
  exit 1
fi

if [ ! -d node_modules/ws ]; then
  echo "Instalando dependencias (primera vez)..."
  npm ci || npm install
fi

export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-3000}"
echo ""
echo "Hospedando Quenq-server desde este móvil en http://$HOST:$PORT"
echo "Abre en este teléfono: http://127.0.0.1:$PORT/play"
echo "La IP para otros dispositivos de tu WiFi se imprime justo debajo."
echo "Pulsa Ctrl+C para detener. Mantén Termux abierto mientras juegas."
echo ""
exec npm start
