# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["pillow", "numpy", "scipy", "mediapipe>=0.10.30"]
# ///
"""Finds the landmarks of a face on a scan: for `face()` of the kit, so that the loops of the cage lie at the eyes and the mouth of the scan.

    uv run --script tools/marks.py SCAN.npz OUT.json [--yaws 0,35,-35] [--size 1400] [--sheet SHEET.png] [--pictures 0=head/front.webp --height 0.34 --floor 1.5]

It draws the scan from each yaw, finds the 478 points of the face mesh of MediaPipe in each picture and takes their depth from the scan. A point is the
mean over the pictures, those that it faces most first. OUT.json: { points: [[x, y, z], …] in metres, views: { 0: [[across, height], …] } }.

A scan has never quite the proportions of the picture it is made from. `--pictures` finds the same points in the flat pictures of bake.py: `views` are their
places there, and with `match` bake.py lays the picture on the scan by these pairs. Eyes on a scan are too rough to be found well, so the lids and the iris
are taken from the picture from the front, moved as the points around them.
"""
import argparse
import json
from pathlib import Path
from urllib.request import urlretrieve

import mediapipe
import numpy as np
from mediapipe.tasks import python as tasks
from mediapipe.tasks.python import vision
from PIL import Image, ImageDraw
from scipy.interpolate import RBFInterpolator

from scan import flat, normals, surface

FACES = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'


def face_of(pixels):
    """[x, y, z] of 478 points as shares of the picture from its top left corner; none, if there is no face."""
    model = Path.home() / '.cache/llm-3d/face_landmarker.task'
    if not model.exists():
        model.parent.mkdir(parents=True, exist_ok=True)
        urlretrieve(FACES, model)
    options = vision.FaceLandmarkerOptions(base_options=tasks.BaseOptions(model_asset_path=str(model)), min_face_detection_confidence=0.3)
    with vision.FaceLandmarker.create_from_options(options) as finder:
        found = finder.detect(mediapipe.Image(image_format=mediapipe.ImageFormat.SRGB, data=pixels.copy())).face_landmarks
    return np.array([[p.x, p.y, p.z] for p in found[0]]) if found else np.zeros((0, 3))


RIMS = [[263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249], [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7]]


def eyes_of(points, seen, depth):
    """The points of the scan with the eyes of a picture from the front: `seen` are the places there, `depth(x, y)` is the z of the scan."""
    share = np.zeros(len(points))
    for rim in RIMS:
        middle, half = seen[rim].mean(0), np.ptp(seen[rim][:, 0]) / 2
        share = np.maximum(share, np.clip((1.9 - np.linalg.norm((seen - middle) / half * [1, 1.3], axis=1)) / 0.7, 0, 1))
    sure = share == 0
    moved = seen + RBFInterpolator(seen[sure], points[sure, :2] - seen[sure], kernel='linear', smoothing=0.02, neighbors=60)(seen)
    place = points[:, :2] + (moved - points[:, :2]) * share[:, None]
    near = depth(*place.T)
    return np.column_stack([place, np.where((share > 0) & np.isfinite(near) & (np.abs(near - points[:, 2]) < 0.008), near, points[:, 2])])


def main(args):
    points, faces, colors = surface(args.scan)
    low, high, out = points.min(0), points.max(0), normals(points, faces)
    height, middle = (low[1] + high[1]) / 2, (low + high) / 2 * [1, 0, 1]
    reach = np.linalg.norm((high - low) / 2)
    box, pixel = (-reach, reach, height - reach, height + reach), 2 * reach / args.size
    sums, weights, sheets = np.zeros((478, 3)), np.zeros(478), []
    for yaw in (float(n) for n in args.yaws.split(',')):
        picture, depth = flat(points - middle, faces, np.concatenate([colors, out], 1), yaw, box, args.size)
        shown = np.where(np.isfinite(depth)[..., None], picture[..., :3], 200).round().astype('uint8')
        found = face_of(shown)
        if not len(found):
            print(f'yaw {yaw:g}: no face')
            continue
        x, y = (found[:, k] * args.size for k in (0, 1))
        turn, column, row = np.radians(yaw), x.astype(int).clip(2, args.size - 3), y.astype(int).clip(2, args.size - 3)
        near = np.nanmedian(np.stack([depth[row + a, column + b] for a in range(-2, 3) for b in range(-2, 3)]), 0)
        way = np.nanmean(np.stack([picture[row + a, column + b, 3:] for a in range(-2, 3) for b in range(-2, 3)]), 0)
        facing = way[:, 0] * np.sin(turn) + way[:, 2] * np.cos(turn)
        across = x * pixel - reach
        place = np.stack([across * np.cos(turn) + near * np.sin(turn), box[3] - y * pixel, -across * np.sin(turn) + near * np.cos(turn)], 1) + middle
        weight = np.where(np.isfinite(near), np.clip(facing, 0.02, 1) ** 4, 0)
        gap = near + found[:, 2] * args.size * pixel  # the finder has a rough depth of its own: at an edge the scan may show the neck
        weight = np.where(np.abs(gap - np.nanmedian(gap)) < 0.012, weight, weight * 1e-3)
        sums += np.nan_to_num(place) * weight[:, None]
        weights += weight
        sheet = Image.fromarray(shown)
        for a, b, w in zip(x, y, weight):
            ImageDraw.Draw(sheet).ellipse((a - 2, b - 2, a + 2, b + 2), fill=(0, 255, 0) if w > 0.1 else (255, 0, 0))
        sheets.append(np.asarray(sheet))
        print(f'yaw {yaw:g}: {(weight > 0.1).sum()} points seen well')
    if (weights == 0).any():
        raise SystemExit(f'{(weights == 0).sum()} points are in no picture: give more --yaws')
    marks, views = sums / weights[:, None], {}
    for yaw, file in (pair.split('=', 1) for pair in args.pictures):
        picture = Image.open(file).convert('RGBA')
        found = face_of(np.asarray(Image.alpha_composite(Image.new('RGBA', picture.size, (200, 200, 200, 255)), picture).convert('RGB')))
        if not len(found):
            raise SystemExit(f'{file}: no face')
        views[yaw] = np.stack([(found[:, 0] - 0.5) * args.height * picture.width / picture.height, args.floor + args.height * (1 - found[:, 1])], 1)
    if '0' in views:
        _, depth = flat(points - middle, faces, colors, 0, box, args.size)
        cell = lambda n, low: ((n - low) / pixel).astype(int).clip(2, args.size - 3)
        around = [(a, b) for a in range(-2, 3) for b in range(-2, 3)]
        marks = eyes_of(marks, views['0'], lambda x, y: np.nanmedian(np.stack([depth[args.size - 1 - cell(y, box[2]) + a, cell(x - middle[0], box[0]) + b] for a, b in around]), 0) + middle[2])
    Path(args.out).write_text(json.dumps({'points': marks.round(5).tolist(), 'views': {yaw: places.round(5).tolist() for yaw, places in views.items()}}))
    if args.sheet:
        Image.fromarray(np.concatenate(sheets, 1)).save(args.sheet)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('scan')
    parser.add_argument('out')
    parser.add_argument('--yaws', default='0,35,-35')
    parser.add_argument('--size', type=int, default=1400)
    parser.add_argument('--sheet')
    parser.add_argument('--pictures', nargs='*', default=[], help='YAW=FILE, on the frame of bake.py')
    parser.add_argument('--height', type=float, default=0.34)
    parser.add_argument('--floor', type=float, default=1.5)
    main(parser.parse_args())
