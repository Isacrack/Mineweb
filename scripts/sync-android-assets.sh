#!/bin/sh
# Sincroniza el portal web (public/) dentro de la APK, en assets/web, para que
# el modo "Servidor en este móvil" de la app pueda servirlo desde el teléfono.
#
# En GitHub Actions este paso se hace solo antes de compilar (ver el workflow
# android-apk.yml). En local ejecútalo antes de compilar con Android Studio:
#   sh scripts/sync-android-assets.sh
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/android/app/src/main/assets/web"
mkdir -p "$DEST"
cp -R "$ROOT/public/." "$DEST/"
cp "$ROOT/config/servers.json" "$DEST/config.json"
echo "Assets sincronizados en android/app/src/main/assets/web/"
echo "Ahora compila la APK (Android Studio o GitHub Actions)."
