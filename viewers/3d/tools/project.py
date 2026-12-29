"""The two folders that a tool works with: ENGINE, which is this repository, and PROJECT, the nearest folder from the current one upwards
whose package.json has "creativeStudio": { "kind": "3d" }. tools/project.mjs does the same."""
import json
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent


def project_of(start):
    for folder in [start, *start.parents]:
        file = folder / 'package.json'
        if file.exists() and json.loads(file.read_text()).get('creativeStudio', {}).get('kind') == '3d':
            return folder
    raise SystemExit(f'{start} is not in a project of this tool. The package.json of a project has "creativeStudio": {{ "kind": "3d" }}')


PROJECT = project_of(Path.cwd())
