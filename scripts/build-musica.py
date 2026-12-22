#!/usr/bin/env python3
"""Construye los EPK de música oficial (music.epk, music2.epk, …) para la 26.2.

El cliente zeus trae los efectos (sounds.epk) pero no la música: sin un pack
con archivos bajo sounds/music/ y sounds/records/ desactiva la música de
fondo y los discos («Optional music pack is not installed»). Este script
empaqueta los .ogg oficiales (extraídos del .jar de la 26.2, misma fuente
que el resto de assets: InventivetalentDev/minecraft-assets, rama 26.2) en
EPK v2 con el mismo formato que sounds.epk (cabecera EAGPKG + stream de
registros gzip + trailer :::YEE:>), partidos en trozos de <100 MB para el
límite de fichero de GitHub. El primero (music.epk) lleva SOLO los archivos
del evento music.menu (4 de music/menu/ y 5 tranquilos de music/game/,
unos 29 MB): va en primer plano en assetsURI para que el juego lo tenga
cargado al arrancar y no desactive la música («Optional music pack is
not installed»); el resto va en segundo plano (music2.epk, …).

La lista exacta de archivos sale del sounds.json empaquetado en el cliente
(eventos music.* y music_disc.*): ni uno más, ni uno menos.

Uso:  python3 scripts/build-musica.py [--fuente DIR] [--salida DIR]
  --fuente  raíz con los .ogg extraídos (defecto /tmp/mca262/assets/minecraft/sounds,
            de un sparse-checkout de la rama 26.2 de minecraft-assets)
  --salida  dónde escribir los music*.epk (defecto public/client/v262/)
Las rutas de esos EPK se añaden a assetsURI en buildZeusHtml (src/config.js)
y el workflow de Pages los copia al sitio (ver .github/workflows/github-pages.yml).
Nota: la música es de Mojang/C418; estos son los archivos oficiales del juego.
"""
import gzip
import importlib.util
import json
import struct
import sys
import time
import zlib
from datetime import datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
LIMITE_BIN = 99_000_000  # bytes de .ogg por EPK (margen bajo el límite de GitHub)


def leer_sounds_json():
    """El sounds.json del cliente horneado (para pedirdle la lista exacta)."""
    spec = importlib.util.spec_from_file_location(
        "patcher", str(RAIZ / "scripts" / "patch-zeus-epk.py"))
    patcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patcher)
    html = (RAIZ / "public" / "client" / "v262" / "index.html").read_text(encoding="utf-8")
    _b, _c, data = patcher.extraer_payload(html)
    return json.loads(dict(patcher.parsear_epk(data)["ficheros"])["assets/minecraft/sounds.json"])


def seccion_idiomas_del_cliente():
    """La sección "language" del pack.mcmeta del cliente horneado.

    El juego fusiona todos los EPK de assetsURI en un solo pack vanilla y
    el pack.mcmeta efectivo puede salir de cualquiera de ellos: si el de
    un EPK de música no trae la sección "language", Options -> Language
    se queda sin los idiomas registrados en el EPK de assets. Por eso
    cada music*.epk lleva esta misma sección, leída del cliente para que
    nunca se desincronice (revisar-textos.py lo comprueba).
    """
    spec = importlib.util.spec_from_file_location(
        "patcher", str(RAIZ / "scripts" / "patch-zeus-epk.py"))
    patcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patcher)
    html = (RAIZ / "public" / "client" / "v262" / "index.html").read_text(encoding="utf-8")
    _b, _c, data = patcher.extraer_payload(html)
    meta = json.loads(dict(patcher.parsear_epk(data)["ficheros"])["pack.mcmeta"].decode("utf-8"))
    return meta.get("language", {})


def archivos_pedidos(sj):
    """Nombres (sin ruta base) de música y discos que referencia sounds.json."""
    nombres = set()
    menu = set()
    for evento, defn in sj.items():
        for s in defn.get("sounds", []):
            if not isinstance(s, dict) or s.get("type") == "event":
                continue
            nm = s.get("name", "")
            if nm.startswith("music/") or nm.startswith("records/"):
                nombres.add(nm)
                if evento == "music.menu":
                    menu.add(nm)
    return nombres, menu


def registro_head(clave, valor):
    c = clave.encode("utf-8")
    v = valor.encode("utf-8")
    return b"HEAD" + bytes([len(c)]) + c + struct.pack(">I", len(v)) + v + b">"


def registro_file(ruta, contenido):
    r = ruta.encode("utf-8")
    return (b"FILE" + bytes([len(r)]) + r
            + struct.pack(">I", len(contenido) + 5)
            + struct.pack(">I", zlib.crc32(contenido) & 0xFFFFFFFF)
            + contenido + b":>")


def construir_epk(nombre, rutas_a_contenido, idiomas_mcmeta):
    """EPK v2 clonando el formato de sounds.epk (comp='G', registros gzip)."""
    inner = bytearray()
    inner += registro_head("file-type", "epk/resources")
    inner += registro_head("world-name", nombre)
    inner += registro_head("world-owner", "eagler-26.2")
    # pack.mcmeta propio: sin él, el juego sintetiza unos metadatos con
    # pack_format nuevo y sin min/max («missing mandatory fields») y trata
    # el pack con tipo de reserva; con él, se registra como pack normal.
    # La sección "language" va completa (la del cliente horneado): si el
    # pack.mcmeta efectivo saliera de este EPK sin ella, el selector de
    # idiomas se quedaría vacío aunque assets.epk sí la traiga.
    meta = {"pack": {"min_format": [88, 0], "max_format": [88, 0],
                     "description": f"Música oficial del juego ({nombre})"}}
    if idiomas_mcmeta:
        meta["language"] = idiomas_mcmeta
    rutas_a_contenido = dict(rutas_a_contenido)
    rutas_a_contenido.setdefault(
        "pack.mcmeta", json.dumps(meta, ensure_ascii=False).encode("utf-8"))
    for ruta in sorted(rutas_a_contenido):
        inner += registro_file(ruta, rutas_a_contenido[ruta])
    inner += b"END$"
    cuenta = 3 + len(rutas_a_contenido)
    fecha = datetime.now().strftime("%m/%d/%Y at %I:%M:%S %p")
    comentario = (
        "\n\n #  Eagler EPK v2.0 (c) 2026 eagler-26.2"
        f"\n #  export: on {fecha}"
        f"\n\n #  world name: {nombre}\n\n"
    ).encode("utf-8")
    nombre_hdr = (nombre + ".epk").encode("utf-8")
    ver = b"ver2.0"
    cabecera = (
        b"EAGPKG$$"
        + bytes([len(ver)]) + ver
        + bytes([len(nombre_hdr)]) + nombre_hdr
        + struct.pack(">H", len(comentario)) + comentario
        + struct.pack(">Q", int(time.time() * 1000))
        + struct.pack(">I", cuenta)
        + b"G"
    )
    return cabecera + gzip.compress(bytes(inner), 6, mtime=0) + b":::YEE:>"


def main():
    fuente = Path("/tmp/mca262/assets/minecraft/sounds")
    salida = RAIZ / "public" / "client" / "v262"
    if "--fuente" in sys.argv:
        fuente = Path(sys.argv[sys.argv.index("--fuente") + 1])
    if "--salida" in sys.argv:
        salida = Path(sys.argv[sys.argv.index("--salida") + 1])

    sj = leer_sounds_json()
    idiomas_mcmeta = seccion_idiomas_del_cliente()
    print(f"seccion language del cliente: {len(idiomas_mcmeta)} idiomas "
          f"({', '.join(sorted(idiomas_mcmeta))})")
    nombres, del_menu = archivos_pedidos(sj)
    print(f"pedidos por sounds.json: {len(nombres)} ({len(del_menu)} de menu)")

    contenidos = {}
    faltan = []
    for nm in sorted(nombres):
        ruta_epk = f"assets/minecraft/sounds/{nm}.ogg"
        origen = fuente / f"{nm}.ogg"
        if not origen.exists():
            faltan.append(str(origen))
            continue
        contenidos[ruta_epk] = origen.read_bytes()
    if faltan:
        print("FALTAN en la fuente:", faltan)
        return 1
    total = sum(len(c) for c in contenidos.values())
    print(f"total .ogg: {total} bytes ({total / 1e6:.1f} MB)")

    # Reparto: el primer EPK lleva SOLO los archivos de music.menu (primer
    # plano, para que suene al arrancar); el resto, first-fit decreasing
    # por tamaño en los siguientes EPK, sin pasar de LIMITE_BIN por EPK.
    def ruta_de(nm):
        return f"assets/minecraft/sounds/{nm}.ogg"

    orden_menu = sorted(nm for nm in nombres if nm.startswith("music/menu/"))
    menu_extra = sorted(del_menu - set(orden_menu))
    resto = sorted(
        (nm for nm in nombres if nm not in orden_menu and nm not in menu_extra),
        key=lambda nm: -len(contenidos[ruta_de(nm)]))
    bins = [[ruta_de(nm) for nm in orden_menu + menu_extra]]
    for nm in resto:
        r = ruta_de(nm)
        tam = len(contenidos[r])
        puesto = False
        for b in bins[1:]:
            if sum(len(contenidos[x]) for x in b) + tam <= LIMITE_BIN:
                b.append(r)
                puesto = True
                break
        if not puesto:
            bins.append([r])

    nombres_epk = []
    for i, b in enumerate(bins):
        nombre = "music.epk" if i == 0 else f"music{i + 1}.epk"
        nombres_epk.append(nombre)
        datos = construir_epk(nombre, {r: contenidos[r] for r in b}, idiomas_mcmeta)
        if len(datos) >= 100_000_000:
            print(f"{nombre}: {len(datos)} bytes — ¡SUPERA EL LIMITE!")
            return 1
        (salida / nombre).write_bytes(datos)
        print(f"{nombre}: {len(b)} ficheros, {len(datos)} bytes")
    print("EPKs a anotar en assetsURI (src/config.js):", ", ".join(nombres_epk))
    return 0


if __name__ == "__main__":
    sys.exit(main())
