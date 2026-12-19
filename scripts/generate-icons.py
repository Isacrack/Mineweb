#!/usr/bin/env python3
"""Genera los iconos PNG (PWA + launcher Android) sin dependencias.

Dibuja un bloque de hierba/tierra de 16x16 píxeles (determinista) y lo
escala con nearest-neighbour al tamaño destino. Ejecutar desde la raíz:

    python3 scripts/generate-icons.py
"""
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRID = 16


def hash2(x, y):
    h = (x * 374761393 + y * 668265263) ^ 0x5BF03635
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967295


def color_at(x, y):
    """Color RGB del píxel (x, y) de la cuadrícula 16x16."""
    edge = x in (0, GRID - 1) or y in (0, GRID - 1)
    if y < 5:  # hierba
        greens = [(98, 178, 60), (85, 163, 52), (110, 190, 68), (76, 150, 46)]
        c = greens[int(hash2(x, y) * len(greens)) % len(greens)]
    elif y == 5 and hash2(x, y + 9) < 0.45:  # orla hierba/tierra irregular
        c = (122, 90, 48)
    else:  # tierra
        browns = [(138, 90, 51), (128, 82, 44), (148, 98, 56), (112, 72, 38)]
        c = browns[int(hash2(x * 3 + 1, y * 5 + 2) * len(browns)) % len(browns)]
        if hash2(x + 40, y + 7) < 0.18:  # manchitas oscuras
            c = (92, 60, 32)
    if edge:  # marco oscuro tipo bloque
        c = tuple(int(v * 0.62) for v in c)
    return c


def write_png(path, size):
    rows = []
    for py in range(size):
        gy = min(GRID - 1, py * GRID // size)
        row = bytearray(b"\x00")  # filtro 0 por fila
        for px in range(size):
            gx = min(GRID - 1, px * GRID // size)
            row.extend(color_at(gx, gy))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)
    print(f"{path.relative_to(ROOT)} ({size}x{size}, {len(png)} bytes)")


def main():
    targets = [
        ("public/icons/icon-192.png", 192),
        ("public/icons/icon-512.png", 512),
        ("public/icons/apple-touch-icon.png", 180),
        ("android/app/src/main/res/mipmap-mdpi/ic_launcher.png", 48),
        ("android/app/src/main/res/mipmap-hdpi/ic_launcher.png", 72),
        ("android/app/src/main/res/mipmap-xhdpi/ic_launcher.png", 96),
        ("android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png", 144),
        ("android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png", 192),
    ]
    for rel, size in targets:
        write_png(ROOT / rel, size)


if __name__ == "__main__":
    main()
