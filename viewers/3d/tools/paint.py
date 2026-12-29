#!/usr/bin/env python3
"""Paint for `projected()` from reference pictures: only the wanted surface, without the light of the picture.

  paint.py RECIPE.js DEPTH_DIR
      RECIPE.js exports `paint`: { from, to, square, left, top, light, views: { VIEW: { shape, turn } } }. It reads FROM/VIEW.webp and the normals
      in DEPTH_DIR/VIEW.npz (tools/depth.py) and writes TO/VIEW.webp.

`shape` is the outline of the surface in the picture, in metres, `turn` is -1 where the picture runs against the axis of the model, and `near` is
the side of the face, 1 or -1 along x, that a side view shows: its landmarks are moved to the heights that they have in the first view. What lies
outside, such as cloth and background, is replaced by the colours next to it, so nothing foreign shows at the rim. `light` from 0 to 1 is how much
of the light in the picture is taken out: the light is what the direction of the surface explains (nine spherical harmonics). A view without
VIEW.npz keeps its light and its heights.
"""
import json
import subprocess
import sys
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from project import ENGINE, PROJECT

RIM = 9  # px: the colours of a rim are mixed with what lies behind it
FACING = 0.3  # how much a landmark must face the camera
GREY = np.array([0.2126, 0.7152, 0.0722])


def scaled(field, side):
    """Channels of floats, resized."""
    return np.stack([np.asarray(Image.fromarray(layer.astype('float32')).resize((side, side), Image.BICUBIC if side > len(layer) else Image.BOX)) for layer in np.moveaxis(field, 2, 0)], 2)


def linear(pixels):
    n = pixels / 255
    return np.where(n <= 0.04045, n / 12.92, ((n + 0.055) / 1.055) ** 2.4)


def coded(n):
    n = np.clip(n, 0, 1)
    return np.where(n <= 0.0031308, n * 12.92, 1.055 * n ** (1 / 2.4) - 0.055) * 255


def surface(picture, view, recipe):
    """1 on the wanted surface, 0 elsewhere, without the rim."""
    side, scale = picture.width, picture.width / recipe['square']
    mask = Image.new('L', picture.size)
    outline = [((view.get('turn', 1) * a - recipe['left']) * scale, (recipe['top'] - b) * scale) for a, b in view['shape']]
    ImageDraw.Draw(mask).polygon(outline, fill=255)
    solid = Image.fromarray(((np.asarray(picture.getchannel('A')) > 250) & (np.asarray(mask) > 0)).astype('uint8') * 255)
    return np.asarray(solid.filter(ImageFilter.MinFilter(RIM))) > 0


def shading(color, normal, mask):
    """How bright the light is for each normal, around 1. Dark hair and red lips are not light: far-off pixels count little."""
    x, y, z = np.moveaxis(normal, 2, 0)
    base = np.stack([np.ones_like(x), x, y, z, x * y, y * z, x * z, x * x - y * y, 3 * z * z - 1], 2)
    known = mask & (z > 0.15)
    a, b, weight = base[known], np.log(color[known] @ GREY + 0.004), 1
    for _ in range(12):
        w = np.sqrt(weight) * np.ones(len(b))
        found = np.linalg.lstsq(np.concatenate([a * w[:, None], np.eye(9) * 3]), np.concatenate([b * w, np.zeros(9)]), rcond=None)[0]
        weight = 1 / np.maximum(0.08, np.abs(b - a @ found))
    level = base @ found
    return np.exp(np.clip(level - np.median(level[known]), -0.9, 0.8))


def spread(color, mask):
    """Fills what is not in the mask from the nearest colours, smoothly."""
    if mask.all() or len(mask) <= 2:
        return color
    w = mask[..., None].astype(float)
    halve = lambda n: (n[::2, ::2] + n[1::2, ::2] + n[::2, 1::2] + n[1::2, 1::2]) / 4
    share = halve(w)
    small = spread(halve(color * w) / np.maximum(share, 1e-6), share[..., 0] > 0)
    return np.where(mask[..., None], color, scaled(small, len(mask)))


def sampled(field, marks):
    side = len(field)
    x, y = (np.clip((marks[:, k] * side).astype(int), 0, side - 1) for k in (0, 1))
    return field[y, x]


def levelled(pixels, marks, wanted):
    """The picture with its landmarks moved up or down to the wanted heights, all in shares of the picture."""
    side, small = len(pixels), 64
    y, x = (np.mgrid[:small, :small] + 0.5) / small
    weight = 1 / ((x[..., None] - marks[:, 0]) ** 2 + (y[..., None] - wanted) ** 2 + 0.03 ** 2) ** 2
    down = (weight @ (marks[:, 1] - wanted)) / weight.sum(2)
    rows = np.clip(np.arange(side)[:, None] + scaled(down[..., None], side)[..., 0] * side, 0, side - 1.001)
    low, columns = rows.astype(int), np.arange(side)[None]
    part = (rows - low)[..., None]
    return pixels[low, columns] * (1 - part) + pixels[low + 1, columns] * part


def save(pixels, file):
    """Writes the file in one go: the viewer opens it as soon as it changes."""
    packed = BytesIO()
    Image.fromarray(pixels.round().astype('uint8')).save(packed, 'WEBP', quality=92, method=6)
    file.write_bytes(packed.getvalue())


def main(file, depths):
    recipe = json.loads(subprocess.check_output(['node', '--import', (ENGINE / 'tools/project.mjs').as_uri(), '-e', f"import({json.dumps(Path(file).resolve().as_uri())}).then((m) => console.log(JSON.stringify(m.paint)))"], cwd=PROJECT))
    out, first = PROJECT / recipe['to'], None
    out.mkdir(parents=True, exist_ok=True)
    for name, view in recipe['views'].items():
        picture, file = Image.open(PROJECT / recipe['from'] / f'{name}.webp').convert('RGBA'), Path(depths) / f'{name}.npz'
        side, mask = picture.width, surface(picture, view, recipe)
        color = linear(np.asarray(picture.convert('RGB')).astype(float))
        if not file.exists():
            save(coded(spread(color, mask)), out / f'{name}.webp')
            print(f'{name:7} with its light, because {file} is missing → {out.relative_to(PROJECT)}/{name}.webp')
            continue
        depth = np.load(file)
        normal = scaled(scaled(np.nan_to_num(depth['normal'].astype(float)), 256), side)
        normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-6)
        light = shading(color[::4, ::4], normal[::4, ::4], mask[::4, ::4])
        color = color / scaled(light[..., None], side) ** recipe['light']
        color = spread(color, mask)
        marks = depth['face'][:468, :2]
        seen = (sampled(normal, marks)[:, 2] > FACING) & sampled(mask, marks)
        pixels = coded(color).round()
        if first is None:
            first = (seen, marks)
        else:
            both = first[0] & seen & ((first[1][:, 0] * recipe['square'] + recipe['left']) * view['near'] > 0.005)
            pixels = levelled(pixels, marks[both], first[1][both, 1])
        save(pixels, out / f'{name}.webp')
        lit = light[mask[::4, ::4]]
        print(f'{name:7} light from {lit.min():.2f} to {lit.max():.2f}, {seen.sum()} landmarks → {out.relative_to(PROJECT)}/{name}.webp')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
