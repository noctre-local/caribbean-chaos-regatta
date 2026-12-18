#!/usr/bin/env python3
"""Génère les icônes PWA PNG (192 / 512 / maskable) en Python stdlib pur.

Aucune dépendance (ni Pillow) : dessin programmatique pixel par pixel
(soleil couchant, voilier stylisé) + encodeur PNG minimal (zlib/struct).
Lancer depuis la racine du projet :  python tools/generate_icons.py
"""
import math
import os
import struct
import zlib


def write_png(path, size, pixel_fn):
    """pixel_fn(u, v) -> (r, g, b) avec u,v dans [0,1]. Écrit un PNG RGB 8 bits."""
    raw = bytearray()
    for y in range(size):
        raw.append(0)  # filtre None
        v = y / (size - 1)
        for x in range(size):
            r, g, b = pixel_fn(x / (size - 1), v)
            raw += bytes((r, g, b))
    compressed = zlib.compress(bytes(raw), 9)

    def chunk(tag, payload):
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", compressed)
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"OK  {path} ({size}x{size}, {len(png)} octets)")


def lerp_color(c1, c2, t):
    return tuple(int(a + (b - a) * t) for a, b in zip(c1, c2))


def in_triangle(u, v, ax, ay, bx, by, cx, cy):
    # Test barycentrique`
    d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if d == 0:
        return False
    a = ((by - cy) * (u - cx) + (cx - bx) * (v - cy)) / d
    b = ((cy - ay) * (u - cx) + (ax - cx) * (v - cy)) / d
    c = 1 - a - b
    return a >= 0 and b >= 0 and c >= 0


SKY_TOP = (0xFF, 0x9E, 0x4F)
SKY_MID = (0xFF, 0x6B, 0x8A)
SEA_DEEP = (0x0E, 0x7C, 0x86)
SEA_LIGHT = (0x17, 0xB0, 0xA5)
SUN = (0xFF, 0xD2, 0x3E)
SAIL = (0xFF, 0xFF, 0xFF)
SAIL_SHADE = (0xFF, 0xE9, 0xA8)
HULL = (0x10, 0x18, 0x2E)
RED = (0xE2, 0x3B, 0x3B)
CLOUD = (0xFF, 0xF3, 0xDE)


def scene_pixel(u, v):
    # Mer : frontière ondulée vers v=0.68 (le bateau est dessiné PAR-DESSUS la ligne de flottaison)
    sea_line = 0.68 + 0.015 * math.sin(u * 22.0)
    if v > sea_line:
        t = (v - sea_line) / max(1e-6, 1.0 - sea_line)
        col = lerp_color(SEA_LIGHT, SEA_DEEP, t)
        wave = math.sin(u * 55.0 + v * 26.0)
        if wave > 0.88:
            col = lerp_color(col, (255, 255, 255), 0.3)
    else:
        col = lerp_color(SKY_TOP, SKY_MID, v / sea_line)
        # Soleil (haut à droite, ne masque pas la grand-voile)
        if (u - 0.83) ** 2 + ((v - 0.30) * 1.15) ** 2 < 0.013:
            return SUN
        # Nuages (ellipses)
        for (cx, cy, rx, ry) in [(0.18, 0.20, 0.12, 0.042), (0.62, 0.13, 0.09, 0.034), (0.30, 0.34, 0.07, 0.028)]:
            if ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 < 1.0:
                return CLOUD

    # Voiles (grand-voile blanche à droite du mât, génois crème à gauche)
    if in_triangle(u, v, 0.50, 0.20, 0.50, 0.60, 0.74, 0.585):
        return SAIL
    if in_triangle(u, v, 0.50, 0.27, 0.50, 0.60, 0.27, 0.585):
        return SAIL_SHADE
    # Pavillon rouge
    if in_triangle(u, v, 0.50, 0.165, 0.64, 0.215, 0.50, 0.265):
        return RED
    # Mât
    if 0.488 < u < 0.512 and 0.19 < v < 0.63:
        return HULL
    # Écume sous la coque
    if abs(u - 0.50) < 0.34 and abs(v - 0.725) < 0.016:
        return (0xE8, 0xFB, 0xFF)
    # Coque trapézoïdale (bien visible au-dessus des vagues)
    if 0.60 < v < 0.73:
        half = 0.30 - (v - 0.60) * 0.52
        if abs(u - 0.50) < half:
            if v < 0.632:
                return RED  # liseré de pont
            return HULL
    return col


def make_pixel_fn(scale):
    """scale < 1 (maskable) : le motif est réduit et centré dans la zone sûre."""
    def fn(u, v):
        if scale >= 1.0:
            return scene_pixel(u, v)
        # Fond plein (dégradé ciel/mer simplifié), motif centré réduit
        bg = scene_pixel(u, v) if (v > 0.8 or v < 0.12) else lerp_color(SKY_MID, SEA_DEEP, v)
        cu = (u - 0.5) / scale + 0.5
        cv = (v - 0.5) / scale + 0.5
        if 0.0 <= cu <= 1.0 and 0.0 <= cv <= 1.0:
            motif = scene_pixel(cu, cv)
            # Le fond du motif (ciel/mer) est visible : on le garde tel quel dans le carré central
            return motif
        return bg
    return fn


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_dir = os.path.join(root, "assets", "icons")
    os.makedirs(out_dir, exist_ok=True)
    write_png(os.path.join(out_dir, "icon-192.png"), 192, make_pixel_fn(1.0))
    write_png(os.path.join(out_dir, "icon-512.png"), 512, make_pixel_fn(1.0))
    write_png(os.path.join(out_dir, "icon-maskable-512.png"), 512, make_pixel_fn(0.76))


if __name__ == "__main__":
    main()
