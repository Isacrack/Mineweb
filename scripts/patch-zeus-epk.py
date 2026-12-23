#!/usr/bin/env python3
"""Añade el idioma español (es_es) al EPK de assets de los clientes zeus (26.2 y 26.4).

El cliente oficial solo trae en_us y zh_cn (assets/*/lang/), por lo que el
español ni siquiera aparece en la lista de idiomas del juego. Este script
inserta tres registros FILE en el payload EAGP embebido en
public/client/v262/index.html (bloque eag-inline-assets-br) con el español
completo como es_es. El en_us queda con el inglés REAL original (extraído
del cliente sin parchear, dadfff7^): sin mod, el juego arranca en español
por el `lang: "es_es"` de las opciones, y elegir English en el selector
muestra inglés de verdad. (Hubo una época en que el en_us se sustituía
por el español para forzar el idioma en perfiles guardados; eso rompía
la opción de inglés y se deshizo.)

  lang-es/minecraft.json -> assets/minecraft/lang/es_es.json
  lang-es/eagler.json    -> assets/eagler/lang/es_es.json
  lang-es/iris.json      -> assets/iris/lang/es_es.json

Además hornea en el EPK los otros 8 idiomas del pack (fr_fr, de_de, it_it,
pt_br, ca_es, ja_jp, ko_kr, ru_ru) tomados del zip del mod de idiomas
(zeus-mods/idiomas x10 (*).zip, generado por scripts/build-idiomas.py),
registrados también en pack.mcmeta: el selector ofrece los 10 idiomas sin
instalar ningún mod. (El mod sigue existiendo para clientes zeus oficiales
sin modificar; su contenido es el mismo.)

También hornea los splashes de la pantalla de título en español
(lang-es/splashes-es.txt -> assets/minecraft/texts/splashes.txt): el
cliente solo trae la lista en inglés y no lleva claves de idioma, así que
no se puede traducir por los lang/*.json.

También sube a 1.0 el volumen declarado de la música en sounds.json (las
pistas tranquilas de music.* traen 0.4 y en el móvil casi no se oyen); los
efectos de sonido no se tocan.

Formato EAGP v2.0 (verificable en el compilador oficial de lax1dude,
EPKCompiler.java): cabecera "EAGPKG$$" + u8 ver + u8 nombre + u16 comentario
+ u64 timestamp + u32 registros + u8 compresión, seguida de registros HEAD
(u8 clave + u32 valor + '>') y FILE (u8 ruta + u32 tam+5 + u32 CRC32 +
contenido + ':>'), terminando en "END$" y el trailer ":::YEE:>".
Todos los enteros son big-endian. Requiere el modulo brotli (pip install brotli).

Idempotente: si las entradas ya existen con el mismo contenido no toca el
archivo (salvo que el bloque embebido no tenga el formato troceado original,
ver mas abajo); si el contenido de lang-es difiere, lo reemplaza en su span.
Tras escribir,
relee el HTML y valida el EPK completo (CRC de cada fichero, conteo,
final exacto) antes de darlo por bueno.

Procedencia de lang-es/minecraft.json: es_es.json vanilla de Mojang (espejo
Blu3Smoke/minecraft-language-files) reparado a JSON estricto: el original
trae comillas sin escapar dentro de los valores y saltos de linea literales,
que el parser tolerante del EPK acepta pero el gestor de recursos vanilla
(zeus_mods) rechaza con "Skipped language file". Reparado escapando lo crudo
sin cambiar textos ni claves (4810). Las claves ausentes caen a en_us.
eagler.json e iris.json son traducciones completas de sus en_us.

Uso: python3 scripts/patch-zeus-epk.py [v262|v264|v263] (por defecto, v262).
En la 26.4 no se restaura en_us desde git: el cliente descargado ya trae
el inglés real de su versión y se conserva tal cual.
"""
import base64
import gzip
import os
import subprocess
import json
import re
import struct
import sys
import time
import zipfile
import zlib
from pathlib import Path

try:
    import brotli
except ImportError:
    sys.exit("Falta el modulo brotli: pip install brotli")

RAIZ = Path(__file__).resolve().parent.parent
HTML = RAIZ / "public" / "client" / "v262" / "index.html"
VARIANTES = ("v262", "v264", "v263")
LANG_ES = RAIZ / "lang-es"
# Los otros 8 idiomas del pack se hornean también en el EPK, tomados del zip
# del mod de idiomas (ver la cabecera del archivo).
IDIOMAS_EXTRA = ["fr_fr", "de_de", "it_it", "pt_br", "ca_es", "ja_jp",
                 "ko_kr", "ru_ru"]


def cargar_idiomas_extra():
    """Bytes de assets/minecraft/lang/<codigo>.json desde el zip del mod."""
    zips = sorted((RAIZ / "zeus-mods").glob("idiomas x10 (*).zip"))
    if not zips:
        sys.exit("Falta el zip del mod de idiomas en zeus-mods/; abortando.")
    datos = {}
    with zipfile.ZipFile(zips[-1]) as z:
        for codigo in IDIOMAS_EXTRA:
            ruta = f"assets/minecraft/lang/{codigo}.json"
            try:
                datos[codigo] = z.read(ruta)
            except KeyError:
                sys.exit(f"El mod {zips[-1].name} no trae {ruta}; abortando.")
    return datos
ENTRADAS = [
    ("minecraft.json", "assets/minecraft/lang/es_es.json"),
    ("eagler.json", "assets/eagler/lang/es_es.json"),
    ("iris.json", "assets/iris/lang/es_es.json"),
]
# Splashes de la pantalla de título en español: el cliente solo trae la
# lista en inglés (assets/minecraft/texts/splashes.txt, sin claves de
# idioma, así que no se puede traducir por lang/*.json). Si existe
# lang-es/splashes-es.txt se hornea sustituyendo ese registro.
RUTA_SPLASHES = "assets/minecraft/texts/splashes.txt"


def cargar_splashes_es():
    ruta = LANG_ES / "splashes-es.txt"
    return ruta.read_bytes() if ruta.exists() else None

_originales_cache = None


def cargar_originales(ruta_html=None, variante="v262"):
    """en_us originales (bytes) de los tres espacios. En la 26.2 salen del
    cliente sin parchear (git dadfff7^) porque el horneado antiguo los
    habia sustituido por espanol; se cachean en /tmp/en-original.json.
    En la 26.4 el HTML descargado ya trae el ingles real de esa version:
    se usan tal cual los del propio archivo (nunca se sobrescriben)."""
    if variante != "v262":
        txt = ruta_html.read_text(encoding="utf-8")
        _b, _c, data = extraer_payload(txt)
        fich = dict(parsear_epk(data)["ficheros"])
        return {
            ns: fich[f"assets/{ns}/lang/en_us.json"]
            for ns in ("minecraft", "eagler", "iris")
        }
    global _originales_cache
    if _originales_cache is not None:
        return _originales_cache
    cache = "/tmp/en-original.json"
    if os.path.exists(cache):
        datos = json.load(open(cache, encoding="utf-8"))
    else:
        txt = subprocess.run(
            ["git", "show", "dadfff7^:public/client/v262/index.html"],
            cwd=str(RAIZ), capture_output=True, check=True).stdout
        _b, _c, data = extraer_payload(txt.decode("utf-8"))
        fich = dict(parsear_epk(data)["ficheros"])
        datos = {}
        crudos = {}
        for ns in ("minecraft", "eagler", "iris"):
            crudo = fich[f"assets/{ns}/lang/en_us.json"]
            datos[ns] = json.loads(crudo)
            crudos[ns] = crudo
        json.dump(datos, open(cache, "w", encoding="utf-8"), ensure_ascii=False)
        _originales_cache = crudos
        return _originales_cache
    _originales_cache = {
        ns: json.dumps(datos[ns], ensure_ascii=False, indent=4).encode("utf-8")
        for ns in ("minecraft", "eagler", "iris")}
    return _originales_cache
BLOQUE_RE = re.compile(
    r'(<script[^>]*id="eag-inline-assets-br"[^>]*>)(.*?)(</script>)', re.S
)


def parsear_epk(data: bytes):
    """Parseo estricto del EAGP. Devuelve dict con campos y offsets clave."""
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

    def u8():
        return take(1)[0]

    def u16():
        return struct.unpack(">H", take(2))[0]

    def u32():
        return struct.unpack(">I", take(4))[0]

    def u64():
        return struct.unpack(">Q", take(8))[0]

    version = take(u8())
    nombre = take(u8())
    comentario = take(u16())
    timestamp = u64()
    count_off = off
    count = u32()
    comp = chr(u8())

    ficheros = []  # (ruta, contenido)
    spans = {}  # ruta -> (inicio, fin) del contenido en data
    heads = 0
    while True:
        tag = data[off:off + 4]
        if tag == b"HEAD":
            off += 4
            clave = take(u8())
            valor = take(u32())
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
    if take(8) != b":::YEE:>":
        raise ValueError("trailer :::YEE:> no encontrado")
    if off != len(data):
        raise ValueError(f"sobran {len(data) - off} bytes tras el trailer")
    return {
        "version": version, "nombre": nombre, "comentario": comentario,
        "timestamp": timestamp, "count": count, "count_off": count_off,
        "comp": comp, "heads": heads, "ficheros": ficheros, "end_off": end_off,
        "spans": spans,
    }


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


def extraer_payload(html: str):
    m = BLOQUE_RE.search(html)
    if not m:
        raise ValueError("bloque eag-inline-assets-br no encontrado")
    crudo = base64.b64decode(re.sub(r"\s+", "", m.group(2)))
    return m, crudo, brotli.decompress(crudo)


def codigo_idioma_correcto(codigo, contenido):
    """El language.code interno debe coincidir con el nombre del fichero
    (fr_fr.json → "fr_fr"), como en los archivos oficiales de Mojang.

    Los espejos de idiomas traen códigos ISO 639-2 (fra_FR, deu_DE…) y el
    selector puede descartar los ficheros que no cuadran. Si ya cuadra, se
    devuelven los bytes tal cual (idempotente); si no, se reescribe solo
    esa clave con el mismo formato con el que build-idiomas.py escribe el
    zip, para que el EPK y el zip sigan coincidiendo byte a byte.
    """
    try:
        datos = json.loads(contenido.decode("utf-8"))
    except Exception:
        return contenido
    if not isinstance(datos, dict) or datos.get("language.code") == codigo:
        return contenido
    datos["language.code"] = codigo
    return json.dumps(datos, ensure_ascii=False, indent=4).encode("utf-8")


def volumen_musica_alto(datos):
    """Sube a 1.0 el volumen (<1) declarado de la musica en sounds.json.

    Las pistas tranquilas de music.* traen volume 0.4 por defecto; en el
    movil apenas se oyen. Solo se tocan los eventos music.* y music_disc.*;
    si ninguno necesita cambio, devuelve los bytes tal cual (idempotente).
    """
    sj = json.loads(datos.decode("utf-8"))
    cambio = False
    for evento, defn in sj.items():
        if not (evento.startswith("music.") or evento.startswith("music_disc.")):
            continue
        if not isinstance(defn, dict):
            continue
        for s in defn.get("sounds", []):
            if (isinstance(s, dict)
                    and isinstance(s.get("volume"), (int, float))
                    and not isinstance(s.get("volume"), bool)
                    and s["volume"] < 1.0):
                s["volume"] = 1.0
                cambio = True
    if not cambio:
        return datos
    return json.dumps(sj, ensure_ascii=False,
                      separators=(',', ':')).encode("utf-8")



BLOQUE_RE_PLANO = re.compile(
    r'(<script[^>]*id="eag-inline-assets"[^>]*>)(.*?)(</script>)', re.S
)


def extraer_payload_plano(html: str):
    """Bloque eag-inline-assets (sin -br) de la 26.3: base64 directo del
    EPK con compresion 'G' (gzip), sin brotli. Devuelve (match, bytes)."""
    m = BLOQUE_RE_PLANO.search(html)
    if not m:
        raise ValueError("bloque eag-inline-assets no encontrado")
    crudo = base64.b64decode(re.sub(r"\s+", "", m.group(2)))
    return m, crudo


def partir_cabecera_epk_g(data: bytes):
    """Cabecera de un EPK 'G': devuelve el prefijo antes del contador, el
    contador, la compresion, donde empieza el gzip y el trailer de 8."""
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
    """Registros HEAD/FILE/END$ del interior ya descomprimido (EPK 'G').
    Los spans son relativos al interior; la estructura de cada registro
    FILE es la misma que en el EPK sin comprimir de la 26.2/26.4."""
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
            take(u8())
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


def _reemplazar_en_span(datos: bytes, spans, ruta, contenido):
    ini, fin = spans[ruta]
    crc = zlib.crc32(contenido) & 0xFFFFFFFF
    trabajo = bytearray(datos[:ini] + contenido + datos[fin:])
    struct.pack_into(">I", trabajo, ini - 8, len(contenido) + 5)
    struct.pack_into(">I", trabajo, ini - 4, crc)
    return bytes(trabajo)


def main_plano(ruta_html):
    """Hornea los idiomas en la 26.3 (empaquetado plano, EPK 'G'): los
    mismos cambios que main() hace sobre el interior descomprimido, y
    luego se recomprime con gzip y se sustituye el bloque entero."""
    html = ruta_html.read_text(encoding="utf-8")
    bloque, crudo = extraer_payload_plano(html)
    cab = partir_cabecera_epk_g(crudo)
    if cab["comp"] != "G":
        sys.exit(f"EPK plano con compresion '{cab['comp']}': se esperaba 'G'.")
    if cab["trailer"] != b":::YEE:>":
        sys.exit("Trailer :::YEE:> no encontrado en el EPK plano.")
    inner = gzip.decompress(crudo[cab["inicio_gzip"]:-8])

    trabajo = inner
    epk = parsear_registros(trabajo)
    meta_txt = dict(epk["ficheros"]).get("pack.mcmeta")
    if meta_txt is None:
        sys.exit("pack.mcmeta no encontrado en el EPK; abortando.")
    meta = json.loads(meta_txt.decode("utf-8"))
    idiomas_extra = cargar_idiomas_extra()
    registros_meta = {"es_es": {"name": "Espa\u00f1ol", "region": "Espa\u00f1a",
                                 "bidirectional": False}}
    for codigo, contenido in idiomas_extra.items():
        datos_idioma = json.loads(contenido.decode("utf-8"))
        registros_meta[codigo] = {
            "name": datos_idioma.get("language.name", codigo),
            "region": datos_idioma.get("language.region", ""),
            "bidirectional": False}
    faltan_meta = [c for c in registros_meta
                   if c not in meta.get("language", {})]
    if faltan_meta:
        for codigo in faltan_meta:
            meta.setdefault("language", {})[codigo] = registros_meta[codigo]
        nuevo_meta = json.dumps(
            meta, ensure_ascii=False, separators=(',', ':')).encode("utf-8")
        trabajo = _reemplazar_en_span(trabajo, epk["spans"], "pack.mcmeta",
                                      nuevo_meta)
        epk = parsear_registros(trabajo)
        print("pack.mcmeta: idiomas registrados: " + ", ".join(faltan_meta)
              + f" ({len(nuevo_meta)} bytes)")
    else:
        print("pack.mcmeta: los idiomas ya estaban registrados")

    presentes = dict(epk["ficheros"])
    por_anadir = []
    por_reemplazar = []
    entradas_todas = [((LANG_ES / origen).read_bytes(), destino)
                      for origen, destino in ENTRADAS]
    for codigo, contenido in idiomas_extra.items():
        entradas_todas.append(
            (codigo_idioma_correcto(codigo, contenido),
             f"assets/minecraft/lang/{codigo}.json"))
    if "assets/minecraft/sounds.json" in presentes:
        entradas_todas.append(
            (volumen_musica_alto(presentes["assets/minecraft/sounds.json"]),
             "assets/minecraft/sounds.json"))
    splashes_es = cargar_splashes_es()
    if splashes_es is not None and RUTA_SPLASHES in presentes:
        entradas_todas.append((splashes_es, RUTA_SPLASHES))
    # En la 26.3 el en_us descargado ya es el real de su version: se
    # conserva tal cual (entradas iguales a las presentes, se omiten).
    for ns in ("minecraft", "eagler", "iris"):
        ruta_en = f"assets/{ns}/lang/en_us.json"
        if ruta_en in presentes:
            entradas_todas.append((presentes[ruta_en], ruta_en))
    for contenido, destino in entradas_todas:
        if destino in presentes and presentes[destino] == contenido:
            print(f"ya presente y al dia, se omite: {destino}")
        elif destino in presentes:
            por_reemplazar.append((destino, contenido))
        else:
            por_anadir.append((destino, contenido))
    for destino, contenido in por_reemplazar:
        trabajo = _reemplazar_en_span(trabajo, epk["spans"], destino,
                                      contenido)
        epk = parsear_registros(trabajo)
        print(f"contenido actualizado: {destino} ({len(contenido)} bytes)")
    if por_anadir:
        for destino, contenido in por_anadir:
            print(f"añadiendo {destino} ({len(contenido)} bytes)")
        registros = b"".join(registro_file(r, c) for r, c in por_anadir)
        trabajo = (trabajo[:epk["end_off"]] + registros
                   + trabajo[epk["end_off"]:])
    nuevo_count = cab["count"] + len(por_anadir)
    epk_final = (cab["prefijo"] + struct.pack(">I", nuevo_count) + b"G"
                 + gzip.compress(trabajo, compresslevel=9, mtime=0)
                 + cab["trailer"])
    b64 = base64.b64encode(epk_final).decode("ascii")
    cuerpo = "\n" + "\n".join(
        b64[i:i + 262144] for i in range(0, len(b64), 262144)) + "\n"
    etiqueta = re.sub(r'data-size="\d+"', f'data-size="{len(epk_final)}"',
                      bloque.group(1))
    if (epk_final == crudo and bloque.group(2) == cuerpo
            and etiqueta == bloque.group(1)):
        print("es_es ya estaba en el EPK y el troceado es el correcto; "
              "sin cambios.")
        return
    html2 = (html[:bloque.start()] + etiqueta + cuerpo + bloque.group(3)
             + html[bloque.end():])
    tmp = ruta_html.with_suffix(".html.tmp")
    tmp.write_text(html2, encoding="utf-8")
    tmp.replace(ruta_html)
    print(f"escrito {ruta_html.relative_to(RAIZ)}")

    # Verificacion completa del resultado escrito.
    html3 = ruta_html.read_text(encoding="utf-8")
    _b, crudo3 = extraer_payload_plano(html3)
    if crudo3 != epk_final:
        sys.exit("VERIFICACION FALLO: el payload releido no coincide")
    cab3 = partir_cabecera_epk_g(crudo3)
    if cab3["count"] != nuevo_count:
        sys.exit("VERIFICACION FALLO: conteo de la cabecera incorrecto")
    inner3 = gzip.decompress(crudo3[cab3["inicio_gzip"]:-8])
    epk3 = parsear_registros(inner3)
    meta3 = json.loads(dict(epk3["ficheros"])["pack.mcmeta"].decode("utf-8"))
    if meta3.get("language", {}).get("es_es", {}).get("name") != "Espa\u00f1ol":
        sys.exit("VERIFICACION FALLO: es_es no registrado en pack.mcmeta")
    por_ruta = dict(epk3["ficheros"])
    for destino, contenido in por_anadir + por_reemplazar:
        if por_ruta.get(destino) != contenido:
            sys.exit(f"VERIFICACION FALLO: contenido incorrecto en {destino}")
    print(f"verificado: {len(epk3['ficheros'])} ficheros, "
          f"{epk3['heads']} HEAD, count={cab3['count']}, CRCs y trailer OK")


def main():
    variante = sys.argv[1] if len(sys.argv) > 1 else "v262"
    if variante not in VARIANTES:
        sys.exit(f"Variante no valida: {variante} (usa {', '.join(VARIANTES)}).")
    ruta_html = RAIZ / "public" / "client" / variante / "index.html"
    if variante == "v263":
        # La 26.3 viene empaquetada en plano (EPK 'G' sin brotli): hornea
        # sobre el interior descomprimido y recomprime al sustituir.
        main_plano(ruta_html)
        return
    html = ruta_html.read_text(encoding="utf-8")
    bloque, crudo, data = extraer_payload(html)
    epk = parsear_epk(data)
    if epk["comp"] != "0":
        sys.exit(f"EPK con compresion '{epk['comp']}': este script solo "
                 f"soporta EPK sin compresion interna (comp='0').")
    # 1) Registrar los idiomas horneados en el indice de pack.mcmeta: la
    #    lista de Options -> Language sale de esa seccion "language"; sin
    #    la entrada, el idioma no aparece en el juego. OJO: build-musica.py
    #    copia esta misma seccion tal cual en el pack.mcmeta de cada EPK de
    #    musica (el juego fusiona los EPK en un solo pack vanilla y el
    #    pack.mcmeta efectivo puede salir de cualquiera de ellos: si el de
    #    musica no trae la seccion, el selector se queda sin idiomas).
    data_trabajo = data
    epk_trabajo = epk
    meta_txt = dict(epk["ficheros"]).get("pack.mcmeta")
    if meta_txt is None:
        sys.exit("pack.mcmeta no encontrado en el EPK; abortando.")
    meta = json.loads(meta_txt.decode("utf-8"))
    idiomas_extra = cargar_idiomas_extra()
    registros = {"es_es": {"name": "Español", "region": "España",
                           "bidirectional": False}}
    for codigo, contenido in idiomas_extra.items():
        datos_idioma = json.loads(contenido.decode("utf-8"))
        registros[codigo] = {
            "name": datos_idioma.get("language.name", codigo),
            "region": datos_idioma.get("language.region", ""),
            "bidirectional": False}
    faltan_meta = [c for c in registros
                   if c not in meta.get("language", {})]
    if faltan_meta:
        for codigo in faltan_meta:
            meta.setdefault("language", {})[codigo] = registros[codigo]
        nuevo_meta = json.dumps(
            meta, ensure_ascii=False, separators=(',', ':')).encode("utf-8")
        ini, fin = epk["spans"]["pack.mcmeta"]
        crc = zlib.crc32(nuevo_meta) & 0xFFFFFFFF
        data_trabajo = bytearray(data[:ini] + nuevo_meta + data[fin:])
        struct.pack_into(">I", data_trabajo, ini - 8, len(nuevo_meta) + 5)
        struct.pack_into(">I", data_trabajo, ini - 4, crc)
        data_trabajo = bytes(data_trabajo)
        epk_trabajo = parsear_epk(data_trabajo)
        print("pack.mcmeta: idiomas registrados: " + ", ".join(faltan_meta)
              + f" ({len(nuevo_meta)} bytes)")
    else:
        print("pack.mcmeta: los idiomas ya estaban registrados")

    presentes = dict(epk_trabajo["ficheros"])
    por_anadir = []
    por_reemplazar = []
    entradas_todas = [( (LANG_ES / origen).read_bytes(), destino)
                      for origen, destino in ENTRADAS]
    for codigo, contenido in idiomas_extra.items():
        entradas_todas.append(
            (codigo_idioma_correcto(codigo, contenido),
             f"assets/minecraft/lang/{codigo}.json"))
    if "assets/minecraft/sounds.json" in presentes:
        entradas_todas.append(
            (volumen_musica_alto(presentes["assets/minecraft/sounds.json"]),
             "assets/minecraft/sounds.json"))
    splashes_es = cargar_splashes_es()
    if splashes_es is not None and RUTA_SPLASHES in presentes:
        entradas_todas.append((splashes_es, RUTA_SPLASHES))
    originales_en = cargar_originales(ruta_html, variante)
    for ns in ("minecraft", "eagler", "iris"):
        entradas_todas.append(
            (originales_en[ns], f"assets/{ns}/lang/en_us.json"))
    for contenido, destino in entradas_todas:
        if destino in presentes and presentes[destino] == contenido:
            print(f"ya presente y al dia, se omite: {destino}")
        elif destino in presentes:
            por_reemplazar.append((destino, contenido))
        else:
            por_anadir.append((destino, contenido))
    # Reemplazar contenido en su span (mismo truco que pack.mcmeta,
    # reparseando tras cada cambio porque los offsets se desplazan).
    for destino, contenido in por_reemplazar:
        ini, fin = epk_trabajo["spans"][destino]
        crc = zlib.crc32(contenido) & 0xFFFFFFFF
        data_trabajo = bytearray(data_trabajo[:ini] + contenido + data_trabajo[fin:])
        struct.pack_into(">I", data_trabajo, ini - 8, len(contenido) + 5)
        struct.pack_into(">I", data_trabajo, ini - 4, crc)
        data_trabajo = bytes(data_trabajo)
        epk_trabajo = parsear_epk(data_trabajo)
        print(f"contenido actualizado: {destino} ({len(contenido)} bytes)")
    nuevo_count = epk_trabajo["count"] + len(por_anadir)
    if por_anadir or data_trabajo != data:
        for destino, contenido in por_anadir:
            print(f"añadiendo {destino} ({len(contenido)} bytes)")
        registros = b"".join(registro_file(r, c) for r, c in por_anadir)
        data2 = bytearray(data_trabajo[:epk_trabajo["end_off"]] + registros
                          + data_trabajo[epk_trabajo["end_off"]:])
        data2[epk_trabajo["count_off"]:epk_trabajo["count_off"] + 4] = struct.pack(">I", nuevo_count)
        data2 = bytes(data2)
        t0 = time.time()
        comprimido = brotli.compress(data2, quality=11)
        print(f"brotli: {len(data)} -> {len(data2)} bytes crudos, "
              f"{len(comprimido)} comprimidos ({time.time() - t0:.1f}s)")
    else:
        data2 = data
        comprimido = crudo

    # El bloque original va troceado en lineas de 262144 caracteres, con
    # salto inicial y final. El Web Worker del servidor integrado decodifica
    # su copia del payload esperando ese troceado: con todo el base64 en una
    # sola linea falla al cargar el mundo ("Could not download EPK file
    # eagler-inline-payload://assets.epk"). Se reproduce el formato exacto
    # (y se normaliza un bloque ya escrito en una linea).
    b64 = base64.b64encode(comprimido).decode("ascii")
    cuerpo = "\n" + "\n".join(
        b64[i:i + 262144] for i in range(0, len(b64), 262144)) + "\n"

    etiqueta = bloque.group(1)
    etiqueta = re.sub(r'data-size="\d+"', f'data-size="{len(comprimido)}"', etiqueta)
    etiqueta = re.sub(r'data-raw-size="\d+"', f'data-raw-size="{len(data2)}"', etiqueta)
    if (data2 == data and bloque.group(2) == cuerpo
            and etiqueta == bloque.group(1)):
        print("es_es ya estaba en el EPK y el troceado es el correcto; "
              "sin cambios.")
        return
    html2 = (html[:bloque.start()] + etiqueta + cuerpo + bloque.group(3)
             + html[bloque.end():])

    tmp = ruta_html.with_suffix(".html.tmp")
    tmp.write_text(html2, encoding="utf-8")
    tmp.replace(ruta_html)
    print(f"escrito {ruta_html.relative_to(RAIZ)}")

    # Verificacion completa del resultado escrito.
    html3 = ruta_html.read_text(encoding="utf-8")
    _b, crudo3, data3 = extraer_payload(html3)
    if crudo3 != comprimido or data3 != data2:
        sys.exit("VERIFICACION FALLO: el payload releido no coincide")
    epk3 = parsear_epk(data3)
    if epk3["count"] != nuevo_count:
        sys.exit("VERIFICACION FALLO: conteo de la cabecera incorrecto")
    meta3 = json.loads(dict(epk3["ficheros"])["pack.mcmeta"].decode("utf-8"))
    if meta3.get("language", {}).get("es_es", {}).get("name") != "Español":
        sys.exit("VERIFICACION FALLO: es_es no registrado en pack.mcmeta")
    por_ruta = dict(epk3["ficheros"])
    for destino, contenido in por_anadir + por_reemplazar:
        if por_ruta.get(destino) != contenido:
            sys.exit(f"VERIFICACION FALLO: contenido incorrecto en {destino}")
    print(f"verificado: {len(epk3['ficheros'])} ficheros, "
          f"{epk3['heads']} HEAD, count={epk3['count']}, CRCs y trailer OK")


if __name__ == "__main__":
    main()
