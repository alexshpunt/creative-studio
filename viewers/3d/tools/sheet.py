"""Several pictures of a scene in one, each with its own camera and mode, to look at the whole and the details at once.

    python3 tools/sheet.py figure "--mode clay --views front" "--mode wire --from 0.6,1.7,0.6 --to 0,1.67,0 --fov 24"

Each argument after the name holds the options of one picture, as for `npm run shot`. The result is .local/sheet.png.

A turntable is one argument too: `--around 12` draws twelve pictures from all sides, the first from the front.

    python3 tools/sheet.py figure "--around 12 --to 0,0.92,0 --away 6 --up 0.2 --fov 19"

`--to` is the middle, `--away` the distance from it and `--up` how much higher the camera stands, in metres. Other options
go to every picture.
"""
import argparse
import math
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

from project import ENGINE, PROJECT

SIDE = 640  # pixels of one picture
COLUMNS = 3


def cameras(options):
    """The options of each picture that one argument means: one, or as many as `--around` says."""
    words = shlex.split(options)
    if not any(word.split('=')[0] == '--around' for word in words):
        return [words]
    parser = argparse.ArgumentParser(prog='sheet.py', allow_abbrev=False)
    parser.add_argument('--around', type=int)
    parser.add_argument('--to')
    parser.add_argument('--away', type=float)
    parser.add_argument('--up', type=float, default=0)
    table, rest = parser.parse_known_args(words)
    if not table.to or not table.away:
        raise SystemExit('--around needs --to x,y,z and --away METRES')
    x, y, z = map(float, table.to.split(','))
    turns = [2 * math.pi * k / table.around for k in range(table.around)]
    return [[*rest, f'--from={x + table.away * math.sin(turn):.4f},{y + table.up:.4f},{z + table.away * math.cos(turn):.4f}', f'--to={table.to}'] for turn in turns]


def shoot(scene, options, out):
    command = ['node', str(ENGINE / 'tools/shot.mjs'), scene, '--reference', 'off', '--size', f'{SIDE}x{SIDE}', *options, '--out', str(out)]
    done = subprocess.run(command, cwd=PROJECT, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    notes = '\n'.join(line for line in (done.stdout + done.stderr).splitlines() if line != str(out))
    if notes:
        print(notes)
    if done.returncode:
        raise SystemExit(done.returncode)
    return Image.open(out).convert('RGB')


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    scene, *wanted = sys.argv[1:]
    wanted = [options for argument in wanted for options in cameras(argument)]
    with tempfile.TemporaryDirectory() as folder:
        pictures = [shoot(scene, options, Path(folder) / f'{i}.png') for i, options in enumerate(wanted)]
    sheet = Image.new('RGB', (SIDE * min(COLUMNS, len(pictures)), SIDE * -(-len(pictures) // COLUMNS)))
    for i, picture in enumerate(pictures):
        picture.thumbnail((SIDE, SIDE))
        sheet.paste(picture, (i % COLUMNS * SIDE, i // COLUMNS * SIDE))
    out = PROJECT / '.local/sheet.png'
    sheet.save(out)
    print(out)


if __name__ == '__main__':
    main()
