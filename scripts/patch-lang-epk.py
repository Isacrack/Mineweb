#!/usr/bin/env python3
"""Inyecta el español (.lang) en los EPK planos de la 1.12.2 y la 1.5.2.

Estos clientes antiguos solo traen su `en_us.lang`/`en_US.lang` (sin
ningún otro idioma), así que sin esto el juego sale entero en inglés.
Se añade el fichero de idioma traducido dentro del EPK que llevan
incrustado como data-URI base64 (`assetsURI`), con el mismo formato
plano (EPK 'G' con gzip) que ya maneja `patch-zeus-epk.py` para la
26.3: se reconstruye el interior, se recomprime con gzip (mtime=0) y
se vuelve a codificar en base64, verificando CRCs y cobertura.

Fuentes de cada fichero de `lang-es/`:
- `v1122-es_es.lang`: la traducción oficial de Mojang para la 1.12.2
  (la misma copia aparece byte a byte en dos espejos públicos:
  JessePinkman27/eaglercraft-1.12.2 y MascusJeoraly/LanguageUtils),
  rellenada con las claves que faltaban desde `lang-es/minecraft.json`
  y con las claves propias de EaglercraftX traducidas a mano.
- `v152-es_ES.lang`: mezcla de la traducción oficial que ya trae la
  1.8.8 de la raíz (`es_ES.lang` de Mojang) y de `lang-es/minecraft.json`,
  con el resto (claves propias de ese build) traducido a mano.

En la 1.12.2 además se hornea `lang: "es_es"` en `eaglercraftXOpts`
para que arranque en español por defecto. En la 1.5.2 el idioma por
defecto no se fuerza (su código compilado elige idioma de otra forma);
el fichero inyectado deja el español disponible/completo.

Uso: python3 scripts/patch-lang-epk.py v1122|v152
Solo usa la biblioteca estándar.
"""

import base64
import gzip
import re
import struct
import sys
import zlib
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

# variante -> (html, lang en disco, ruta en el EPK, ruta del en, forzar_es)
VARIANTES = {
    "v1122": (
        RAIZ / "public" / "client" / "v1122" / "index.html",
        RAIZ / "lang-es" / "v1122-es_es.lang",
        "assets/minecraft/lang/es_es.lang",
        "assets/minecraft/lang/en_us.lang",
        True,
    ),
    "v152": (
        RAIZ / "public" / "client" / "v152" / "index.html",
        RAIZ / "lang-es" / "v152-es_ES.lang",
        "lang/es_ES.lang",
        "lang/en_US.lang",
        False,
    ),
}

BLOB_RE = re.compile(r'base64,([A-Za-z0-9+/=]{1000,})"')


def partir_cabecera_epk_g(data: bytes):
    """Cabecera de un EPK 'G' (igual que en patch-zeus-epk.py)."""
    if data[:8] != b"EAGPKG$$":
        raise ValueError("magic EAGPKG$$ no encontrado")
    off = 8

    def take(n):
        nonlocal off
        chunk = data[off:off + n]
        if len(chunk) != n:
            raise ValueError(f"EOF inesperado en {off}")
        off += n
        return chunk

    take(take(1)[0])                    # version
    take(take(1)[0])                    # nombre
    take(struct.unpack(">H", take(2))[0])  # comentario
    take(8)                             # timestamp
    prefijo = data[:off]
    count = struct.unpack(">I", take(4))[0]
    comp = chr(take(1)[0])
    return {"prefijo": prefijo, "count": count, "comp": comp,
            "inicio_gzip": off, "trailer": data[-8:]}


def parsear_registros(inner: bytes):
    """Registros HEAD/FILE/END$ del interior ya descomprimido."""
    off = 0

    def take(n):
        nonlocal off
        chunk = inner[off:off + n]
        if len(chunk) != n:
            raise ValueError(f"EOF inesperado en {off}")
        off += n
        return chunk

    def u8():
        return take(1)[0]

    def u32():
        return struct.unpack(">I", take(4))[0]

    ficheros = []
    spans = {}
    heads = 0
    while True:
        tag = inner[off:off + 4]
        if tag == b"HEAD":
            off += 4
            take(take(1)[0])
            take(u32())
            if take(1) != b">":
                raise ValueError(f"HEAD mal cerrado en {off}")
            heads += 1
        elif tag == b"FILE":
            off += 4
            ruta = take(u8()).decode("utf-8")
            tam = u32()
            crc = u32()
            ini = off
            contenido = take(tam - 5)
            spans[ruta] = (ini, off)
            if take(2) != b":>":
                raise ValueError(f"FILE {ruta} sin cierre ':>'")
            if zlib.crc32(contenido) & 0xFFFFFFFF != crc:
                raise ValueError(f"CRC32 no coincide en {ruta}")
            ficheros.append((ruta, contenido))
        elif tag == b"END$":
            end_off = off
            off += 4
            break
        else:
            raise ValueError(f"registro desconocido {tag!r} en {off}")
    if off != len(inner):
        raise ValueError(f"sobran {len(inner) - off} bytes tras END$")
    return {"ficheros": ficheros, "spans": spans, "heads": heads,
            "end_off": end_off}


def registro_file(ruta: str, contenido: bytes) -> bytes:
    rb = ruta.encode("utf-8")
    if len(rb) > 255:
        raise ValueError(f"ruta demasiado larga: {ruta}")
    crc = zlib.crc32(contenido) & 0xFFFFFFFF
    return (
        b"FILE" + bytes([len(rb)]) + rb
        + struct.pack(">I", len(contenido) + 5)
        + struct.pack(">I", crc) + contenido + b":>"
    )


def claves_lang(contenido: bytes):
    claves = {}
    for linea in contenido.decode("utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        k, v = linea.split("=", 1)
        claves[k.strip()] = v.strip()
    return claves


def localizar_blob(html: str, ruta_en: str):
    """El data-URI del EPK de assets: el que parsea y contiene el en."""
    for m in BLOB_RE.finditer(html):
        try:
            crudo = base64.b64decode(m.group(1))
        except Exception:
            continue
        if crudo[:8] != b"EAGPKG$$":
            continue
        try:
            cab = partir_cabecera_epk_g(crudo)
            if cab["comp"] != "G":
                continue
            inner = gzip.decompress(crudo[cab["inicio_gzip"]:-8])
            epk = parsear_registros(inner)
        except Exception:
            continue
        if ruta_en in epk["spans"]:
            return m, crudo, cab, inner, epk
    raise ValueError("EPK de assets no encontrado entre los data-URI")


def main(variante: str):
    ruta_html, ruta_lang, destino, ruta_en, forzar_es = VARIANTES[variante]
    contenido_lang = ruta_lang.read_bytes()
    html = ruta_html.read_text(encoding="utf-8")

    m, crudo, cab, inner, epk = localizar_blob(html, ruta_en)
    spans = epk["spans"]
    nuevo_count = cab["count"]
    if destino in spans:
        ini, fin = spans[destino]
        if inner[ini:fin] == contenido_lang:
            print(f"ya presente y al día, se omite: {destino}")
            inner_nuevo = inner
        else:
            crc = zlib.crc32(contenido_lang) & 0xFFFFFFFF
            trabajo = bytearray(inner[:ini] + contenido_lang + inner[fin:])
            struct.pack_into(">I", trabajo, ini - 8, len(contenido_lang) + 5)
            struct.pack_into(">I", trabajo, ini - 4, crc)
            inner_nuevo = bytes(trabajo)
            print(f"contenido actualizado: {destino} ({len(contenido_lang)} bytes)")
    else:
        registros = registro_file(destino, contenido_lang)
        inner_nuevo = (inner[:epk["end_off"]] + registros
                       + inner[epk["end_off"]:])
        nuevo_count += 1
        print(f"añadiendo {destino} ({len(contenido_lang)} bytes)")

    if inner_nuevo == inner and not (forzar_es and 'lang: "es_es"' not in html):
        print("sin cambios")
        return

    # Recomprimir y reconstruir el EPK (cabecera + gzip + trailer).
    gzip_bytes = gzip.compress(inner_nuevo, compresslevel=9, mtime=0)
    epk_nuevo = (cab["prefijo"] + struct.pack(">I", nuevo_count) + b"G"
                 + gzip_bytes + cab["trailer"])
    b64 = base64.b64encode(epk_nuevo).decode("ascii")
    html = html[:m.start(1)] + b64 + html[m.end(1):]

    if forzar_es and 'lang: "es_es"' not in html:
        ancla = "eaglercraftXOpts = {"
        assert html.count(ancla) == 1, "ancla de eaglercraftXOpts no única"
        html = html.replace(
            ancla, ancla + '\n            lang: "es_es",', 1)
        print('eaglercraftXOpts: lang: "es_es" horneado')

    # Verificación completa sobre el resultado ya escrito en memoria.
    m2, _c2, cab2, inner2, epk2 = localizar_blob(html, ruta_en)
    fich = dict(epk2["ficheros"])
    assert cab2["count"] == len(fich) + epk2["heads"], (cab2["count"], len(fich), epk2["heads"])
    assert fich[destino] == contenido_lang, destino
    en = claves_lang(fich[ruta_en])
    es = claves_lang(fich[destino])
    faltan = [k for k in en if k not in es]
    assert not faltan, f"claves sin traducir: {faltan[:5]}"
    print(f"verificado: {len(fich)} ficheros, count={cab2['count']}, "
          f"CRC ok, {len(es)} claves en español, faltan 0")

    ruta_html.write_text(html, encoding="utf-8")
    print("escrito", ruta_html.relative_to(RAIZ))


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in VARIANTES:
        print(__doc__)
        sys.exit(2)
    main(sys.argv[1])
