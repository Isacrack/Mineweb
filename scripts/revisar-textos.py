#!/usr/bin/env python3
"""PC virtual revisor de textos: audita TODOS los idiomas del cliente horneado.

Compara el español empaquetado en public/client/v262/index.html (es_es en
los tres espacios minecraft/eagler/iris; el en_us horneado debe ser el
inglés real original) contra el en_us original del cliente sin parchear
(git dadfff7^) y contra lang-es/*.json y el zip del mod de idioma. Busca:

  - claves del original ausentes en español (saldrían crudas en el juego)
  - marcadores %s / %1$s / %% que no coinciden con el original
  - '%' sueltos no válidos en los valores en español
  - valores vacíos donde el original no está vacío
  - valores iguales a la clave, caracteres de reemplazo (U+FFFD) o de control
  - claves duplicadas en el JSON empaquetado
  - diferencias entre el EPK, lang-es/ y el zip del mod

Los valores idénticos al inglés se listan aparte como avisos (suelen ser
nombres propios, símbolos o formatos, pero hay que echarles un ojo).

Uso:  python3 scripts/revisar-textos.py [--original /tmp/en-original.json]
Salida: resumen por comprobación; código de salida 1 si algo falla.
"""
import gzip
import importlib.util
import json
import os
import re
import struct
import subprocess
import sys
import zipfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = os.path.join(RAIZ, 'public/client/v262/index.html')
CACHE_ORIG = '/tmp/en-original.json'
TOKEN_RE = re.compile(r'%(\d+)\$([sdf%])|%([sdf%])')
TOKEN_TEXTO_RE = re.compile(r'%(?:\d+\$)?[sdf%]')
PALABRAS_INGLES = re.compile(
    r'\b(the|and|you|your|with|from|this|that|are|will|can|not|for|all|when|use|set|add)\b',
    re.IGNORECASE)


def cargar_mod_patch():
    spec = importlib.util.spec_from_file_location(
        'patch_epk', os.path.join(RAIZ, 'scripts/patch-zeus-epk.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def entradas_epk(html):
    pk = cargar_mod_patch()
    _bloque, _crudo, data = pk.extraer_payload(html)
    epk = pk.parsear_epk(data)
    return {ruta: contenido for ruta, contenido in epk['ficheros']}


def rutas_epk_v2(data):
    """Rutas FILE de un EPK v2 (registros gzip tras la cabecera, comp 'G').

    Devuelve (rutas, contenido de pack.mcmeta o None)."""
    if data[:8] != b'EAGPKG$$':
        raise ValueError('magic EAGPKG$$ no encontrado')
    off = 8
    off += 1 + data[off]          # versión
    off += 1 + data[off]          # nombre
    off += 2                      # comentario (u16) + su contenido
    off += struct.unpack('>H', data[off - 2:off])[0]
    off += 8                      # timestamp
    count = struct.unpack('>I', data[off:off + 4])[0]
    off += 4
    if data[off:off + 1] != b'G':
        raise ValueError('comp distinto de G en EPK v2')
    off += 1
    if data[-8:] != b':::YEE:>':
        raise ValueError('trailer :::YEE:> ausente')
    inner = gzip.decompress(data[off:-8])
    rutas = []
    meta = None
    registros = 0
    o = 0
    while True:
        tag = inner[o:o + 4]
        o += 4
        if tag == b'END$':
            break
        if tag == b'HEAD':
            kl = inner[o]
            vl = struct.unpack('>I', inner[o + 1 + kl:o + 1 + kl + 4])[0]
            o += 1 + kl + 4 + vl + 1
        elif tag == b'FILE':
            pl = inner[o]
            ruta_f = inner[o + 1:o + 1 + pl].decode('utf-8')
            rutas.append(ruta_f)
            tam = struct.unpack('>I', inner[o + 1 + pl:o + 1 + pl + 4])[0]
            if ruta_f == 'pack.mcmeta':
                ini = o + 1 + pl + 8
                meta = inner[ini:ini + tam - 5]
            o += 1 + pl + 8 + (tam - 5) + 2
        else:
            raise ValueError(f'registro desconocido {tag!r}')
        registros += 1
    if registros != count:
        raise ValueError(f'count de cabecera {count} != registros {registros}')
    return rutas, meta


def originales():
    if os.path.exists(CACHE_ORIG):
        return json.load(open(CACHE_ORIG, encoding='utf-8'))
    print('Extrayendo el en_us original del cliente sin parchear (dadfff7^)...')
    bruto = subprocess.run(
        ['git', 'show', 'dadfff7^:public/client/v262/index.html'],
        cwd=RAIZ, capture_output=True, check=True).stdout
    ficheros = entradas_epk(bruto.decode('utf-8'))
    out = {}
    for ns in ('minecraft', 'eagler', 'iris'):
        out[ns] = json.loads(ficheros[f'assets/{ns}/lang/en_us.json'])
    json.dump(out, open(CACHE_ORIG, 'w', encoding='utf-8'), ensure_ascii=False)
    return out


def cargar_estricto(texto):
    """Parsea JSON y devuelve (dict, duplicadas). Falla si hay claves repetidas."""
    pares = json.loads(texto, object_pairs_hook=lambda p: p)
    claves = [k for k, _v in pares]
    dups = sorted({k for k in claves if claves.count(k) > 1})
    return dict(pares), dups


def tokens(valor):
    """Marcadores normalizados: los %s sin numerar se expanden en orden a
    %1$s, %2$s... para poder comparar con los numerados (reordenar es válido)."""
    out = []
    n = 0
    for m in TOKEN_RE.finditer(valor or ''):
        if m.group(3) is not None:
            if m.group(3) == '%':
                out.append('%%')
            else:
                n += 1
                out.append(f'%{n}${m.group(3)}')
        elif m.group(2) == '%':
            out.append('%%')
        else:
            out.append(f'%{m.group(1)}${m.group(2)}')
    out.sort()
    return out


def resto_marcadores(valor):
    """Lo que queda tras quitar todos los marcadores válidos: si queda un '%', es suelto."""
    return TOKEN_TEXTO_RE.sub('', valor or '')


def main():
    global CACHE_ORIG
    fallos = []
    avisos = []

    def falla(msg):
        fallos.append(msg)

    if '--original' in sys.argv:
        CACHE_ORIG = sys.argv[sys.argv.index('--original') + 1]

    orig = originales()
    horneado = entradas_epk(open(HTML, encoding='utf-8').read())

    for ns in ('minecraft', 'eagler', 'iris'):
        en = orig[ns]
        textos = {}
        for lang in ('es_es', 'en_us'):
            ruta = f'assets/{ns}/lang/{lang}.json'
            crudo = horneado[ruta].decode('utf-8')
            datos, dups = cargar_estricto(crudo)
            textos[lang] = datos
            for k in dups:
                falla(f'{ruta}: clave duplicada en el JSON: {k}')
        es = textos['es_es']
        enus = textos['en_us']
        disco = json.load(open(os.path.join(RAIZ, 'lang-es', f'{ns}.json'), encoding='utf-8'))
        if set(disco) != set(es):
            falla(f'{ns}: lang-es y el EPK difieren en claves '
                  f'({len(set(disco) ^ set(es))} distintas)')
        if enus != en:
            falla(f'{ns}: en_us horneado no es el inglés real original '
                  f'(antes llevaba el español inyectado y elegir English no funcionaba)')

        faltan = sorted(set(en) - set(es))
        for k in faltan:
            falla(f'{ns}: SIN TRADUCIR (saldría la clave cruda): {k}')
        sobran = sorted(set(es) - set(en))
        print(f'[{ns}] original: {len(en)} | español: {len(es)} | '
              f'claves solo en español (de la foto antigua): {len(sobran)}')

        identicos = []
        for k, valor_en in en.items():
            if k not in es:
                continue
            valor_es = es[k]
            tok_en, tok_es = tokens(valor_en), tokens(valor_es)
            sobran_es = [t for t in tok_es if tok_es.count(t) > tok_en.count(t)]
            if sobran_es and not k.startswith('translation.test.'):
                # Marcadores de más en español: el juego no pasa tantos argumentos (riesgo de fallo al formatear)
                falla(f'{ns}: marcadores de más en {k}: EN {valor_en!r} vs ES {valor_es!r}')
            elif tok_en != tok_es:
                avisos.append((ns, k + ' [marcadores de menos]', f'EN {valor_en!r}'))
            if not k.startswith('translation.test.') and '%' in resto_marcadores(valor_es):
                falla(f"{ns}: '%' suelto no válido en {k}: {valor_es!r}")
            if valor_es == k:
                falla(f'{ns}: el valor es la propia clave en {k}')
            if valor_es == '' and valor_en != '':
                falla(f'{ns}: valor vacío donde el original no lo está: {k}')
            if '�' in valor_es or any(
                    ord(c) < 32 and c not in '\n\t' for c in valor_es):
                falla(f'{ns}: caracteres corruptos en {k}: {valor_es!r}')
            if valor_es == valor_en and valor_en != '':
                identicos.append((k, valor_en))
        for k, v in identicos:
            # Idéntico al inglés: aviso siempre. Falla solo si parece una frase
            # en inglés sin traducir (y no es un título de pista/pintura ni una descripción de disco)
            es_titulo = k.startswith(('music.', 'jukebox_song.', 'painting.')) or k.endswith('.desc')
            if PALABRAS_INGLES.search(v) and not es_titulo and v.strip().endswith(('.', '!', '?')):
                falla(f'{ns}: posible inglés sin traducir: {k} = {v!r}')
            else:
                avisos.append((ns, k, v))
        print(f'[{ns}] idénticos al inglés (avisos): {len(identicos)}')

    # Zip del mod de idioma: el minecraft debe ser el mismo archivo completo.
    zips = [f for f in os.listdir(os.path.join(RAIZ, 'zeus-mods'))
            if f.startswith('idiomas') and f.endswith('.zip')]
    if len(zips) != 1:
        falla(f'mod: se esperaba 1 zip del pack de idiomas, hay {len(zips)}: {zips}')
    else:
        z = zipfile.ZipFile(os.path.join(RAIZ, 'zeus-mods', zips[0]))
        mc_disco = json.load(open(os.path.join(RAIZ, 'lang-es/minecraft.json'), encoding='utf-8'))
        datos_es = json.loads(z.read('assets/minecraft/lang/es_es.json'))
        if datos_es != mc_disco:
            falla(f'mod {zips[0]}: assets/minecraft/lang/es_es.json no coincide con lang-es/minecraft.json')
        datos_en = json.loads(z.read('assets/minecraft/lang/en_us.json'))
        if datos_en != orig['minecraft']:
            falla(f'mod {zips[0]}: en_us no es el inglés real original '
                  f'(el antiguo mod metía el español como en_us)')
        for lang in ('fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru'):
            try:
                datos = json.loads(z.read(f'assets/minecraft/lang/{lang}.json'))
                if len(datos) < 1000:
                    falla(f'mod {zips[0]}: {lang} trae solo {len(datos)} claves')
                if datos.get('language.code') != lang:
                    falla(f'mod {zips[0]}: {lang}.json trae language.code '
                          f'{datos.get("language.code")!r} en vez de {lang!r} '
                          f'(el selector puede descartarlo)')
            except Exception as e:
                falla(f'mod {zips[0]}: {lang} no es JSON válido: {e}')
        lua_mod = z.read('main.lua').decode('utf-8')
        if 'setOption' in lua_mod:
            falla(f'mod {zips[0]}: main.lua fuerza el idioma con setOption '
                  f'(la elección del selector debe respetarse)')
        print(f'[mod] {zips[0]}: es_es = lang-es, en_us = inglés real, '
              f'10 idiomas JSON válidos, sin forzar idioma')

    # Los otros 8 idiomas van horneados en el EPK (mismo contenido que el
    # zip del mod) y registrados en pack.mcmeta: sin registro, el selector
    # de Options -> Language no los ofrece aunque el fichero exista.
    meta = json.loads(horneado['pack.mcmeta'].decode('utf-8'))
    idiomas_meta = meta.get('language', {})
    zmod = zipfile.ZipFile(os.path.join(RAIZ, 'zeus-mods', zips[0])) if len(zips) == 1 else None
    for lang in ('fr_fr', 'de_de', 'it_it', 'pt_br', 'ca_es', 'ja_jp', 'ko_kr', 'ru_ru'):
        ruta = f'assets/minecraft/lang/{lang}.json'
        if ruta not in horneado:
            falla(f'{ruta}: falta en el EPK horneado (Options -> Language no lo ofrece)')
            continue
        datos = json.loads(horneado[ruta].decode('utf-8'))
        if len(datos) < 1000:
            falla(f'{ruta}: solo {len(datos)} claves horneadas')
        if datos.get('language.code') != lang:
            falla(f'{ruta}: language.code interno '
                  f'{datos.get("language.code")!r} != {lang!r} '
                  f'(el selector puede descartar el idioma)')
        if zmod is not None and datos != json.loads(zmod.read(ruta).decode('utf-8')):
            falla(f'{ruta}: el EPK y el zip del mod difieren')
        if lang not in idiomas_meta:
            falla(f'pack.mcmeta: {lang} no está registrado en la sección language')
    # zh_cn viene del cliente original: también debe cuadrar y estar registrado.
    ruta_zh = 'assets/minecraft/lang/zh_cn.json'
    if ruta_zh not in horneado:
        falla(f'{ruta_zh}: falta en el EPK horneado')
    elif json.loads(horneado[ruta_zh].decode('utf-8')).get('language.code') != 'zh_cn':
        falla(f'{ruta_zh}: language.code interno != "zh_cn"')
    if 'zh_cn' not in idiomas_meta:
        falla('pack.mcmeta: zh_cn no está registrado en la sección language')
    print('[idiomas] 8 idiomas horneados en el EPK y registrados en pack.mcmeta')

    # EPKs de música oficial junto al cliente: exactamente los .ogg que pide
    # sounds.json para music/* y records/*, sin duplicados entre EPKs.
    dir_v262 = os.path.join(RAIZ, 'public/client/v262')
    epks_musica = sorted(f for f in os.listdir(dir_v262)
                         if re.fullmatch(r'music\d*\.epk', f))
    rutas_musica = []
    for f in epks_musica:
        try:
            # pack.mcmeta queda fuera del recuento de .ogg (no es audio) pero
            # debe estar: sin formato declarado, el juego lo trata mal. Y su
            # sección "language" debe ser la misma que la del cliente: el
            # juego fusiona los EPK en un solo pack vanilla y el pack.mcmeta
            # efectivo puede salir de este EPK; sin la sección, Options ->
            # Language se queda sin idiomas aunque assets.epk la traiga.
            estas, meta_epk = rutas_epk_v2(open(os.path.join(dir_v262, f), 'rb').read())
            if 'pack.mcmeta' not in estas:
                falla(f'música {f}: falta pack.mcmeta (min/max_format)')
            else:
                meta_musica = json.loads(meta_epk.decode('utf-8'))
                if meta_musica.get('language', {}) != idiomas_meta:
                    falla(f'música {f}: su pack.mcmeta no trae la misma sección '
                          f'language que el cliente (el selector de idiomas '
                          f'se queda vacío)')
            rutas_musica += [r for r in estas if r != 'pack.mcmeta']
        except Exception as e:
            falla(f'música {f}: EPK v2 inválido: {e}')
    sj = json.loads(horneado['assets/minecraft/sounds.json'])
    pedidos = set()
    flojos = []
    for evento, defn in sj.items():
        for s in defn.get('sounds', []):
            if isinstance(s, dict) and s.get('type') != 'event':
                nm = s.get('name', '')
                if nm.startswith('music/') or nm.startswith('records/'):
                    pedidos.add(f'assets/minecraft/sounds/{nm}.ogg')
            if (evento.startswith('music.') or evento.startswith('music_disc.')) \
                    and isinstance(s, dict) \
                    and isinstance(s.get('volume'), (int, float)) \
                    and s['volume'] < 1.0:
                flojos.append(f"{evento}:{s.get('name')}={s['volume']}")
    if flojos:
        falla(f'música: volumen declarado <1 en {len(flojos)} sonidos '
              f'(en el movil no se oye): {flojos[:5]}')
    if set(rutas_musica) != pedidos or len(rutas_musica) != len(set(rutas_musica)):
        falla(f'música: los EPK traen {len(rutas_musica)} rutas y sounds.json pide '
              f'{len(pedidos)} (faltan {sorted(pedidos - set(rutas_musica))[:5]}, '
              f'sobran {sorted(set(rutas_musica) - pedidos)[:5]})')
    else:
        print(f'[música] {len(epks_musica)} EPKs con los {len(pedidos)} .ogg '
              f'oficiales que pide sounds.json, volumen de music.* a 1.0')

    print()
    if avisos:
        print(f'--- Avisos: {len(avisos)} valores idénticos al inglés (revisar que sean nombres propios/símbolos) ---')
        with open('/tmp/avisos-ingles.txt', 'w', encoding='utf-8') as f:
            for ns, k, v in avisos:
                f.write(f'{ns} {k} = {v!r}\n')
        print('Lista completa en /tmp/avisos-ingles.txt')
    print()
    if fallos:
        print(f'=== FALLAN {len(fallos)} comprobaciones ===')
        for m in fallos[:200]:
            print(' -', m)
        if len(fallos) > 200:
            print(f' ... y {len(fallos) - 200} más')
        return 1
    print('=== TODO CORRECTO: ningún texto sale crudo ni en inglés ===')
    return 0


if __name__ == '__main__':
    sys.exit(main())
