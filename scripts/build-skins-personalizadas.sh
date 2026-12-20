#!/usr/bin/env bash
# Compila el plugin SkinsPersonalizadas (plugins-src/skins-personalizadas) con Maven.
# Uso: bash scripts/build-skins-personalizadas.sh [ruta-destino-del-jar]
# Requiere JDK 21+ y Maven en el PATH (en CI lo pone setup-java; el jar de
# destino, si se da, se copia tal cual: p. ej. server262/plugins/SkinsPersonalizadas.jar).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mvn -q -f "$ROOT/plugins-src/skins-personalizadas/pom.xml" package
JAR="$ROOT/plugins-src/skins-personalizadas/target/skins-personalizadas-1.0.0.jar"
test -f "$JAR"
if [ $# -ge 1 ]; then
  mkdir -p "$(dirname "$1")"
  cp "$JAR" "$1"
  echo "Copiado a $1"
fi
echo "Jar compilado: $JAR ($(stat -c%s "$JAR") bytes)"
