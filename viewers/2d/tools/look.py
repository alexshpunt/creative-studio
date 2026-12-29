"""A close look at a reference with a grid of picture units, to read coordinates from it, or the reference over a shot to compare them.

  python3 tools/look.py REFERENCE OUT.png --crop 300,60,360,400 --scale 3 [--grid 50]
  python3 tools/look.py REFERENCE OUT.png --over .local/NAME.png [--crop ...] [--scale 2]      lines of the reference in red over the shot
  python3 tools/look.py REFERENCE OUT.png --beside .local/NAME.png [--crop ...] [--scale 2]    the reference on the left, the shot on the right
Units are the pixels of the reference; the shot must show the whole picture with the same proportions.
"""
import argparse
from PIL import Image, ImageChops, ImageDraw, ImageFont

args = argparse.ArgumentParser()
args.add_argument('reference')
args.add_argument('out')
args.add_argument('--crop')
args.add_argument('--scale', type=float, default=1)
args.add_argument('--grid', type=int, default=50)
args.add_argument('--over')
args.add_argument('--beside')
a = args.parse_args()

image = Image.open(a.reference).convert('RGB')
x, y, w, h = map(int, a.crop.split(',')) if a.crop else (0, 0, *image.size)
size = (round(w * a.scale), round(h * a.scale))
cut = lambda picture: picture.crop((x, y, x + w, y + h)).resize(size, Image.LANCZOS)

shown = a.over or a.beside
if shown:  # as large as it is, so that a zoom shows its detail
    shot = Image.open(shown).convert('RGB')
    zoom = shot.width / image.width
    shot = shot.crop([round(v * zoom) for v in (x, y, x + w, y + h)]).resize(size, Image.LANCZOS)

if a.beside:
    out = Image.new('RGB', (2 * size[0], size[1]))
    out.paste(cut(image), (0, 0))
    out.paste(shot, (size[0], 0))
elif a.over:
    grey = image.convert('L')
    paper = max(grey.getcolors(), key=lambda entry: entry[0])[1]  # the most frequent tone
    lines = ImageChops.subtract(Image.new('L', image.size, paper), grey).point(lambda v: min(255, max(0, v - 12) * 5))
    out = Image.composite(Image.new('RGB', size, '#ff0030'), shot, cut(lines))
else:
    out = cut(image)
    pen, font = ImageDraw.Draw(out), ImageFont.load_default(13)
    for at in range(-(-x // a.grid) * a.grid, x + w, a.grid):
        pen.line([((at - x) * a.scale, 0), ((at - x) * a.scale, size[1])], fill='#3f8fd0' if at % (2 * a.grid) == 0 else '#8fbfe0')
        pen.text(((at - x) * a.scale + 3, 2), str(at), fill='#c00000', font=font)
    for at in range(-(-y // a.grid) * a.grid, y + h, a.grid):
        pen.line([(0, (at - y) * a.scale), (size[0], (at - y) * a.scale)], fill='#3f8fd0' if at % (2 * a.grid) == 0 else '#8fbfe0')
        pen.text((3, (at - y) * a.scale + 2), str(at), fill='#c00000', font=font)
out.save(a.out)
