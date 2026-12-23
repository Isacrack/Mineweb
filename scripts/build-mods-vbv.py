#!/usr/bin/env python3
"""Genera los mods .zip de VBV propios en public/vbv-mods/.

Sigue el formato de VBV/docs/importable-mods.md: paquetes .zip de datos
(items.json / content.json / events.json + assets), sin Java (los .jar no
se ejecutan nunca en VBV). Las texturas PNG 16x16 se dibujan aqui mismo
(struct/zlib), como hace VBV/examples/build_example_mods.py, para no
guardar binarios sueltos en el repo.

Mods incluidos:
- decoracion: bloques decorativos con luz y recetas (items.json no hace
  falta: el item de cada bloque es el propio bloque).
- mobs: trofeos de criaturas (cabezas y un peluche de slime como bloques)
  y un huevo dorado comestible. VBV aun no registra mobs nuevos
  (entities.json se lee pero no se aplica), asi que no hay mobs nuevos:
  solo decoracion tematica.
- morph: disfraces lite. Totems que al usarse dan efectos (invisibilidad,
  velocidad/fuerza, salto) via events.json. El morph de verdad (que tu
  modelo se convierta en un mob) no es posible en este formato.

Uso: python3 scripts/build-mods-vbv.py
"""
import json
import struct
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'vbv-mods'


def png(rows, palette):
    height = len(rows)
    width = len(rows[0])
    raw = bytearray()
    for row in rows:
        raw.append(0)
        for ch in row:
            raw.extend(palette[ch])
    def chunk(kind, data):
        body = kind + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xFFFFFFFF)
    header = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')


def grid(fill):
    return [[fill] * 16 for _ in range(16)]


def rect(g, x0, y0, x1, y1, ch):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            g[y][x] = ch


def px(g, x, y, ch):
    g[y][x] = ch


def rows(g):
    return [''.join(r) for r in g]


def shade(g, ch, every=5, seed=7):
    for y in range(16):
        for x in range(16):
            if (x * 7 + y * 13 + seed) % every == 0 and g[y][x] not in '.':
                g[y][x] = ch


# ---------------- texturas ----------------

def tex_farol():
    g = grid('k')
    rect(g, 2, 2, 13, 13, 'f')
    rect(g, 4, 4, 11, 11, 'o')
    rect(g, 6, 6, 9, 9, 'w')
    px(g, 5, 5, 'y'); px(g, 10, 10, 'y'); px(g, 10, 5, 'y'); px(g, 5, 10, 'y')
    return rows(g), {
        'k': (35, 35, 38, 255), 'f': (58, 58, 64, 255), 'o': (245, 168, 61, 255),
        'w': (255, 217, 138, 255), 'y': (255, 243, 176, 255)}


def tex_banco():
    g = grid('p')
    for y in (3, 7, 11, 15):
        rect(g, 0, y, 15, y, 'd')
    for (x, y) in [(2, 1), (9, 1), (6, 5), (13, 5), (3, 9), (11, 9), (7, 13), (14, 13)]:
        px(g, x, y, 'n')
    return rows(g), {'p': (138, 90, 43, 255), 'd': (93, 59, 24, 255), 'n': (60, 42, 18, 255)}


def tex_maceta():
    g = grid('g')
    rect(g, 0, 5, 15, 15, 't')
    rect(g, 0, 5, 15, 6, 'l')
    rect(g, 0, 14, 15, 15, 'T')
    for (x, y) in [(2, 1), (5, 2), (8, 0), (11, 2), (14, 1), (6, 3), (12, 3)]:
        px(g, x, y, 's')
    for (x, y, c) in [(3, 2, 'r'), (10, 1, 'y'), (13, 3, 'r'), (7, 4, 'y')]:
        px(g, x, y, c)
    rect(g, 3, 2, 3, 4, 'g'); rect(g, 10, 1, 10, 3, 'g')
    return rows(g), {
        'g': (76, 154, 76, 255), 's': (107, 74, 47, 255), 'r': (224, 69, 90, 255),
        'y': (242, 209, 61, 255), 't': (182, 92, 56, 255), 'l': (205, 115, 80, 255),
        'T': (156, 74, 44, 255)}


def tex_alfombra():
    g = grid('r')
    rect(g, 1, 1, 14, 14, 'R')
    rect(g, 2, 2, 13, 13, 'r')
    for y in range(16):
        for x in range(16):
            if abs(x - 7) + abs(y - 7) <= 3:
                g[y][x] = 'y'
    px(g, 7, 7, 'o')
    for (x, y) in [(4, 4), (11, 4), (4, 11), (11, 11)]:
        px(g, x, y, 'o')
    return rows(g), {
        'r': (158, 27, 27, 255), 'R': (201, 58, 58, 255),
        'y': (232, 182, 76, 255), 'o': (240, 140, 60, 255)}


def tex_cabeza_creeper():
    g = grid('g')
    shade(g, 'G')
    rect(g, 3, 4, 4, 5, 'd'); rect(g, 11, 4, 12, 5, 'd')
    rect(g, 7, 6, 8, 9, 'd')
    rect(g, 5, 10, 6, 11, 'd'); rect(g, 9, 10, 10, 11, 'd')
    px(g, 5, 12, 'd'); px(g, 6, 12, 'd'); px(g, 9, 12, 'd'); px(g, 10, 12, 'd')
    return rows(g), {'g': (88, 181, 49, 255), 'G': (77, 163, 44, 255), 'd': (28, 28, 28, 255)}


def tex_cabeza_zombie():
    g = grid('z')
    shade(g, 'Z')
    rect(g, 3, 5, 5, 6, 'd'); rect(g, 10, 5, 12, 6, 'd')
    rect(g, 5, 12, 10, 12, 'd')
    px(g, 7, 12, 'z'); px(g, 9, 12, 'z')
    return rows(g), {'z': (93, 125, 95, 255), 'Z': (82, 111, 84, 255), 'd': (24, 24, 24, 255)}


def tex_cabeza_esqueleto():
    g = grid('b')
    shade(g, 'B')
    rect(g, 3, 4, 5, 7, 'd'); rect(g, 10, 4, 12, 7, 'd')
    px(g, 7, 9, 'd'); px(g, 8, 9, 'd'); px(g, 7, 10, 'd')
    for x in (5, 7, 9, 11):
        rect(g, x, 12, x, 14, 'd')
    return rows(g), {'b': (214, 214, 200, 255), 'B': (188, 188, 171, 255), 'd': (30, 30, 30, 255)}


def tex_peluche_slime():
    g = grid('s')
    rect(g, 0, 14, 15, 15, 'S'); rect(g, 14, 0, 15, 15, 'S')
    rect(g, 3, 3, 6, 5, 'h')
    rect(g, 5, 8, 6, 9, 'd'); rect(g, 9, 8, 10, 9, 'd')
    px(g, 7, 11, 'd'); px(g, 8, 11, 'd')
    return rows(g), {
        's': (121, 210, 189, 255), 'S': (87, 191, 169, 255),
        'h': (168, 232, 216, 255), 'd': (30, 40, 38, 255)}


def tex_huevo_dorado():
    g = grid('.')
    spans = [(6, 9, 2), (5, 10, 3), (5, 10, 4)]
    rect(g, 6, 2, 9, 2, 'w'); rect(g, 5, 3, 10, 4, 'w')
    rect(g, 4, 5, 11, 10, 'w'); rect(g, 5, 11, 10, 12, 'w'); rect(g, 6, 13, 9, 13, 'w')
    for x in range(4, 12):
        px(g, x, 5, 'g'); px(g, x, 10, 'g')
    for (x, y) in [(7, 3), (10, 6), (5, 9), (9, 11), (6, 12), (8, 7)]:
        px(g, x, y, 'y')
    return rows(g), {
        '.': (0, 0, 0, 0), 'w': (247, 243, 232, 255),
        'y': (242, 197, 61, 255), 'g': (217, 210, 189, 255)}


def tex_totem(kind):
    g = grid('.')
    rect(g, 7, 11, 8, 15, 'm')
    rect(g, 7, 13, 8, 13, 'd')
    if kind == 'camuflaje':
        rect(g, 4, 2, 11, 9, 'g'); rect(g, 4, 5, 11, 6, 'd'); rect(g, 6, 8, 9, 9, 'l')
        px(g, 7, 1, 'l'); px(g, 8, 1, 'l')
        pal = {'g': (87, 166, 57, 255), 'd': (32, 64, 28, 255), 'l': (143, 206, 110, 255)}
    elif kind == 'lobo':
        rect(g, 4, 2, 11, 9, 'g')
        rect(g, 4, 1, 5, 2, 'd'); rect(g, 10, 1, 11, 2, 'd')
        rect(g, 5, 5, 6, 6, 'd'); rect(g, 9, 5, 10, 6, 'd')
        rect(g, 6, 8, 9, 9, 'l'); rect(g, 7, 8, 8, 8, 'd')
        pal = {'g': (141, 141, 141, 255), 'd': (85, 85, 85, 255), 'l': (207, 207, 207, 255)}
    else:  # salto (rana)
        rect(g, 4, 3, 11, 10, 'g')
        rect(g, 4, 1, 6, 3, 'g'); rect(g, 9, 1, 11, 3, 'g')
        px(g, 5, 2, 'w'); px(g, 10, 2, 'w'); px(g, 5, 3, 'd'); px(g, 10, 3, 'd')
        rect(g, 6, 9, 9, 9, 'd'); px(g, 6, 8, 'd'); px(g, 9, 8, 'd')
        pal = {'g': (127, 212, 168, 255), 'd': (30, 40, 38, 255), 'w': (250, 250, 250, 255)}
    pal['.'] = (0, 0, 0, 0)
    pal['m'] = (122, 82, 48, 255)
    return rows(g), pal


# ---------------- piezas de mod ----------------

def info(mod_id, name, desc, provides):
    return {
        'schema': 1, 'id': mod_id, 'name': name, 'version': '1.0.0',
        'description': desc, 'authors': ['IES Craft'], 'provides': provides,
        'survival': True, 'multiplayer': False,
        'requires': {'vbvclient': '>=2.0.0', 'fabricloader': '>=0.15.0', 'fabric-api': '*'}}


def block_files(mod, bid, tex_png):
    """blockstates + modelos + textura de un bloque (cube_all)."""
    return {
        f'assets/{mod}/blockstates/{bid}.json': json.dumps(
            {'variants': {'': {'model': f'{mod}:block/{bid}'}}}).encode(),
        f'assets/{mod}/models/block/{bid}.json': json.dumps(
            {'parent': 'minecraft:block/cube_all',
             'textures': {'all': f'{mod}:block/{bid}'}}).encode(),
        f'assets/{mod}/models/item/{bid}.json': json.dumps(
            {'parent': f'{mod}:block/{bid}'}).encode(),
        f'assets/{mod}/textures/block/{bid}.png': tex_png,
    }


def shaped(pattern, key, result, count=1, mod=''):
    return {'type': 'minecraft:crafting_shaped', 'pattern': pattern, 'key': key,
            'result': {'id': f'{mod}:{result}', 'count': count}}


def shapeless(ingredients, result, count=1, mod=''):
    return {'type': 'minecraft:crafting_shapeless', 'ingredients': ingredients,
            'result': {'id': f'{mod}:{result}', 'count': count}}


def item_of(item):
    return {'item': item}


MODS = {}

# ---- decoracion: bloques con recetas ----
def build_decoracion():
    mod = 'decoracion'
    bloques = [
        ('farol', 'Farol cálido', tex_farol, 0.4, 1.0, 14, 'lantern', 'functional_blocks'),
        ('banco', 'Banco de madera', tex_banco, 1.5, 2.0, 0, 'wood', 'building_blocks'),
        ('maceta', 'Maceta con flores', tex_maceta, 0.6, 1.0, 0, 'grass', 'natural_blocks'),
        ('alfombra', 'Alfombra roja', tex_alfombra, 0.1, 0.1, 0, 'wool', 'colored_blocks'),
    ]
    files = {'info.json': json.dumps(info(
        mod, 'Decoración IES',
        'Bloques de decoración para tus casas: un farol con luz, un banco de madera, una maceta con flores y una alfombra roja, con sus recetas de crafteo.',
        ['block', 'recipe']), ensure_ascii=False, indent=2).encode()}
    entries = []
    for bid, name, tex, hardness, resistance, light, sound, tab in bloques:
        entries.append({'id': bid, 'name': name, 'hardness': hardness,
                        'resistance': resistance, 'light': light,
                        'sound': sound, 'creative_tab': tab})
        r, pal = tex()
        files.update(block_files(mod, bid, png(r, pal)))
    recetas = [
        shaped(['III', 'IWI', 'III'],
               {'I': item_of('minecraft:iron_ingot'), 'W': item_of('minecraft:glowstone_dust')},
               'farol', mod=mod),
        shaped(['###', '# #'], {'#': item_of('minecraft:oak_planks')}, 'banco', mod=mod),
        shapeless(['minecraft:flower_pot', 'minecraft:poppy'], 'maceta', mod=mod),
        shapeless(['minecraft:red_wool', 'minecraft:red_wool'], 'alfombra', count=2, mod=mod),
    ]
    files['content.json'] = json.dumps(
        {'blocks': entries, 'recipes': recetas}, ensure_ascii=False, indent=2).encode()
    return files


# ---- mobs: trofeos de criaturas (VBV aun no registra mobs nuevos) ----
def build_mobs():
    mod = 'mobs'
    bloques = [
        ('cabeza_creeper', 'Trofeo: cabeza de creeper', tex_cabeza_creeper, 'grass'),
        ('cabeza_zombie', 'Trofeo: cabeza de zombi', tex_cabeza_zombie, 'stone'),
        ('cabeza_esqueleto', 'Trofeo: cabeza de esqueleto', tex_cabeza_esqueleto, 'bone_block'),
        ('peluche_slime', 'Peluche de slime', tex_peluche_slime, 'slime_block'),
    ]
    files = {'info.json': json.dumps(info(
        mod, 'Criaturas IES',
        'Trofeos decorativos de criaturas (cabezas de creeper, zombi y esqueleto; peluche de slime) y un huevo dorado comestible. VBV aun no registra mobs nuevos (entities.json no se aplica): son bloques decorativos temáticos, con sus recetas.',
        ['block', 'item', 'recipe']), ensure_ascii=False, indent=2).encode()}
    entries = []
    for bid, name, tex, sound in bloques:
        entries.append({'id': bid, 'name': name, 'hardness': 0.5, 'resistance': 1.0,
                        'sound': sound, 'creative_tab': 'colored_blocks'})
        r, pal = tex()
        files.update(block_files(mod, bid, png(r, pal)))
    r, pal = tex_huevo_dorado()
    files['assets/mobs/textures/item/huevo_dorado.png'] = png(r, pal)
    files['items.json'] = json.dumps({'items': [
        {'id': 'huevo_dorado', 'name': 'Huevo dorado', 'rarity': 'rare',
         'food': {'nutrition': 4, 'saturation': 4.8}, 'creative_tab': 'food_and_drinks'},
    ]}, ensure_ascii=False, indent=2).encode()
    recetas = [
        shapeless(['minecraft:gunpowder'] * 4 + ['minecraft:green_dye'], 'cabeza_creeper', mod=mod),
        shapeless(['minecraft:rotten_flesh'] * 4 + ['minecraft:green_dye'], 'cabeza_zombie', mod=mod),
        shapeless(['minecraft:bone'] * 4 + ['minecraft:white_dye'], 'cabeza_esqueleto', mod=mod),
        shapeless(['minecraft:slime_ball'] * 4, 'peluche_slime', mod=mod),
        shaped(['###', '#G#', '###'],
               {'#': item_of('minecraft:gold_nugget'), 'G': item_of('minecraft:egg')},
               'huevo_dorado', mod=mod),
    ]
    files['content.json'] = json.dumps(
        {'blocks': entries, 'recipes': recetas}, ensure_ascii=False, indent=2).encode()
    return files


# ---- morph lite: disfraces con efectos al usar el tótem ----
def build_morph():
    mod = 'morph'
    files = {'info.json': json.dumps(info(
        mod, 'Disfraces IES',
        'Disfraces lite: totems que al usarse dan efectos (camuflaje con invisibilidad, lobo con velocidad y fuerza, salto de rana). No cambia tu modelo: el morph de verdad (convertirte en un mob) no es posible en el formato de mods de VBV.',
        ['item', 'event', 'recipe']), ensure_ascii=False, indent=2).encode()}
    totems = [
        ('totem_camuflaje', 'Tótem de camuflaje', 'camuflaje'),
        ('totem_lobo', 'Tótem de lobo', 'lobo'),
        ('totem_salto', 'Tótem de salto', 'salto'),
    ]
    for tid, _name, kind in totems:
        r, pal = tex_totem(kind)
        files[f'assets/morph/textures/item/{tid}.png'] = png(r, pal)
    files['items.json'] = json.dumps({'items': [
        {'id': tid, 'name': name, 'creative_tab': 'tools_and_utilities'}
        for tid, name, _k in totems
    ]}, ensure_ascii=False, indent=2).encode()
    files['events.json'] = json.dumps({'events': [
        {'on': 'item_use', 'target': 'totem_camuflaje', 'cooldown': 200, 'do': [
            {'effect': 'minecraft:invisibility', 'duration': 600},
            {'particle': 'cloud', 'count': 20, 'spread': 0.5},
            {'sound': 'item.firecharge.use', 'pitch': 1.4}]},
        {'on': 'item_use', 'target': 'totem_lobo', 'cooldown': 200, 'do': [
            {'effect': 'minecraft:speed', 'duration': 600},
            {'effect': 'minecraft:strength', 'duration': 600},
            {'sound': 'item.firecharge.use', 'pitch': 0.8}]},
        {'on': 'item_use', 'target': 'totem_salto', 'cooldown': 200, 'do': [
            {'effect': 'minecraft:jump_boost', 'duration': 600},
            {'effect': 'minecraft:slow_falling', 'duration': 300},
            {'particle': 'cloud', 'count': 12, 'spread': 0.4}]},
    ]}, ensure_ascii=False, indent=2).encode()
    files['content.json'] = json.dumps({'recipes': [
        shapeless(['minecraft:stick', 'minecraft:slime_ball'], 'totem_camuflaje', mod=mod),
        shapeless(['minecraft:stick', 'minecraft:bone'], 'totem_lobo', mod=mod),
        shapeless(['minecraft:stick', 'minecraft:lily_pad'], 'totem_salto', mod=mod),
    ]}, ensure_ascii=False, indent=2).encode()
    return files


MODS['decoracion'] = build_decoracion
MODS['mobs'] = build_mobs
MODS['morph'] = build_morph


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for mod_id, build in MODS.items():
        files = build()
        target = OUT / f'{mod_id}.zip'
        with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
            for name in sorted(files):
                archive.writestr(name, files[name])
        print(f'built {target.relative_to(ROOT)} ({target.stat().st_size} bytes, {len(files)} files)')


if __name__ == '__main__':
    main()
