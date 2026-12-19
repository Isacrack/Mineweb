#!/usr/bin/env python3
"""Prepara el HTML oficial autocontenido sin ejecutar su JavaScript.

Uso: python scripts/prepare_client.py ENTRADA.html SALIDA.html
El servidor sustituye __IES_CRAFT_OPTS__ al servir cada petición.
"""
from pathlib import Path
import re
import sys

START = "// %%%%%%%%% launch options %%%%%%%%%%%%"
END = "// %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%"
PLACEHOLDER = "__IES_CRAFT_OPTS__"


def prepare(source: str) -> str:
    if PLACEHOLDER in source:
        raise ValueError("El archivo de entrada ya contiene el marcador de configuración.")
    start = source.find(START)
    end = source.find(END, start + len(START)) if start >= 0 else -1
    if start < 0 or end < 0:
        raise ValueError("No se encontró el bloque launch options de EaglercraftX.")
    end += len(END)
    launch_block = (
        "// Configuración inyectada por IES Craft en cada petición.\n"
        "window.eaglercraftXOpts = __IES_CRAFT_OPTS__;\n"
        "// Las opciones de privacidad y los servidores se definen en config/servers.json."
    )
    source = source[:start] + launch_block + source[end:]

    # Retira comentarios y metadatos del/empaquetador; no modifica el motor del juego.
    source = re.sub(r"\A(\s*<!DOCTYPE html>)\s*<!--.*?-->", r"\1", source, count=1, flags=re.S)
    source = source.replace("<html style=", '<html lang="es" style=', 1)
    source = re.sub(r'<meta name="description" content="[^"]*"\s*/>',
                    '<meta name="description" content="Cliente EaglercraftX para el campus virtual del instituto" />',
                    source, count=1)
    source = re.sub(r'<meta property="og:description" content="[^"]*"\s*/>',
                    '<meta property="og:description" content="Campus virtual educativo" />',
                    source, count=1)
    source = source.replace("<title>EaglercraftX 1.8</title>",
                            "<title>IES Craft · EaglercraftX 1.8.8</title>", 1)
    source = re.sub(r"<h1>This file is from.*?</h1>", "<h1>IES Craft</h1>", source, count=1, flags=re.S)
    source = re.sub(r"<h2>Game will launch in.*?</h2>",
                    '<h2>Preparando el juego <span id="launchCountdownNumber">1</span>...</h2>',
                    source, count=1, flags=re.S)
    source = source.replace(">Skip Countdown</button>", '>Iniciar ahora</button>', 1)
    source = source.replace(">Enter Boot Menu</button>", '>Opciones de inicio</button>', 1)

    if source.count(PLACEHOLDER) != 1:
        raise ValueError("El marcador de configuración no quedó único.")
    return source


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("Uso: python scripts/prepare_client.py ENTRADA.html SALIDA.html")
    input_path, output_path = map(Path, sys.argv[1:])
    source = input_path.read_text(encoding="utf-8")
    result = prepare(source)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(result, encoding="utf-8")
    print(f"Cliente preparado: {output_path} ({len(result):,} caracteres)")


if __name__ == "__main__":
    main()
