#!/usr/bin/env python3
"""A scan of a thing from flat pictures of its sides: a dense mesh with colours. It is a measure to model by, and never the model.

  scan.py make OUT.npz --height 1.83 0=front.webp 90=right.webp 180=back.webp 270=left.webp
      YAW=FILE: the camera stands at +Z for 0 and at +X for 90, and looks at the middle axis. Every picture is as high as the thing is, and the
      axis is in the middle of its width. Four sides are what the model was trained on; other angles work too, but check the result.
      --side   the edge of the cube around the thing in metres, when it is not the widest side of the pictures
      --floor  the height of the lower edge of the pictures: 1.5 for a head on a body
      --seed, --detail (1024 to 1536), --faces
      Needs an NVIDIA card with 12 GB and the folder that tools/scan-install.sh makes; start it with the python of that folder.
  scan.py see OUT.npz|CAGE.json SHEET.png [--yaws 0,30,…] [--size 420] [--clay] [--up x] [--box x0,x1,y0,y1,z0,z1]
      Draws the scan from the sides, flat, in colour and in clay. Runs anywhere.
  scan.py mend SCAN.npz
      Turns the triangles of a scan so that all look outwards; `make` does it by itself.

OUT.npz holds `points` in metres (x to the right of the front picture, y up, z to its camera), `faces` and `colors` (sRGB, 0 to 255).
"""
import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

PAD = 1.1  # the model wants the cube to fill 1 / 1.1 of the picture
SIDE = 1024  # px
ANGLE = 20  # degrees: the camera that the model was trained with
STEPS = {'structure': 12, 'shape': 20, 'fine': 12, 'color': 12}


# The model

def page(file, height, side):
    """A square page with the thing on black, in the frame that the model wants."""
    picture = Image.open(file).convert('RGBA')
    scale = SIDE / PAD / side * height / picture.height  # px of the page in a px of the picture
    size = [round(n * scale) for n in picture.size]
    sheet = Image.new('RGBA', (SIDE, SIDE), (0, 0, 0, 255))
    sheet.alpha_composite(picture.resize(size, Image.LANCZOS), tuple((SIDE - n) // 2 for n in size))
    return np.asarray(sheet.convert('RGB')).astype('float32') / 255


def gathered(points, faces, most):
    """The mesh with all points of a cell of a grid in one, the cells as small as `most` points allow. A triangle is there once."""
    import torch
    if len(points) <= most:
        return points, faces
    cell, small, large = None, 1e-4, 0.05  # shares of the cube
    for _ in range(18):
        cell = (small * large) ** 0.5
        keys = ((points + 0.6) / cell).long()
        count = len(torch.unique(keys[:, 0] * 2 ** 40 + keys[:, 1] * 2 ** 20 + keys[:, 2]))
        small, large = (cell, large) if count > most else (small, cell)
    keys = ((points + 0.6) / large).long()
    _, number, count = torch.unique(keys[:, 0] * 2 ** 40 + keys[:, 1] * 2 ** 20 + keys[:, 2], return_inverse=True, return_counts=True)
    merged = torch.zeros(len(count), 3, device=points.device).index_add_(0, number, points) / count[:, None]
    faces = number[faces]
    faces = faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])]
    order = faces.sort(1).values
    _, same = torch.unique(order[:, 0] * len(count) ** 2 + order[:, 1] * len(count) + order[:, 2], return_inverse=True)
    first = torch.full((int(same.max()) + 1,), len(faces), device=faces.device).scatter_reduce_(0, same, torch.arange(len(faces), device=faces.device), 'amin')
    print(f'gathered: {len(merged)} points, {len(first)} faces, cells of {large * 100:.3f} % of the cube')
    return merged, faces[first]


def make(args):
    views = sorted((float(yaw), file) for yaw, file in (pair.split('=', 1) for pair in args.pictures))
    side = args.side or max(args.height * max(1, *(w / h for w, h in (Image.open(file).size for _, file in views))), args.height)
    comfy = Path(os.environ.get('COMFY', Path.home() / '.cache/creative-studio-3d/comfy'))
    sys.path.insert(0, str(comfy))
    out, sheets = Path(args.out).resolve(), [page(file, args.height, side) for _, file in views]
    os.chdir(comfy)
    sys.argv = sys.argv[:1]  # ComfyUI reads the options of the command line too

    import math
    import torch
    import nodes
    from comfy_extras import nodes_custom_sampler, nodes_mesh_postprocess as post, nodes_model_advanced as advanced, nodes_trellis2 as trellis

    with torch.inference_mode():
        eyes = nodes.CLIPVisionLoader().load_clip('dino_v3_L_naf_fp32.safetensors')[0]
        images, angle = torch.from_numpy(np.stack(sheets)), math.radians(ANGLE)
        cameras = trellis._orbit_camera_to_world([yaw for yaw, _ in views], [0.0] * len(views), PAD * 0.5 / math.tan(angle / 2))
        yes, no = trellis._build_pixal3d_conditioning(eyes, images, cameras, torch.full((len(views),), angle), torch.ones(1), num_views=len(views)).result
        model = nodes.UNETLoader().load_unet('pixal3d_multiview_int8_convrot.safetensors', 'default')[0]
        shapes, colors = (nodes.VAELoader().load_vae(f'trellis_2_{name}_vae_bf16.safetensors')[0] for name in ('shape', 'texture'))
        guided = lambda until, scale: advanced.RescaleCFG().patch(nodes_custom_sampler.CFGOverride.execute(model, 1, until, 1).result[0], scale)[0]
        draw = lambda what, by, seed, cfg, yes, no, empty, rhythm='normal': nodes.KSampler().sample(by, seed, STEPS[what], cfg, 'euler', rhythm, yes, no, empty)[0]

        by = advanced.ModelSamplingSD3().patch(guided(0.667, 0.7), 5)[0]
        blocks = draw('structure', by, args.seed, 7.5, yes, no, trellis.EmptyTrellis2LatentStructure.execute(1).result[0])
        voxels = trellis.VaeDecodeStructureTrellis2.execute(blocks, shapes, '32').result[0]
        by = guided(0.769, 0.5)
        coarse = draw('shape', by, args.seed, 7.5, *trellis.Trellis2ShapeStage.execute(yes, no, voxels).result)
        *both, empty = trellis.Trellis2UpsampleStage.execute(yes, no, coarse, shapes, args.detail).result
        shape = draw('fine', by, args.seed, 7.5, *both, empty, 'simple')
        mesh, parts = trellis.VaeDecodeShapeTrellis.execute(shape, shapes).result
        paint = draw('color', model, args.seed, 1, *trellis.Trellis2TextureStage.execute(*both, shape).result)
        paint = trellis.VaeDecodeTextureTrellis.execute(paint, colors, parts).result[0]

        # The mesh has ten million faces; a grid first, and then the best places for the rest. A remesh would drop pieces of it.
        points, faces = (one[0].to('cuda') for one in (mesh.vertices, mesh.faces))
        print(f'raw: {len(points)} points, {len(faces)} faces')
        post._prepare_gpu_mesh_processing(torch.device('cuda'), 12e9)
        points, faces = gathered(points.float(), faces.long(), args.faces)
        if len(faces) > args.faces:
            points, faces = post.qem_decimate_simplify(points, faces, args.faces, colors=None, config=post.QEMConfig())[:2]
        points, faces = points.float().cpu().numpy(), faces.int().cpu().numpy()
        places = (paint.data[:, -3:].float().cpu().numpy() + 0.5) / paint.resolution - 0.5
        colors = paint.voxel_colors[post.cKDTree(places).query(points, workers=-1)[1]][:, :3].float().cpu().numpy()
    points = points * side + [0, args.floor + args.height / 2, 0]
    faces = outwards(points, faces)
    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, points=points.astype('float32'), faces=faces, colors=(colors.clip(0, 1) * 255).round().astype('uint8'))
    print(f'{out.name}: {len(points)} points, {len(faces)} faces, x {points[:, 0].min():.3f} to {points[:, 0].max():.3f}, y {points[:, 1].min():.3f} to {points[:, 1].max():.3f}, '
          f'z {points[:, 2].min():.3f} to {points[:, 2].max():.3f}')


# Pictures of the scan

def flat(points, faces, values, yaw, box, size):
    """The scan from a yaw as a flat picture `size` px wide: the values of the nearest surface, and its depth to the camera (nan: nothing there)."""
    turn = np.radians(yaw)
    across = points[:, 0] * np.cos(turn) - points[:, 2] * np.sin(turn)
    near = points[:, 0] * np.sin(turn) + points[:, 2] * np.cos(turn)
    left, right, low, high = box
    scale, tall = size / (right - left), round(size * (high - low) / (right - left))
    seen = np.stack([(across - left) * scale, (high - points[:, 1]) * scale, near], 1)
    picture, depth = np.zeros((tall * size, values.shape[1])), np.full(tall * size, -np.inf)
    corners = seen[faces]
    count = np.ceil(np.ptp(corners[..., :2], axis=1).max(1) * 1.5).astype(int).clip(1, 64)  # samples along an edge, so that no hole stays
    for n in np.unique(count):
        some = faces[count == n]
        a, b = np.meshgrid((np.arange(n) + 0.5) / n, (np.arange(n) + 0.5) / n)
        a, b = np.where(a + b > 1, 1 - a, a).ravel(), np.where(a + b > 1, 1 - b, b).ravel()
        for shares in zip(1 - a - b, a, b):
            place = sum(share * seen[some[:, k]] for k, share in enumerate(shares))
            x, y = np.floor(place[:, 0]).astype(int), np.floor(place[:, 1]).astype(int)
            inside = (x >= 0) & (x < size) & (y >= 0) & (y < tall)
            at, z = (y * size + x)[inside], place[inside, 2]
            np.maximum.at(depth, at, z)
            front = z >= depth[at]
            picture[at[front]] = sum(share * values[some[inside][front, k]] for k, share in enumerate(shares))
    return picture.reshape(tall, size, -1), np.where(np.isfinite(depth), depth, np.nan).reshape(tall, size)


def normals(points, faces):
    a, b, c = (points[faces[:, k]] for k in range(3))
    across, out = np.cross(b - a, c - a), np.zeros_like(points)
    for k in range(3):
        np.add.at(out, faces[:, k], across)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def outwards(points, faces):
    """The same triangles, all with their front outside: the side from which a triangle can be seen is its front."""
    middle = (points.min(0) + points.max(0)) / 2
    reach = np.linalg.norm(points - middle, axis=1).max()
    votes, size, step = np.zeros(len(faces)), 600, 2 * reach / 600
    for pitch in (-65, -30, 0, 30, 65):
        turn = np.radians(pitch)
        tilt = np.array([[1, 0, 0], [0, np.cos(turn), -np.sin(turn)], [0, np.sin(turn), np.cos(turn)]])
        for yaw in range(0, 360, 45 if abs(pitch) > 60 else 30):
            around = np.radians(yaw)
            spin = np.array([[np.cos(around), 0, -np.sin(around)], [0, 1, 0], [np.sin(around), 0, np.cos(around)]])
            seen = (points - middle) @ (tilt @ spin).T
            depth = flat(seen, faces, seen[:, :1], 0, (-reach, reach, -reach, reach), size)[1]
            a, b, c = (seen[faces[:, k]] for k in range(3))
            center, facing = (a + b + c) / 3, np.cross(b - a, c - a)[:, 2]
            x, y = ((center[:, 0] + reach) / step).astype(int).clip(0, size - 1), ((reach - center[:, 1]) / step).astype(int).clip(0, size - 1)
            facing = facing / np.maximum(np.linalg.norm(np.cross(b - a, c - a), axis=1), 1e-20)
            votes += np.where(center[:, 2] > np.nan_to_num(depth[y, x], nan=9) - step * 1.5, np.where(np.abs(facing) > 0.25, facing, 0), 0)
    sides = np.where(np.abs(votes) > 0.2, np.sign(votes), 0)
    for _ in range(40):  # the hidden ones look as their neighbours do
        if not (sides == 0).any():
            break
        a, b, c = (points[faces[:, k]] for k in range(3))
        across, around = np.cross(b - a, c - a), np.zeros_like(points)
        for k in range(3):
            np.add.at(around, faces[:, k], across * sides[:, None])
        same = (across * around[faces].sum(1)).sum(1)
        sides = np.where(sides == 0, np.sign(same), sides)
    return np.where((sides < 0)[:, None], faces[:, ::-1], faces)


def surface(file):
    """Points, triangles and colours of a scan, or of a cage that tools/cover.mjs saved (.json, without colours)."""
    if file.endswith('.json'):
        saved = json.loads(Path(file).read_text())
        points, quads = np.array(saved['points']).reshape(-1, 3) / 1e5, np.array(saved['faces']).reshape(-1, 4)
        return points, np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]), None
    scan = np.load(file)
    return scan['points'].astype(float), scan['faces'], scan['colors'].astype(float)


def mend(args):
    points, faces, colors = surface(args.scan)
    turned = outwards(points, faces)
    np.savez_compressed(args.scan, points=points.astype('float32'), faces=turned, colors=colors.astype('uint8'))
    print(f'{args.scan}: {(turned != faces).any(1).mean() * 100:.0f} % of the triangles turned')


def see(args):
    points, faces, colors = surface(args.scan)
    points = points[:, {'x': [2, 0, 1], 'y': [0, 1, 2], 'z': [1, 2, 0]}[args.up]]
    if args.box:
        x0, x1, y0, y1, z0, z1 = (float(n) for n in args.box.split(','))
        kept = ((points > [x0, y0, z0]) & (points < [x1, y1, z1])).all(1)
        faces = faces[kept[faces].all(1)]
    used = points[np.unique(faces)]
    middle = (used.min(0) + used.max(0)) / 2 * [1, 0, 1]
    points, reach = points - middle, max(np.hypot(*(used - middle)[:, [0, 2]].T).max(), np.ptp(used[:, 1]) / 2) * 1.03
    height = (used[:, 1].min() + used[:, 1].max()) / 2
    box, out = (-reach, reach, height - reach, height + reach), normals(points, faces)
    yaws, rows = [float(n) for n in args.yaws.split(',')], []
    for clay in ([True] if args.clay or colors is None else [False, True]):
        row = []
        for yaw in yaws:
            turn = np.radians(yaw)
            light = np.array([np.sin(turn - 0.7) * 0.8, 0.6, np.cos(turn - 0.7) * 0.8])
            values = np.repeat((out @ light).clip(0, 1)[:, None] * 165 + 60, 3, 1) if clay else colors
            picture, depth = flat(points, faces, values, yaw, box, args.size)
            row.append(np.where(np.isfinite(depth)[..., None], picture, 150))
        rows += [np.concatenate(row[k:k + args.columns], 1) for k in range(0, len(row), args.columns)]
    wide = max(row.shape[1] for row in rows)
    rows = [np.pad(row, ((0, 0), (0, wide - row.shape[1]), (0, 0)), constant_values=150) for row in rows]
    Image.fromarray(np.concatenate(rows).round().astype('uint8')).save(args.sheet)
    print(args.sheet)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(required=True)
    command = commands.add_parser('make')
    command.add_argument('out')
    command.add_argument('pictures', nargs='+', metavar='YAW=FILE')
    command.add_argument('--height', type=float, required=True, help='metres')
    command.add_argument('--side', type=float)
    command.add_argument('--floor', type=float, default=0)
    command.add_argument('--seed', type=int, default=42)
    command.add_argument('--detail', type=int, default=1536)
    command.add_argument('--faces', type=int, default=500000)
    command.set_defaults(run=make)
    command = commands.add_parser('see')
    command.add_argument('scan')
    command.add_argument('sheet')
    command.add_argument('--yaws', default=','.join(str(yaw) for yaw in range(0, 360, 30)))
    command.add_argument('--size', type=int, default=420)
    command.add_argument('--columns', type=int, default=6)
    command.add_argument('--clay', action='store_true')
    command.add_argument('--box')
    command.add_argument('--up', choices='xyz', default='y')
    command.set_defaults(run=see)
    command = commands.add_parser('mend')
    command.add_argument('scan')
    command.set_defaults(run=mend)
    options = parser.parse_args()
    options.run(options)
