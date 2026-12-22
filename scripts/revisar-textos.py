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
import importlib.util
import json
import os
import re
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
            except Exception as e:
                falla(f'mod {zips[0]}: {lang} no es JSON válido: {e}')
        lua_mod = z.read('main.lua').decode('utf-8')
        if 'setOption' in lua_mod:
            falla(f'mod {zips[0]}: main.lua fuerza el idioma con setOption '
                  f'(la elección del selector debe respetarse)')
        print(f'[mod] {zips[0]}: es_es = lang-es, en_us = inglés real, '
              f'10 idiomas JSON válidos, sin forzar idioma')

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
