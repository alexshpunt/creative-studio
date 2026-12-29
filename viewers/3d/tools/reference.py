#!/usr/bin/env python3
"""Reference pictures of a model: six flat views of one thing that fit one box.

  reference.py cut SHEET NAME --grid 2x3 --views front,back,right,left,top,bottom
      Cuts a sheet with a plain background into .local/reference/NAME/VIEW.png, one enlarged view in each, to draw it again in high resolution.
  reference.py fit NAME --height 1.83 front=FILE back=FILE ...
      Trims each picture to its silhouette, writes assets/NAME/VIEW.webp, and prints the box in metres and how well the views agree.
  reference.py frame NAME --height H [--floor Y] [--span LOW,HIGH] VIEW=FILE:TALL,FLOOR ...
      The pictures of a part, such as the trousers alone, on one frame for scan.py and bake.py: H metres high, the lower edge at Y, the axis of the
      body in the middle. FILE shows TALL metres from FLOOR up, and with --span its figure is stretched to reach from LOW to HIGH as in the other
      views. A view from the top or the bottom shows TALL metres with the axis in the middle; with --span its figure reaches from the z LOW to HIGH,
      and the axis goes through its middle. Writes assets/NAME/VIEW.webp.
  reference.py zoom NAME REGION --size W,H,D --box x0,x1,y0,y1,z0,z1 [--views front,right]
      Cuts a region of the views, such as the head, enlarged into .local/reference/NAME/REGION/VIEW.png, to draw it again with more detail.
  reference.py place NAME REGION VIEW=FILE ... [--lift FROM,TO,UP]
      Lays each new drawing exactly over its zoomed cut, by moving and stretching it, and writes assets/NAME/REGION/VIEW.webp. It prints
      how alike they are, and how much the drawing had to move. --lift raises the picture by UP, from nothing at FROM to all of it at TO, in shares
      of the picture: it brings a view whose head nods into line with the others. `regions` of a scene show these pictures.
  reference.py merge NAME OUT VIEW=FILE ... [--below 0.6]
      An image model that takes one thing away, such as a collar, draws all the rest a little anew too. This takes from FILE only what is really
      another thing, below a share of the height from the top, and keeps every other pixel of assets/NAME/VIEW.webp. Writes assets/OUT/VIEW.webp.
  reference.py measure NAME VIEW --size W,H,D [--at 0.1,0.9,1.4] [--across]
      The silhouette in metres: its spans at heights (at places across with --across). Without --at, 20 even steps.

A view has the name of the side the camera is on. `right` is seen from +X, so the front of the model points to the left in the picture.
`top` has the front at the bottom of the picture, `bottom` has it at the top.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from project import PROJECT

VIEWS = ('front', 'back', 'left', 'right', 'top', 'bottom')
AXES = {'front': (0, 1), 'back': (0, 1), 'left': (2, 1), 'right': (2, 1), 'top': (0, 2), 'bottom': (0, 2)}  # which sizes of the box a picture spans
MIRRORED = {'back': (-1, 1), 'right': (-1, 1), 'top': (1, -1)}  # where the picture runs against the axis of the model
PLAIN = 22  # of 255: a pixel nearer to the background than this is background
HAZE = 16  # of 255: generated pictures have a faint haze of alpha around the figure
LONGEST = 2048  # px
ZOOMED = 1024  # px
OTHER = 45  # of 255: a pixel that differs more than this shows another thing
DISAGREE = 0.03  # share of a size: more than this between two views is worth a look


def alpha_of(picture):
    """The silhouette from 0 to 255: the alpha of the picture, or its difference from the plain colour of its edge. What the figure encloses belongs to it."""
    if 'A' in picture.getbands() and picture.getchannel('A').getextrema()[0] < 255:
        alpha = np.asarray(picture.getchannel('A')).astype(float)
        return closed(np.clip((alpha - HAZE) * 255 / (255 - 2 * HAZE), 0, 255))
    pixels = np.asarray(picture.convert('RGB')).astype(int)
    edge = np.concatenate([pixels[0], pixels[-1], pixels[:, 0], pixels[:, -1]])
    return closed((np.abs(pixels - np.median(edge, 0)).max(2) > PLAIN) * 255.0)


def closed(alpha):
    """Fills the holes: a grey spot on a figure can have the colour of the background, and only what the edge of the picture reaches is background."""
    around = Image.fromarray(np.pad(alpha > 127, 1).astype('uint8')).copy()
    ImageDraw.floodfill(around, (0, 0), 2)
    return np.where(np.asarray(around)[1:-1, 1:-1] == 0, 255, alpha)


def box_of(alpha):
    """The box of the silhouette. A row or a column with one or two stray pixels does not count."""
    solid = alpha > 127
    rows, columns = np.where(solid.sum(1) > 2)[0], np.where(solid.sum(0) > 2)[0]
    if not len(rows):
        raise SystemExit('The picture is empty')
    return int(columns[0]), int(rows[0]), int(columns[-1]) + 1, int(rows[-1]) + 1


def bands(filled, count):
    """Splits a row of flags into `count` parts at its longest empty gaps. The rows of a sheet are not equally high."""
    places = np.flatnonzero(filled)
    if len(places) < count:
        raise SystemExit(f'The sheet has no {count} separate figures in a row or a column')
    cuts = sorted(np.argsort(np.diff(places))[::-1][:count - 1])
    return [(int(part[0]), int(part[-1]) + 1) for part in np.split(places, [cut + 1 for cut in cuts])]


def cut(args):
    sheet = Image.open(args.sheet).convert('RGB')
    columns, rows = map(int, args.grid.split('x'))
    out = PROJECT / '.local/reference' / args.name
    out.mkdir(parents=True, exist_ok=True)
    solid = alpha_of(sheet) > 127
    cells = [(left, top, right, bottom) for top, bottom in bands(solid.sum(1) > 2, rows) for left, right in bands(solid[top:bottom].sum(0) > 2, columns)]
    for view, place in zip(args.views.split(','), cells):
        figure = sheet.crop(place)
        scale = 1600 / max(figure.size)
        big = figure.resize([round(side * scale) for side in figure.size], Image.LANCZOS)
        page = Image.new('RGB', [side + 120 for side in big.size], sheet.getpixel((0, 0)))
        page.paste(big, (60, 60))
        page.save(out / f'{view}.png')
        print(f'{view:7} {figure.width} × {figure.height} px in the sheet → {out / view}.png')


def fit(args):
    out = PROJECT / 'assets' / args.name
    out.mkdir(parents=True, exist_ok=True)
    shapes = {}
    for pair in args.pictures:
        view, file = pair.split('=', 1)
        if view not in VIEWS:
            raise SystemExit(f'No view "{view}": {", ".join(VIEWS)}')
        picture = Image.open(file)
        alpha = alpha_of(picture)
        picture = picture.convert('RGB')
        picture.putalpha(Image.fromarray(alpha.astype('uint8')))
        picture = picture.crop(box_of(alpha))
        picture.thumbnail((LONGEST, LONGEST), Image.LANCZOS)
        picture.save(out / f'{view}.webp', quality=92, method=6)
        shapes[view] = picture.width / picture.height

    mean = lambda views, of: (lambda found: sum(found) / len(found) if found else None)([of(shapes[v]) for v in views if v in shapes])
    height = args.height
    width = mean(('front', 'back'), lambda shape: shape * height)
    depth = mean(('left', 'right'), lambda shape: shape * height)
    if width is None:
        width = depth * mean(('top', 'bottom'), lambda shape: shape)
    if depth is None:
        depth = width / mean(('top', 'bottom'), lambda shape: shape) if {'top', 'bottom'} & shapes.keys() else width
    size = (width, height, depth)
    print(f'size: [{width:.3f}, {height:.3f}, {depth:.3f}]')
    for view, shape in shapes.items():
        across, up = AXES[view]
        stretch = size[across] / size[up] / shape - 1
        print(f'{view:7} stretched by {stretch:+.1%}{"  ← does not agree with the other views" if abs(stretch) > DISAGREE else ""}')


def frame(args):
    out = PROJECT / 'assets' / args.name
    out.mkdir(parents=True, exist_ok=True)
    for pair in args.pictures:
        view, rest = pair.split('=', 1)
        file, numbers = rest.rsplit(':', 1)
        tall, floor = map(float, numbers.split(','))
        picture = Image.open(file)
        alpha = alpha_of(picture)
        dots = picture.height / tall  # px in a metre
        left, top, right, bottom = box_of(alpha)
        picture = picture.convert('RGB')
        picture.putalpha(Image.fromarray(alpha.astype('uint8')))
        if view in ('top', 'bottom') and args.span:
            dots = (bottom - top) / (args.span[1] - args.span[0])
            wide, half, middle = max(1, right - left), max(map(abs, args.span)) * dots + 4, (left + right) / 2
            axis = top - args.span[0] * dots if view == 'top' else bottom + args.span[0] * dots
            picture = picture.crop(tuple(map(round, (middle - wide / 2, axis - half, middle + wide / 2, axis + half))))
            print(f'{view:7} {picture.width / dots:.3f} m wide, {picture.height / dots:.4f} high')
        elif view in ('top', 'bottom'):
            half = max(picture.height / 2 - top, bottom - picture.height / 2) + 4
            picture = picture.crop((0, round(picture.height / 2 - half), picture.width, round(picture.height / 2 + half)))
            print(f'{view:7} {picture.width / dots:.3f} m wide, {picture.height / dots:.4f} high')
        else:
            low, high = args.span or (floor + tall - bottom / dots, floor + tall - top / dots)
            stretch = (high - low) * dots / (bottom - top)
            rows = lambda y: bottom - (y - low) * dots / stretch
            size = picture.width, round(args.height * dots)
            picture = picture.transform(size, Image.AFFINE, (1, 0, 0, 0, 1 / stretch, rows(args.floor + args.height)), Image.BICUBIC, fillcolor=(0, 0, 0, 0))
            print(f'{view:7} {picture.width / dots:.3f} m wide, stretched {stretch:.3f}, from {left / dots - size[0] / dots / 2:.3f} to {right / dots - size[0] / dots / 2:.3f}')
        picture.save(out / f'{view}.webp', quality=92, method=6)


def window(size, view, box):
    """Where a box in metres lies in the picture of a view: left, top, right, bottom as shares of the picture."""
    edges = []
    for axis, turned in zip(AXES[view], MIRRORED.get(view, (1, 1))):
        low = 0 if axis == 1 else -size[axis] / 2
        a, b = ((n - low) / size[axis] for n in box[axis * 2:axis * 2 + 2])
        edges.append((a, b) if turned > 0 else (1 - b, 1 - a))
    (left, right), (low, high) = edges
    return left, 1 - high, right, 1 - low


def zoom(args):
    size, box = ([float(n) for n in text.split(',')] for text in (args.size, args.box))
    out = PROJECT / '.local/reference' / args.name / args.region
    out.mkdir(parents=True, exist_ok=True)
    for view in args.views.split(','):
        picture = Image.open(PROJECT / f'assets/{args.name}/{view}.webp').convert('RGBA')
        edges = [share * side for share, side in zip(window(size, view, box), picture.size * 2)]
        cut = picture.crop([round(edge) for edge in edges])
        across, up = (box[axis * 2 + 1] - box[axis * 2] for axis in AXES[view])
        scale = ZOOMED / max(across, up)
        cut.resize([round(across * scale), round(up * scale)], Image.LANCZOS).save(out / f'{view}.png')
        print(f'{view:7} {cut.width} × {cut.height} px → {out / view}.png')


def place(args):
    out = PROJECT / 'assets' / args.name / args.region
    out.mkdir(parents=True, exist_ok=True)
    for pair in args.pictures:
        view, file = pair.split('=', 1)
        goal = Image.open(PROJECT / f'.local/reference/{args.name}/{args.region}/{view}.png')
        drawn = Image.open(file)
        alpha = Image.fromarray(alpha_of(drawn).astype('uint8'))
        drawn = drawn.convert('RGB')
        drawn.putalpha(alpha)
        likeness, (wide, tall, right, down) = lay(drawn, goal)
        big = [round(side * LONGEST / max(goal.size)) for side in goal.size]
        laid = moved(drawn, big, (wide, tall, right, down))
        if args.lift:
            laid = lifted(laid, *(float(n) for n in args.lift.split(',')))
        laid.save(out / f'{view}.webp', quality=92, method=6)
        print(f'{view:7} likeness {likeness:.3f}, stretched by {wide - 1:+.1%} × {tall - 1:+.1%}, moved by {right:+.1%}, {down:+.1%}')


def merge(args):
    for pair in args.pictures:
        view, file = pair.split('=', 1)
        old = Image.open(PROJECT / 'assets' / args.name / f'{view}.webp').convert('RGBA')
        new = Image.open(file).convert('RGBA').resize(old.size, Image.LANCZOS)
        layers = [np.asarray(picture).astype(float) for picture in (old, new)]
        for layer, picture in zip(layers, (old, new)):
            layer[..., 3] = alpha_of(picture)
            layer[..., :3] *= layer[..., 3:] > 127
        # A small mask is enough: gaps such as the zip of a collar close, and it reaches a little over the edge.
        small = 512, round(512 * old.height / old.width)
        other = Image.fromarray(np.abs(layers[0] - layers[1]).max(2).astype('uint8')).resize(small, Image.BOX).filter(ImageFilter.GaussianBlur(1))
        changed = other.point(lambda n: 255 * (n > OTHER)).filter(ImageFilter.MaxFilter(17)).filter(ImageFilter.MinFilter(17)).filter(ImageFilter.MaxFilter(9))
        changed.paste(0, (0, 0, small[0], round(args.below * small[1])))
        share = np.asarray(changed.filter(ImageFilter.GaussianBlur(1.5)).resize(old.size, Image.BICUBIC)).astype(float)[..., None] / 255
        out = PROJECT / 'assets' / args.out / f'{view}.webp'
        out.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray((layers[0] * (1 - share) + layers[1] * share).round().astype('uint8')).save(out, quality=93, method=6)
        print(f'{view:7} {100 * (share > 0.5).mean():.0f} % of the picture is new')


def lifted(picture, start, end, up):
    pixels = np.asarray(picture)
    t = np.clip((np.arange(picture.width) / picture.width - start) / (end - start), 0, 1)
    shift = t * t * (3 - 2 * t) * up * picture.height
    rows = np.arange(picture.height)[:, None] + shift[None]
    low = np.clip(rows.astype(int), 0, picture.height - 2)
    part, columns = np.clip(rows - low, 0, 1)[..., None], np.arange(picture.width)[None]
    return Image.fromarray((pixels[low, columns] * (1 - part) + pixels[low + 1, columns] * part).round().astype('uint8'), picture.mode)


def moved(picture, size, how):
    """The picture stretched to a size, and then around its middle by `wide` and `tall`, and moved by shares of the size."""
    wide, tall, right, down = how
    x, y = picture.width / wide, picture.height / tall
    shift = (picture.width - x) / 2 - right * x, (picture.height - y) / 2 - down * y
    return picture.transform(tuple(size), Image.AFFINE, (x / size[0], 0, shift[0], 0, y / size[1], shift[1]), Image.BICUBIC)


def lay(picture, goal):
    """The stretch and the shift that lay a picture over another one, found on small copies first."""
    how, best = [1, 1, 0, 0], -1
    for side, step in ((64, 0.04), (128, 0.012), (256, 0.004)):
        size = [round(n * side / max(goal.size)) for n in goal.size]
        flat = lambda image: (lambda a: np.concatenate([a[..., :3].mean(2) * a[..., 3] / 255, a[..., 3]]))(np.asarray(image).astype(float))
        wanted = flat(goal.resize(size, Image.LANCZOS))
        small = picture.resize([n * 2 for n in size], Image.LANCZOS)
        alike = lambda how: np.corrcoef(flat(moved(small, size, how)).ravel(), wanted.ravel())[0, 1]
        best = alike(how)
        while step > 0.0004:
            tries = [[n + step * way * (k == i) for i, n in enumerate(how)] for k in range(4) for way in (-1, 1)]
            found = max((alike(one), one) for one in tries)
            if found[0] > best:
                best, how = found
            else:
                step /= 2
    return best, how


def measure(args):
    size = [float(side) for side in args.size.split(',')]
    solid = np.asarray(Image.open(PROJECT / f'assets/{args.name}/{args.view}.webp').getchannel('A')) > 127
    turned = MIRRORED.get(args.view, (1, 1))
    # The middle of the box is 0 across and in depth, and the floor is 0 in height. Rows of a picture run down.
    if turned[0] < 0:
        solid = solid[:, ::-1]
    if turned[1] > 0:
        solid = solid[::-1]
    across, up = (size[axis] for axis in AXES[args.view])
    low = 0 if AXES[args.view][1] == 1 else -up / 2
    if args.across:
        solid, across, up, first, start = solid.T, up, across, -across / 2, low
    else:
        first, start = low, -across / 2
    places = [float(n) for n in args.at.split(',')] if args.at else [first + up * (i + 0.5) / 20 for i in range(20)]
    names = ['xyz'[axis] for axis in AXES[args.view]]
    if args.across:
        names.reverse()
    for place in places:
        row = solid[min(max(int((place - first) / up * len(solid)), 0), len(solid) - 1)]
        steps = np.flatnonzero(np.diff(np.concatenate([[0], row.astype(int), [0]])))
        spans = [(start + a / len(row) * across, start + b / len(row) * across) for a, b in zip(steps[::2], steps[1::2]) if b - a > 2]
        print(f'{names[1]} {place:+.3f}  ' + '  '.join(f'{names[0]} {a:+.3f} to {b:+.3f} ({b - a:.3f})' for a, b in spans))


parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
commands = parser.add_subparsers(required=True)
command = commands.add_parser('cut')
command.add_argument('sheet')
command.add_argument('name')
command.add_argument('--grid', required=True, help='columns x rows')
command.add_argument('--views', required=True)
command.set_defaults(run=cut)
command = commands.add_parser('fit')
command.add_argument('name')
command.add_argument('pictures', nargs='+', metavar='VIEW=FILE')
command.add_argument('--height', type=float, required=True, help='metres')
command.set_defaults(run=fit)
command = commands.add_parser('frame')
command.add_argument('name')
command.add_argument('--height', type=float, required=True)
command.add_argument('--floor', type=float, default=0)
command.add_argument('--span', type=lambda text: tuple(map(float, text.split(','))))
command.add_argument('pictures', nargs='+')
command.set_defaults(run=frame)
command = commands.add_parser('zoom')
command.add_argument('name')
command.add_argument('region')
command.add_argument('--size', required=True, help='W,H,D of the whole box in metres')
command.add_argument('--box', required=True, help='x0,x1,y0,y1,z0,z1 of the region in metres')
command.add_argument('--views', default='front,right')
command.set_defaults(run=zoom)
command = commands.add_parser('place')
command.add_argument('name')
command.add_argument('region')
command.add_argument('pictures', nargs='+', metavar='VIEW=FILE')
command.add_argument('--lift', help='FROM,TO,UP as shares of the picture')
command.set_defaults(run=place)
command = commands.add_parser('merge')
command.add_argument('name')
command.add_argument('out')
command.add_argument('pictures', nargs='+', metavar='VIEW=FILE')
command.add_argument('--below', type=float, default=0, help='share of the height from the top')
command.set_defaults(run=merge)
command = commands.add_parser('measure')
command.add_argument('name')
command.add_argument('view', choices=VIEWS)
command.add_argument('--size', required=True, help='W,H,D of the box in metres')
command.add_argument('--at')
command.add_argument('--across', action='store_true')
command.set_defaults(run=measure)
if __name__ == '__main__':
    args = parser.parse_args()
    args.run(args)
