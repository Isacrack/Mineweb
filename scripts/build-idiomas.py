#!/usr/bin/env python3
"""Construye el mod 'Idiomas x10' para zeus 26.2 en zeus-mods/.

Los archivos de Blu3Smoke (idiomas oficiales de Mojang) no son JSON estricto:
traen comillas sin escapar dentro de los valores (advMode.*) y saltos de
linea literales dentro de los valores (de_de, ja_jp, ru_ru). Se parsean con
un lector tolerante con retroceso y luego cada idioma se cruza contra el
en_us original del cliente (git dadfff7^):
  - solo se conservan claves que existen en el original (nada de claves de
    otra version, que podrian traer marcadores distintos),
  - si los marcadores %s/%d de una clave no cuadran con el original, la
    clave se descarta (en el juego caera al ingles).

Uso:  python3 scripts/build-idiomas.py [--instalar] [--dir DIR]
Los idiomas candidatos se leen de --dir (por defecto /tmp/panda, el archivo
de PandaDevOfficial/Minecraft-All-Lang con los idiomas oficiales recientes;
si no, vale el de Blu3Smoke/minecraft-language-files, de 1.16.1, con el
parser tolerante). Con --instalar escribe zeus-mods/idiomas x10 (1.0.0).zip;
sin el, solo deja el directorio temporal en /tmp/modidiomas.
"""
import importlib.util
import json
import re
import shutil
import sys
import zipfile
from collections import Counter
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CANDIDATOS = ["fr_fr", "de_de", "it_it", "pt_br", "ca_es", "ja_jp", "ko_kr", "ru_ru"]
TOKEN_RE = re.compile(r"%(?:\d+\$)?[sdf%]|%%")
CLAVE_RE = re.compile(r"^[A-Za-z0-9_./-]+$")
VERSION = "1.0.0"
NOMBRE_ZIP = f"idiomas x10 ({VERSION}).zip"


def tokens(valor):
    return Counter(TOKEN_RE.findall(valor or ""))


class FalloParseo(Exception):
    def __init__(self, mensaje, sospechoso):
        super().__init__(mensaje)
        self.sospechoso = sospechoso


def leer_cadena(texto, i, forzar):
    """Lee una cadena JSON tolerante desde texto[i]=='"'.
    Devuelve (valor, nuevo_i, indice_del_cierre). Una comilla cierra solo si
    el siguiente caracter no-espacio es ':', ',' o '}', y nunca si su indice
    esta en `forzar` (reintentos con retroceso)."""
    n = len(texto)
    i += 1
    partes = []
    while i < n:
        c = texto[i]
        if c == "\\" and i + 1 < n:
            esc = texto[i + 1]
            mapa = {'n': '\n', 't': '\t', 'r': '\r', 'b': '\b', 'f': '\f',
                    '/': '/', '\\': '\\', '"': '"'}
            if esc == 'u' and i + 5 < n + 1:
                partes.append(chr(int(texto[i + 2:i + 6], 16)))
                i += 6
                continue
            partes.append(mapa.get(esc, esc))
            i += 2
            continue
        if c == '"' and i not in forzar:
            j = i + 1
            while j < n and texto[j] in ' \t\r\n':
                j += 1
            if j >= n or texto[j] in ':,}':
                return ''.join(partes), i + 1, i
        partes.append(c)
        i += 1
    raise ValueError("cadena sin cerrar")


def parsear_tolerante(texto, forzar):
    n = len(texto)
    i = 0
    while i < n and texto[i] in ' \t\r\n':
        i += 1
    if texto[i] != '{':
        raise FalloParseo("no empieza por {", None)
    i += 1
    out = {}
    sospechoso = None      # primer cierre de valor desde la ultima pareja OK
    ultimo_cierre_clave = None
    while True:
        while i < n and texto[i] in ' \t\r\n':
            i += 1
        if i >= n:
            raise FalloParseo("fichero cortado", sospechoso or ultimo_cierre_clave)
        if texto[i] == '}':
            return out
        if texto[i] != '"':
            raise FalloParseo(f"esperaba comilla de clave en {i}",
                              sospechoso or ultimo_cierre_clave)
        try:
            clave, i, cierre = leer_cadena(texto, i, forzar)
        except ValueError:
            raise FalloParseo("clave sin cerrar",
                              sospechoso or ultimo_cierre_clave)
        ultimo_cierre_clave = cierre
        if not CLAVE_RE.match(clave):
            raise FalloParseo(f"clave imposible: {clave!r}",
                              sospechoso or ultimo_cierre_clave)
        while i < n and texto[i] in ' \t\r\n':
            i += 1
        if i >= n or texto[i] != ':':
            raise FalloParseo(f"esperaba ':' tras {clave!r} en {i}",
                              sospechoso or ultimo_cierre_clave)
        i += 1
        # Clave y ':' buenos: el cierre del valor anterior queda probado.
        sospechoso = None
        while i < n and texto[i] in ' \t\r\n':
            i += 1
        try:
            valor, i, cierre_val = leer_cadena(texto, i, forzar)
        except ValueError:
            raise FalloParseo(f"valor sin cerrar en {clave!r}",
                              sospechoso or ultimo_cierre_clave)
        sospechoso = cierre_val
        out[clave] = valor
        while i < n and texto[i] in ' \t\r\n':
            i += 1
        if i < n and texto[i] == ',':
            i += 1
        elif i < n and texto[i] == '}':
            return out
        else:
            raise FalloParseo(f"esperaba ',' o '}}' tras {clave!r} en {i}",
                              sospechoso)


def parsear_con_reparacion(texto):
    """Reintenta forzando como literal la comilla sospechosa de cada fallo."""
    forzar = set()
    for _ in range(1000):
        try:
            return parsear_tolerante(texto, forzar)
        except FalloParseo as e:
            if e.sospechoso is None or e.sospechoso in forzar:
                raise
            forzar.add(e.sospechoso)
    raise ValueError("demasiados reintentos de reparacion")


def limpiar(valor):
    return ''.join(c for c in valor if c >= ' ' or c in '\n\t')


def cargar_originales():
    spec = importlib.util.spec_from_file_location(
        "patcher", str(RAIZ / "scripts" / "patch-zeus-epk.py"))
    patcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patcher)
    return patcher.cargar_originales()


def main():
    instalar = "--instalar" in sys.argv
    salida = Path("/tmp/modidiomas")
    if salida.exists():
        shutil.rmtree(salida)
    destino_lang = salida / "assets" / "minecraft" / "lang"
    destino_lang.mkdir(parents=True)

    originales_bytes = cargar_originales()
    en_mc = json.loads(originales_bytes["minecraft"])
    print(f"en_us original minecraft: {len(en_mc)} claves")

    registro = {}

    def registrar(lang, datos):
        registro[lang] = {
            "name": datos.get("language.name", lang),
            "region": datos.get("language.region", ""),
            "bidirectional": False,
        }
        (destino_lang / f"{lang}.json").write_text(
            json.dumps(datos, ensure_ascii=False, indent=4), encoding="utf-8")

    # en_us: ingles real original (bytes tal cual salen del cliente).
    (destino_lang / "en_us.json").write_bytes(originales_bytes["minecraft"])
    registrar("en_us", en_mc)

    # es_es: nuestra traduccion completa en disco.
    es_disco = json.loads((RAIZ / "lang-es" / "minecraft.json").read_text(encoding="utf-8"))
    registrar("es_es", es_disco)

    dir_fuente = "/tmp/panda"
    if "--dir" in sys.argv:
        dir_fuente = sys.argv[sys.argv.index("--dir") + 1]
    for lang in CANDIDATOS:
        ruta = Path(dir_fuente) / f"{lang}.json"
        crudo = ruta.read_text(encoding="utf-8")
        try:
            datos = json.loads(crudo)
            forma = "estricto"
        except Exception:
            datos = parsear_con_reparacion(crudo)
            forma = "tolerante"
        en_el_original = [k for k in datos if k in en_mc]
        cobertura = 100.0 * len(en_el_original) / len(en_mc)
        salida_lang = {}
        descartadas = 0
        for k in en_el_original:
            v = limpiar(datos[k])
            if tokens(v) != tokens(en_mc[k]):
                descartadas += 1
                continue
            salida_lang[k] = v
        for k in ("language.name", "language.region"):
            if k in datos:
                salida_lang[k] = limpiar(datos[k])
        # El código interno debe coincidir con el del fichero, como en los
        # archivos oficiales de Mojang (fr_fr.json trae "fr_fr"): los
        # espejos traen códigos ISO 639-2 (fra_FR, deu_DE…) y el selector
        # de idiomas puede descartar los ficheros que no cuadran.
        salida_lang["language.code"] = lang
        print(f"{lang}: parseo {forma}, {len(datos)} claves, cobertura del "
              f"original {cobertura:.1f}%, descartadas por marcadores "
              f"{descartadas}, quedan {len(salida_lang)} | "
              f"{salida_lang.get('language.name')} / {salida_lang.get('language.region')}")
        registrar(lang, salida_lang)

    # eagler e iris: solo original ingles + nuestro espanol (los otros
    # idiomas caen al en_us del propio espacio, como hace el juego vanilla).
    for ns in ("eagler", "iris"):
        d = salida / "assets" / ns / "lang"
        d.mkdir(parents=True)
        (d / "en_us.json").write_bytes(originales_bytes[ns])
        shutil.copy(RAIZ / "lang-es" / f"{ns}.json", d / "es_es.json")

    orden = ["en_us", "es_es", "fr_fr", "de_de", "it_it", "pt_br",
             "ca_es", "ja_jp", "ko_kr", "ru_ru"]
    pack = {
        "pack": {
            "min_format": [88, 0],
            "max_format": [88, 0],
            "description": "Idiomas x10 (en, es, fr, de, it, pt, ca, ja, ko, ru)",
        },
        "language": {lang: registro[lang] for lang in orden},
    }
    (salida / "pack.mcmeta").write_text(
        json.dumps(pack, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    (salida / "metadata.json").write_text(json.dumps({
        "id": "idiomas",
        "name": "Idiomas x10 (pack de idiomas)",
        "version": VERSION,
        "description": ("10 idiomas para la 26.2: English, Espanol completo, "
                        "Francais, Deutsch, Italiano, Portugues, Catala, "
                        "Japanese, Korean y Russian. Elige en Options -> "
                        "Language; la eleccion se guarda y se respeta. El "
                        "en_us es el ingles real (este pack sustituye al "
                        "antiguo mod de espanol, que metia el espanol como "
                        "en_us y rompia el ingles). eagler/iris traen en_us "
                        "y es_es."),
        "authors": ["Quenq-server"],
        "icon": "icon.png",
        "main": "main.lua",
        "api": 1,
        "minecraft": ["26.*"],
    }, ensure_ascii=False, indent=2), encoding="utf-8")

    (salida / "main.lua").write_text(
        '-- Idiomas x10 para Zeus 26.2/26.3 (pack de recursos de idioma).\n'
        '--\n'
        '-- Trae 10 idiomas registrados en su pack.mcmeta: aparecen en\n'
        '-- Options -> Language y la eleccion del jugador se respeta tal cual\n'
        '-- (este mod NO fuerza ningun idioma al cargar: el antiguo mod de\n'
        '-- espanol metia el espanol como en_us y elegir English no funcionaba).\n'
        '-- El en_us del pack es el ingles real original.\n'
        '\n'
        'chat.print("Mod Idiomas x10 cargado: elige idioma en Options -> Language.")\n'
        '\n'
        'commands.register("idioma", function(_args, raw)\n'
        '  chat.print("Idiomas: English, Espanol, Francais, Deutsch, Italiano, Portugues, Catala, Japanese, Korean, Russian. Elige en Options -> Language.")\n'
        'end)\n',
        encoding="utf-8")

    # icon.png: del mod anterior si existe; si no, sin icono (el zip ya
    # construido lo trae; este script solo lo copia cuando lo encuentra).
    zips_previos = sorted((RAIZ / "zeus-mods").glob("español (*).zip"))
    if not zips_previos:
        zips_previos = sorted((RAIZ / "zeus-mods").glob("idiomas x10 (*).zip"))
    if zips_previos:
        with zipfile.ZipFile(zips_previos[-1]) as z:
            (salida / "icon.png").write_bytes(z.read("icon.png"))

    for p in sorted(salida.rglob("*")):
        if p.is_file():
            print(f"  {p.relative_to(salida)} ({p.stat().st_size} B)")

    if instalar:
        destino = RAIZ / "zeus-mods" / NOMBRE_ZIP
        with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
            for p in sorted(salida.rglob("*")):
                if p.is_file():
                    z.write(p, p.relative_to(salida))
        print(f"zip escrito: {destino} ({destino.stat().st_size} B)")
    else:
        print(f"directorio preparado en {salida} (usa --instalar para zippear en zeus-mods/)")


if __name__ == "__main__":
    main()
