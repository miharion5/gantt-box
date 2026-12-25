#!/usr/bin/env python3
"""Scheduler icon: a calendar with Gantt bars.

The script reads the Catppuccin Mocha palette from renderer/style.css and
regenerates:

  renderer/favicon.svg
  renderer/favicon.ico
  renderer/apple-touch-icon.png
  assets/icon.ico

Run from the web/ directory:
  python3 scripts/make-icon.py
"""

import re
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
RENDERER = ROOT / "renderer"
ASSETS = ROOT / "assets"
SIZE = 108
CENTER = SIZE / 2

RRECT, RECT = "rrect", "rect"
FAVICON_SCALE = 1.3

ART = [
    (RRECT, 32, 36, 76, 78, 6, "panel"),
    (RRECT, 32, 36, 76, 47, 6, "text"),
    (RECT, 32, 42, 76, 47, 0, "text"),
    (RRECT, 41, 30, 47, 45, 3, "panel"),
    (RRECT, 61, 30, 67, 45, 3, "panel"),
    (RECT, 53, 49, 55, 75, 0, "danger"),
    (RRECT, 37, 51, 57, 59, 4, "bar"),
    (RRECT, 49, 64, 71, 72, 4, "child"),
]


def palette():
    css = (RENDERER / "style.css").read_text(encoding="utf-8")

    def token(name):
        return re.search(rf"{name}:\s*(#[0-9a-fA-F]{{6}})", css).group(1)

    return {
        "panel": token("--panel"),
        "accent": token("--accent"),
        "text": token("--text"),
        "bar": token("--bar"),
        "child": token("--bar-child"),
        "danger": token("--danger"),
    }


def scaled(shape, scale):
    kind, x0, y0, x1, y1, r, role = shape
    return (kind, CENTER + (x0 - CENTER) * scale, CENTER + (y0 - CENTER) * scale,
            CENTER + (x1 - CENTER) * scale, CENTER + (y1 - CENTER) * scale, r * scale, role)


def n(value):
    return f"{round(value, 2):g}"


def radius(x0, y0, x1, y1, r):
    return min(r, (x1 - x0) / 2, (y1 - y0) / 2)


def rounded_rect_path(x0, y0, x1, y1, r):
    r = radius(x0, y0, x1, y1, r)
    if r:
        return (
            f"M{n(x0 + r)} {n(y0)}H{n(x1 - r)}A{n(r)} {n(r)} 0 0 1 {n(x1)} {n(y0 + r)}"
            f"V{n(y1 - r)}A{n(r)} {n(r)} 0 0 1 {n(x1 - r)} {n(y1)}H{n(x0 + r)}"
            f"A{n(r)} {n(r)} 0 0 1 {n(x0)} {n(y1 - r)}V{n(y0 + r)}"
            f"A{n(r)} {n(r)} 0 0 1 {n(x0 + r)} {n(y0)}Z"
        )
    return f"M{n(x0)} {n(y0)}H{n(x1)}V{n(y1)}H{n(x0)}Z"


def shape_svg(shape, colors):
    kind, x0, y0, x1, y1, r, role = shape
    if kind == RECT:
        return (f'  <rect x="{n(x0)}" y="{n(y0)}" width="{n(x1 - x0)}" '
                f'height="{n(y1 - y0)}" fill="{colors[role]}"/>')
    return f'  <path d="{rounded_rect_path(x0, y0, x1, y1, r)}" fill="{colors[role]}"/>'


def write_svg(path, shapes, colors):
    body = [f'  <rect width="{SIZE}" height="{SIZE}" rx="24" fill="{colors["accent"]}"/>']
    body += [shape_svg(s, colors) for s in shapes]
    path.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}" '
        f'width="{SIZE}" height="{SIZE}">\n' + "\n".join(body) + "\n</svg>\n",
        encoding="utf-8",
    )


def rgba(hex_color):
    h = hex_color.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


def paint(colors):
    from PIL import Image, ImageDraw

    ss = 8
    side = SIZE * ss
    img = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([0, 0, side - 1, side - 1], radius=24 * ss, fill=rgba(colors["accent"]))
    for kind, x0, y0, x1, y1, r, role in (scaled(s, FAVICON_SCALE) for s in ART):
        r = radius(x0, y0, x1, y1, r)
        if kind == RECT:
            draw.rectangle([x0 * ss, y0 * ss, x1 * ss, y1 * ss], fill=rgba(colors[role]))
        else:
            draw.rounded_rectangle([x0 * ss, y0 * ss, x1 * ss, y1 * ss], radius=r * ss, fill=rgba(colors[role]))
    return img


def render(path, px, tile):
    from PIL import Image

    path.parent.mkdir(parents=True, exist_ok=True)
    tile.resize((px, px), Image.LANCZOS).save(path)


def write_ico(path, tile, sizes):
    from PIL import Image

    path.parent.mkdir(parents=True, exist_ok=True)
    tile.resize((max(sizes), max(sizes)), Image.LANCZOS).save(
        path, format="ICO", sizes=[(px, px) for px in sizes]
    )


def main():
    colors = palette()
    print("Palette from the UI:", colors)

    write_svg(RENDERER / "favicon.svg", [scaled(s, FAVICON_SCALE) for s in ART], colors)
    tile = paint(colors)
    render(RENDERER / "apple-touch-icon.png", 180, tile)
    write_ico(RENDERER / "favicon.ico", tile, [16, 24, 32, 48])
    write_ico(ASSETS / "icon.ico", tile, [16, 24, 32, 48, 64, 128, 256])

    print("Done: icons updated")


if __name__ == "__main__":
    main()
