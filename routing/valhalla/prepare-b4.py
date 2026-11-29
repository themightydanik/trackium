#!/usr/bin/env python3
"""Extract a buffered Kyiv and Zhytomyr graph input from the pinned Ukraine snapshot."""
import argparse
from hashlib import file_digest
import json
from pathlib import Path
import subprocess
import tempfile

from pyproj import Transformer
from shapely import transform
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

from importlib import import_module

checked = import_module('prepare-corridors').checked
SOURCE = Path(__file__).resolve().parent / 'sources/ukraine.json'
RELATIONS = {'UA-30': 'r421866', 'UA-32': 'r71248', 'UA-18': 'r71245'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--osmium', default='osmium')
    args = parser.parse_args()
    snapshot = json.loads(SOURCE.read_text())['inputs'][0]
    checked(args.source, snapshot)
    args.output.mkdir(parents=True, exist_ok=True)
    if any(args.output.iterdir()):
        parser.error('output must be empty')

    def osmium(*argv):
        subprocess.run([args.osmium, *argv], check=True)

    with tempfile.TemporaryDirectory() as directory:
        relations = Path(directory) / 'relations.osm.pbf'
        geojson = Path(directory) / 'relations.geojson'
        osmium('getid', '-r', args.source, *RELATIONS.values(), '-o', relations)
        osmium('export', relations, '-o', geojson)
        areas = {row['properties']['ISO3166-2']: shape(row['geometry'])
                 for row in json.loads(geojson.read_text())['features']
                 if row['properties'].get('ISO3166-2') in RELATIONS and
                 row['geometry']['type'] in ('Polygon', 'MultiPolygon')}
        if areas.keys() != RELATIONS.keys() or any(not polygon.is_valid for polygon in areas.values()):
            raise ValueError('required administrative polygons missing or invalid')
        project = Transformer.from_crs(4326, 32636, always_xy=True).transform
        unproject = Transformer.from_crs(32636, 4326, always_xy=True).transform
        projected = transform(unary_union(list(areas.values())), project, interleaved=False)
        region = transform(projected.buffer(5000), unproject, interleaved=False)
        boundary = args.output / 'coverage.geojson'
        boundary.write_text(json.dumps({'type': 'Feature', 'properties': {}, 'geometry': mapping(region)}))
        cropped = Path(directory) / 'crop.osm.pbf'
        osmium('extract', '--strategy=smart', '-S', 'types=restriction,connectivity',
               '-p', boundary, '-o', cropped, args.source)
        output = args.output / 'kyiv-zhytomyr.osm.pbf'
        osmium('tags-filter', cropped, '-o', output, *import_module('prepare-corridors').FILTERS)

    def sha(path):
        with path.open('rb') as stream:
            return file_digest(stream, 'sha256').hexdigest()

    manifest = {'coverage': 'ua-kyiv-zhytomyr-b4', 'source': snapshot, 'relations': RELATIONS,
                'buffer_m': 5000, 'projection': 'EPSG:32636',
                'osmium': subprocess.check_output([args.osmium, '--version'], text=True).splitlines()[0],
                'coverage_sha256': sha(boundary), 'profiles': ['auto','truck'],
                'inputs': [{'file': output.name, 'snapshot': snapshot['snapshot'], 'bytes': output.stat().st_size, 'sha256': sha(output)}]}
    (args.output / 'region.json').write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    main()
