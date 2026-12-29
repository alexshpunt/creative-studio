# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["torch>=2.8", "torchvision", "pillow", "numpy", "mediapipe>=0.10.30", "moge @ git+https://github.com/microsoft/MoGe.git"]
# ///
"""Reads the shape of a thing from flat pictures: the depth and the direction of the surface at each pixel, and the landmarks of a face.

    uv run --script tools/depth.py OUT_FOLDER front.webp right.webp ...

Writes OUT_FOLDER/NAME.npz for each picture, at SIDE pixels along its longest side:
    depth    towards the camera, as a share of the width of the picture. The zero is anywhere: lay it on a known profile.
    normal   x to the right, y up, z to the camera
    mask     where the thing is
    face     478 points of the face mesh of MediaPipe, [x, y, z] as shares of the picture from its top left corner, if there is a face
It needs an NVIDIA card with 4 GB, and downloads 5 GB on the first run, so run it on a machine for heavy work.
"""
import sys
from pathlib import Path

import numpy as np
import torch
from moge.model.v2 import MoGeModel
from PIL import Image

from marks import face_of

SIDE = 1024
NARROW = 6  # degrees: the pictures are flat, without perspective, and the model needs an angle


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    model = MoGeModel.from_pretrained('microsoft/moge-2-vitl-normal').to('cuda').eval()
    for file in map(Path, sys.argv[2:]):
        picture = Image.open(file).convert('RGBA')
        picture.thumbnail((SIDE, SIDE), Image.LANCZOS)
        page = Image.new('RGBA', picture.size, (200, 200, 200, 255))
        page.alpha_composite(picture)
        pixels = np.asarray(page.convert('RGB'))
        with torch.inference_mode():
            made = model.infer(torch.tensor(pixels / 255, dtype=torch.float32, device='cuda').permute(2, 0, 1), fov_x=NARROW, resolution_level=9)
        points, normal = made['points'].cpu().numpy(), made['normal'].cpu().numpy()
        solid = (np.asarray(picture.getchannel('A')) > 127) & np.isfinite(points).all(2)
        across = 2 * np.median(points[..., 2][solid]) * np.tan(np.radians(NARROW / 2))  # width of the picture in the units of the model
        depth = np.where(solid, -points[..., 2] / across, np.nan)
        face = face_of(pixels)
        np.savez_compressed(out / f'{file.stem}.npz', depth=depth.astype('float32'), normal=(normal * [1, -1, -1]).astype('float32'), mask=solid, face=face)
        print(f'{file.stem}: {picture.width} × {picture.height}, depth {np.nanmin(depth):.3f} to {np.nanmax(depth):.3f}, {len(face)} points of a face')


main()
