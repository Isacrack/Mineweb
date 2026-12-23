#!/usr/bin/env python3
"""Genera public/xray-pack.zip: pack de recursos «Xray» para los clientes
zeus (26.2/26.3/26.4).

Extrae el EPK de assets del cliente horneado (bloque eag-inline-assets-br
de public/client/<variante>/index.html, vía scripts/patch-zeus-epk.py),
copia las texturas de las rocas y tierras comunes sustituyéndolas por PNG
totalmente transparentes de las mismas dimensiones, y empaqueta todo con
un pack.mcmeta con el mismo formato que declara el cliente ([88,0]).

Con el pack activado en el juego (Opciones → Packs de recursos → importar
el .zip y activarlo), la piedra, la tierra, el deepslate y demás rocas de
la lista no se ven; quedan visibles los minerales, la bedrock, los
líquidos y todo lo que no esté en la lista. Es el método clásico de los
packs Xray de texturas transparentes.

Requiere el módulo brotli (venv: /tmp/venv264/bin/python), igual que
patch-zeus-epk.py. Uso: python3 scripts/build-xray-pack.py [v262|v263|v264]
(por defecto v262; las texturas de roca son las mismas en las tres).
"""
import importlib.util
import json
import pathlib
import struct
import sys
import zipfile
import zlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent

_spec = importlib.util.spec_from_file_location(
    'patch_zeus_epk', RAIZ / 'scripts' / 'patch-zeus-epk.py')
pz = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pz)

# Texturas que pasan a invisibles: rocas y tierras comunes del subsuelo
# (y la superficie más repetida). Los minerales NO están en la lista.
OCULTAR = [
    'stone', 'granite', 'diorite', 'andesite',
    'cobblestone', 'mossy_cobblestone',
    'dirt', 'coarse_dirt', 'rooted_dirt',
    'grass_block_side', 'grass_block_top', 'grass_block_overlay',
    'podzol_side', 'podzol_top', 'mycelium_side', 'mycelium_top',
    'sand', 'red_sand', 'gravel', 'clay',
    'sandstone', 'sandstone_top', 'sandstone_bottom',
    'red_sandstone', 'red_sandstone_top', 'red_sandstone_bottom',
    'deepslate', 'cobbled_deepslate', 'tuff', 'calcite', 'dripstone_block',
    'end_stone', 'netherrack', 'soul_sand', 'soul_soil',
    'basalt', 'basalt_top', 'basalt_bottom', 'basalt_side', 'smooth_basalt',
    'blackstone', 'cobbled_blackstone',
    'mud', 'packed_mud', 'snow', 'snow_block',
    'stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks',
    'deepslate_bricks', 'deepslate_tiles',
    'infested_stone', 'infested_deepslate',
    'sculk', 'sculk_sensor_bottom', 'sculk_sensor_side', 'sculk_sensor_top',
]

PREFIJO = 'assets/minecraft/textures/block/'


def png_transparente(ancho: int, alto: int) -> bytes:
    """PNG 8 bits RGBA con todos los píxeles a alpha 0 (invisible)."""
    def chunk(tipo: bytes, datos: bytes) -> bytes:
        cuerpo = tipo + datos
        return (struct.pack('>I', len(datos)) + cuerpo
                + struct.pack('>I', zlib.crc32(cuerpo) & 0xFFFFFFFF))

    ihdr = struct.pack('>IIBBBBB', ancho, alto, 8, 6, 0, 0, 0)
    fila = b'\x00' + b'\x00\x00\x00\x00' * ancho
    idat = zlib.compress(fila * alto, 9)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr)
            + chunk(b'IDAT', idat) + chunk(b'IEND', b''))


def dimensiones(png: bytes):
    return struct.unpack('>II', png[16:24])


def main():
    variante = sys.argv[1] if len(sys.argv) > 1 else 'v262'
    ruta_html = RAIZ / 'public' / 'client' / variante / 'index.html'
    html = ruta_html.read_text(encoding='utf-8')
    _, _, epk_bytes = pz.extraer_payload(html)
    ficheros = dict(pz.parsear_epk(epk_bytes)['ficheros'])

    meta = json.loads(ficheros['pack.mcmeta'].decode('utf-8'))
    formato_min = meta['pack']['min_format']
    formato_max = meta['pack']['max_format']
    pack_mcmeta = {
        'pack': {
            'min_format': formato_min,
            'max_format': formato_max,
            'description': 'Xray iesCraft: rocas invisibles, minerales visibles',
        }
    }

    entradas = {'pack.mcmeta': json.dumps(
        pack_mcmeta, ensure_ascii=False, separators=(',', ':')).encode('utf-8')}
    ocultas = []
    ausentes = []
    for nombre in OCULTAR:
        ruta = f'{PREFIJO}{nombre}.png'
        original = ficheros.get(ruta)
        if original is None:
            ausentes.append(nombre)
            continue
        ancho, alto = dimensiones(original)
        entradas[ruta] = png_transparente(ancho, alto)
        ocultas.append(nombre)

    destino = RAIZ / 'public' / 'xray-pack.zip'
    fecha = (2026, 1, 1, 0, 0, 0)
    with zipfile.ZipFile(destino, 'w', zipfile.ZIP_DEFLATED) as z:
        for ruta in sorted(entradas):
            info = zipfile.ZipInfo(ruta, date_time=fecha)
            info.external_attr = 0o644 << 16
            z.writestr(info, entradas[ruta], compress_type=zipfile.ZIP_DEFLATED)

    # Validación: el zip abre, el mcmeta parsea y cada PNG es transparente
    # con las dimensiones del original.
    with zipfile.ZipFile(destino) as z:
        mal = z.testzip()
        assert mal is None, f'zip corrupto en {mal}'
        nombres = z.namelist()
        json.loads(z.read('pack.mcmeta').decode('utf-8'))
        for nombre in ocultas:
            ruta = f'{PREFIJO}{nombre}.png'
            datos = z.read(ruta)
            ancho, alto = dimensiones(datos)
            o_ancho, o_alto = dimensiones(ficheros[ruta])
            assert (ancho, alto) == (o_ancho, o_alto), f'dims {ruta}'
            crudo = zlib.decompress(_idat(datos))
            assert all(b == 0 for b in crudo), f'no transparente {ruta}'
    print(f'{destino}: {len(nombres)} entradas, {len(ocultas)} texturas '
          f'ocultadas, ausentes en el EPK: {ausentes or "ninguna"}')


def _idat(png: bytes) -> bytes:
    """Concatena los datos IDAT de un PNG (para la validación)."""
    off = 8
    datos = b''
    while off < len(png):
        tam = struct.unpack('>I', png[off:off + 4])[0]
        tipo = png[off + 4:off + 8]
        if tipo == b'IDAT':
            datos += png[off + 8:off + 8 + tam]
        off += 12 + tam
        if tipo == b'IEND':
            break
    return datos


if __name__ == '__main__':
    main()
