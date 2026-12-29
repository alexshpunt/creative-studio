#!/usr/bin/env python3
"""Colour and relief for a light surface, from the dense scan under it and the pictures around it.

  bake.py FOLDER PICTURES [NAME …] [--size 2048]
      FOLDER holds the scans of tools/scan.py and NAME.surface.json of tools/cover.mjs for each part; without names all are made. It writes
      FOLDER/NAME-color.webp and NAME-normal.webp for `baked()` of llm-3d: the places are the `uv` of `unwrap`.
      The recipe of cover.mjs says in `paint` what a part takes: { height, floor, views: { 0: 'head/front.webp' }, light, scanColor }
      views    flat pictures in the folder PICTURES, each by the side in degrees as for `scan.py make`: `height` metres high, the lower edge at `floor`, the
               axis of the thing in the middle of the width. 'top:0.367' is a picture from above, the front of the thing below, and 'bottom:0.367' one from
               below, the front above; so many metres high, the axis in the middle; a third number is the z of the edge at the back or, from below, at
               the front, turned round: 'top:0.367:-0.18'
               A view may be { file, where: (point, normal, tag) => 0 to 1 }: where it counts. Pictures never agree to the millimetre, so give a pattern such as
               a stripe to one of them. With `through` that view also paints what a fold hides from it: the pattern goes on over the folds.
               `mirror: true` turns the picture round, when one side serves for both.
               With `match: [[across, height, across in the picture, height there], …]` in metres the picture is first laid on the thing by these pairs.
      relief   (point, normal, tag) => 0 to 1: how much of the relief of the scan stays; less where it does not agree with the picture
      trust    (point, normal, tag) => 0 to 1: where the pictures show this part and not another one before it; without it that of the scan counts
      gain     how many times a picture may be made brighter or darker to agree with the others (2.5); 1 when they agree already
      light    how much of the light in the pictures is taken out, 0 to 1 (1)
      scanColor  the weight of the colours of the scan next to a picture (0.02); 0 leaves them out; without pictures they are all there is

Each place of the surface takes the point of the scan that lies on it. A picture counts there as much as it faces the place and nothing stands before
it: the large colours change softly from picture to picture, the fine detail comes from the best one. Where the recipe does not trust the scan, such as
under a cap, and where neither a picture nor the scan has a colour, the colours of the nearest places go on, without relief. Needs numpy, Pillow and scipy.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import binary_erosion, gaussian_filter, map_coordinates, maximum_filter, minimum_filter
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree

from paint import coded, linear, save, shading, spread
from scan import flat, normals, surface

STEEP = 0.45  # the relief leans no further than this from the surface: the part of its normal that points outwards
NEAR = 0.004  # metres: how far behind the front a place still counts as seen
GAIN = 2.5  # the pictures of one thing differ no more than this in brightness
STRETCH = 1.6  # times: a picture laid on a thing by pairs is not drawn longer or shorter than this
CLOSE = 0.01  # metres from a pair where that is looked after
COARSE = 24  # px of a picture: larger waves of colour are mixed softly


def unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


def dots(a, b):
    return (a * b).sum(-1)


def charted(saved, shares, size):
    """What lies under each pixel of the picture: a mask, the place, the normal, the two directions in which the picture runs, if the scan counts there, and the `shares`,
    numbers for each point."""
    points, normal, index, uv = (np.array(saved[name]).reshape(-1, n) for name, n in (('points', 3), ('normals', 3), ('index', 3), ('uv', 2)))
    trust = np.array(saved.get('trust', np.ones(len(points))))
    corners, spots = points[index], uv.reshape(-1, 3, 2)
    along = np.concatenate([corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0], spots[:, 1] - spots[:, 0], spots[:, 2] - spots[:, 0]], 1)
    values = np.concatenate([corners.reshape(-1, 3), normal[index].reshape(-1, 3), np.repeat(along, 3, 0), trust[index].reshape(-1, 1), *(np.array(share)[index].reshape(-1, 1) for share in shares)], 1)
    picture, depth = flat(np.column_stack([uv, np.zeros(len(uv))]), np.arange(len(uv)).reshape(-1, 3), values, 0, (0, 1, 0, 1), size)
    mask = np.isfinite(depth)
    place, out, one, two, st, sure, rest = np.split(picture[mask], [3, 6, 9, 12, 16, 17], 1)
    out = unit(out)
    # As `normalMap` of three.js finds them without tangents.
    a, b = np.cross(two, out), np.cross(out, one)
    right, up = a * st[:, [0]] + b * st[:, [2]], a * st[:, [1]] + b * st[:, [3]]
    scale = 1 / np.sqrt(np.maximum(np.maximum(dots(right, right), dots(up, up)), 1e-30))[:, None]
    return mask, place, out, right * scale, up * scale, sure[:, 0] > 0.5, rest.T


def landed(points, out, place, way):
    """For each place the scan next to it that looks the same way: weights of eight points of the scan."""
    away, index = cKDTree(points).query(place, k=8, workers=-1)
    weight = np.exp(-(away / np.maximum(away[:, :3].mean(1, keepdims=True), 1e-6)) ** 2) * np.clip(np.einsum('nkc,nc->nk', out[index], way) - 0.1, 0, None) + 1e-9
    weight /= weight.sum(1, keepdims=True)
    return lambda values: np.einsum('nk,nkc->nc', weight, values[index])


def turning(view, paint):
    """The turn of a thing until a view looks along -z: (points) => points, and the height and the lower edge of its picture."""
    name, *sizes = view.split(':')
    if name in ('top', 'bottom'):
        by, tall = 1 if name == 'top' else -1, float(sizes[0])
        return lambda a: np.stack([a[..., 0], -by * a[..., 2], by * a[..., 1]], -1), tall, float(sizes[1]) if sizes[1:] else -tall / 2
    turn = np.radians(float(name))
    return lambda a: np.stack([a[..., 0] * np.cos(turn) - a[..., 2] * np.sin(turn), a[..., 1], a[..., 0] * np.sin(turn) + a[..., 2] * np.cos(turn)], -1), paint['height'], paint.get('floor', 0)


def matched(picture, pairs, box):
    """The picture drawn anew so that what lies at the second place of each pair comes to the first; far from all pairs it moves as the nearest do."""
    pairs, step = np.array(pairs), 16
    wide, tall = picture.size
    x, y = np.meshgrid(np.arange(0, wide + step, step), np.arange(0, tall + step, step))
    scale = wide / (box[1] - box[0])
    at = np.stack([box[0] + (x.ravel() + 0.5) / scale, box[3] - (y.ravel() + 0.5) / scale], 1)
    _, first = np.unique(pairs[:, :2].round(4), axis=0, return_index=True)
    pairs = pairs[first]
    # Landmarks are a little off, and exact ones would twist the skin between them: they are softened until no place is stretched or pressed too much.
    close, smoothing = (cKDTree(pairs[:, :2]).query(at)[0] < CLOSE).reshape(x.shape), 0.002
    while True:
        moved = RBFInterpolator(pairs[:, :2], pairs[:, 2:] - pairs[:, :2], kernel='linear', smoothing=smoothing)(at).reshape(*x.shape, 2)
        down, along = (np.gradient(moved, axis=axis) * scale / step for axis in (0, 1))
        stretch = np.linalg.svd(np.stack([along, -down], -1) + np.eye(2), compute_uv=False)
        if smoothing > 1 or not (close & ((stretch[..., 0] > STRETCH) | (stretch[..., 1] < 1 / STRETCH))).any():
            break
        smoothing *= 1.5
    print(f'a picture lies on {len(pairs)} pairs, {1000 * np.median(np.linalg.norm(moved[close], axis=1)):.1f} mm moved, smoothing {smoothing:.3f}')
    row, column = np.mgrid[0:tall, 0:wide].astype(float)
    shift = [map_coordinates(moved[..., k], [row / step, column / step], order=1) * scale for k in (0, 1)]
    layers = np.asarray(picture).astype(float)
    return Image.fromarray(np.stack([map_coordinates(layers[..., k], [row - shift[1], column + shift[0]], order=1, mode='nearest') for k in range(4)], 2).round().astype('uint8'))


def seen(side, folder, view, points, faces, out, spot, way, paint, under):
    """A picture on the surface: its coarse and its fine colours, linear, and how well it sees each place."""
    picture, (turned, height, floor) = Image.open(folder / side['file']).convert('RGBA'), turning(view, paint)
    if side.get('mirror'):
        picture = ImageOps.mirror(picture)
    wide = height * picture.width / picture.height
    box, across = (-wide / 2, wide / 2, floor, floor + height), picture.width
    if side.get('match'):
        picture = matched(picture, side['match'], box)
    form, depth = flat(turned(points), faces, turned(out), 0, box, across)
    tall = len(depth)
    # Where the picture shows what the scan has under another part, such as a neck without its collar, the light falls on the
    # form of the light surface: all over the places of `trust`, or a line stays where one form ends.
    own, lies = flat(turned(under[0]), under[1], np.column_stack([turned(under[2]), under[3]]), 0, box, across)
    form = np.where((np.isfinite(lies) & (own[..., 3] > 0.5))[..., None], own[..., :3], form)
    color = linear(np.asarray(picture.convert('RGB').resize((across, tall), Image.LANCZOS)).astype(float))
    whole = np.asarray(picture.getchannel('A').resize((across, tall))) > 250  # the scan may have holes, the picture has none
    solid = whole & np.isfinite(depth)
    if light := paint.get('light', 1):
        level = shading(color[::2, ::2], unit(form)[::2, ::2], solid[::2, ::2])
        level = np.asarray(Image.fromarray(level.astype('float32')).resize((across, tall), Image.BICUBIC))
        color = color / gaussian_filter(np.where(solid, level, 1), 3)[..., None] ** light
    # Next to an edge of the form the picture may show what lies behind it.
    full = np.where(np.isfinite(depth), depth, -9)
    calm = maximum_filter(full, 7) - minimum_filter(full, 7) < 0.02
    sure = gaussian_filter((binary_erosion(solid, iterations=5) & calm).astype(float), 3)
    share = gaussian_filter(solid.astype(float), COARSE)[..., None]
    coarse = gaussian_filter(color * solid[..., None], (COARSE, COARSE, 0)) / np.maximum(share, 1e-6)
    scale, at, facing = across / wide, turned(spot), turned(way)[:, 2]
    where = [(box[3] - at[:, 1]) * scale - 0.5, (at[:, 0] - box[0]) * scale - 0.5]
    read = lambda field, order=1: np.stack([map_coordinates(layer, where, order=order, mode='nearest') for layer in np.moveaxis(np.atleast_3d(field), 2, 0)], 1)
    front = np.clip(1 - (read(maximum_filter(full, 3))[:, 0] - at[:, 2] - NEAR) / NEAR, 0, 1)
    low = read(coarse)
    # Through a fold a view paints its under side too, but never the other side of the thing.
    whole = gaussian_filter(binary_erosion(whole, iterations=3).astype(float), 2)
    return low, read(color) - low, np.clip(facing, 0, 1) * front * read(sure)[:, 0], read(whole)[:, 0] * np.clip(facing / 0.3 + 1, 0, 1) * np.maximum(facing, 0.25)


def mixed(layers, power):
    shares = [weight ** power * by for _, weight, by in layers]
    return sum(value * share[:, None] for (value, _, _), share in zip(layers, shares)) / np.maximum(sum(shares), 1e-12)[:, None]


def filled(values, known, place):
    """The surface goes on where it is not known: the large colour is the mean of the nearest known places, the fine pattern that of the place as far on the other
    side of the border."""
    if known.all() or not known.any():
        return values
    some, lost = np.flatnonzero(known), place[~known]
    few = some[::max(1, len(some) // 60000)]
    tree, whole = cKDTree(place[few]), cKDTree(place[some])

    def mean(at):
        away, index = tree.query(at, k=48, workers=-1)
        weight = 1 / (away + 0.001)
        return np.einsum('nk,nkc->nc', weight / weight.sum(1, keepdims=True), values[few][index])

    border = place[some[whole.query(lost, workers=-1)[1]]]
    other = some[whole.query(2 * border - lost, workers=-1)[1]]
    values[~known] = np.maximum(mean(lost) * values[other] / np.maximum(mean(place[other]), 1e-4), 0)
    return values


def softened(values, mask, width):
    """The values of the places, softened over the picture without what lies outside the mask."""
    sheet = np.zeros((*mask.shape, values.shape[1]))
    sheet[mask] = values
    return (gaussian_filter(sheet, (width, width, 0)) / np.maximum(gaussian_filter(mask.astype(float), width), 1e-6)[..., None])[mask]


def bake(folder, pictures, name, size):
    saved = json.loads((folder / f'{name}.surface.json').read_text())
    paint = saved.get('paint') or {}
    points, faces, colors = surface(str(folder / paint['scan']))
    out, trust = normals(points, faces), paint.get('scanColor', 0.02)
    sides, even = paint.get('views', {}), np.ones(len(saved['points']) // 3)
    mask, place, way, right, up, trusted, (deep, painted, *where) = charted(saved, [paint.get('relief', even), paint.get('trust', saved.get('trust', even)), *(side.get('where', even) for side in sides.values())], size)
    take = landed(points, out, place, way)
    spot, dense = take(points), unit(take(out))
    own = linear(take(colors))
    faced = np.where(trusted.astype(bool)[:, None], dense, way)  # where the scan shows another part, such as a collar over the neck, its directions mean nothing
    under = *(np.array(saved[key]).reshape(-1, 3) for key in ('points', 'index', 'normals')), np.array(paint.get('trust', even * 0))
    views = [seen(side, pictures, view, points, faces, out, place if side.get('through') else spot, faced, paint, under) for view, side in sides.items()]
    # A pattern stays whole: its large and its fine colours do not mix apart, or a halo appears beside it.
    views = [(low + fine, fine * 0, *rest) if side.get('through') else (low, fine, *rest) for (low, fine, *rest), side in zip(views, sides.values())]
    views = [(low, fine, np.maximum(weight, shown * side.get('through', False)) * share) for (low, fine, weight, shown), side, share in zip(views, sides.values(), where)]
    # The pictures agree about the colours: each is made as bright as the mean of the others where both see the place. The first stays.
    gains, most = [np.ones(3) for _ in views], paint.get('gain', GAIN)
    for _ in range(6):
        whole = mixed([(low * gain, weight, 1) for (low, _, weight), gain in zip(views, gains)], 2) if views else own
        for k, (low, _, weight) in enumerate(views[1:], 1):
            both = (weight > 0.2) & (max(np.stack([w for i, (_, _, w) in enumerate(views) if i != k]), key=np.mean) > 0.2)
            if both.sum() > 500:
                gains[k] = np.clip(np.median(whole[both] / np.maximum(low[both], 1e-4), 0), 1 / most, most)
    known = np.max([weight for _, _, weight in views], axis=0) if views else np.zeros(len(own))
    if views:
        sure = known > 0.4
        own = own * np.median(whole[sure] / np.maximum(own[sure], 1e-4), 0)
    color = mixed([(low * gain, weight, 1) for (low, _, weight), gain in zip(views, gains)] + [(own, trusted.astype(float), trust)], 2)
    if views:
        color += mixed([(fine * gain, weight, 1) for (_, fine, weight), gain in zip(views, gains)], 8) * np.clip(known * 4, 0, 1)[:, None]
    color = filled(color, (painted > 0.5) & ((known > 0.02) | (trusted & (trust > 0)) | (not views)), place)
    # The relief of the scan in the directions of the picture.
    bent = np.linalg.solve(np.stack([right, up, way], 2), dense[..., None])[..., 0]
    bent = unit(np.maximum(bent, [-9, -9, 0.05]))
    lean = np.linalg.norm(bent[:, :2], axis=1, keepdims=True)
    bent[:, :2] *= np.minimum(1, np.sqrt(1 - STEEP ** 2) / np.maximum(lean, 1e-6))
    bent[:, 2] = np.sqrt(1 - (bent[:, :2] ** 2).sum(1))
    bent = unit(softened(bent, mask, size / 1500) * deep[:, None] + [0, 0, 1] * (1 - deep[:, None]))
    bent[~trusted] = [0, 0, 1]
    for kind, values in (('color', coded(color)), ('normal', (bent * 0.5 + 0.5) * 255)):
        sheet = np.zeros((size, size, 3))
        sheet[mask] = values
        save(np.clip(spread(sheet, mask), 0, 255), folder / f'{name}-{kind}.webp')
    print(f'{name}: {mask.mean() * 100:.0f} % of the picture used, {(known > 0.1).mean() * 100:.0f} % seen by a picture, the scan '
          f'{np.median(np.linalg.norm(spot - place, axis=1)) * 1000:.2f} mm away, gains {" ".join(f"{gain.mean():.2f}" for gain in gains)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('folder', type=Path)
    parser.add_argument('pictures', type=Path)
    parser.add_argument('names', nargs='*')
    parser.add_argument('--size', type=int, default=2048)
    options = parser.parse_args()
    for part in options.names or sorted(file.name.removesuffix('.surface.json') for file in options.folder.glob('*.surface.json')):
        bake(options.folder, options.pictures, part, options.size)
