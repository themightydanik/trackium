#!/usr/bin/env python3
"""Verify the local B4 Valhalla release with public representative road endpoints."""
import argparse
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

POINTS = {
    'Kyiv': (50.4504, 30.5236), 'Zhytomyr': (50.2547, 28.6587),
    'Bila Tserkva E95 access': (49.8000, 30.1500), 'Bila Tserkva center': (49.7956, 30.1154), 'Brovary': (50.5108, 30.7904),
    'Berdychiv': (49.8993, 28.6023), 'Korostyshiv': (50.3151, 29.0567),
    'Brusyliv corridor east': (50.4072, 29.7140), 'Lviv': (49.8419, 24.0315),
}
PAIRS = [
    ('Kyiv', 'Zhytomyr'), ('Zhytomyr', 'Kyiv'), ('Kyiv', 'Bila Tserkva E95 access'),
    ('Kyiv', 'Brovary'), ('Zhytomyr', 'Berdychiv'),
    ('Korostyshiv', 'Brusyliv corridor east'),
]


def request(origin, start, finish, profile):
    body = {'locations': [dict(zip(('lat', 'lon'), POINTS[name])) for name in (start, finish)],
            'costing': profile, 'units': 'kilometers'}
    try:
        with urlopen(Request(origin + '/route', json.dumps(body).encode(),
                             {'Content-Type': 'application/json'}), timeout=40) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, json.load(error)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('origin')
    parser.add_argument('release', type=Path)
    args = parser.parse_args()
    rows = []
    graph_id = json.loads(args.release.read_text())['graph_id']
    with urlopen(args.origin + '/status', timeout=10) as response:
        status = json.load(response)
        if response.headers.get('X-Trackium-Graph-Id') != graph_id or            response.headers.get('X-Trackium-OSM-Snapshot') != '2026-11-24':
            raise ValueError('missing or unexpected graph attestation headers')
    if status.get('version') != '3.6.3':
        raise ValueError(f'unexpected engine version: {status.get("version")}')
    for start, finish in PAIRS:
        for profile in ('auto', 'truck'):
            code, body = request(args.origin, start, finish, profile)
            if code != 200:
                raise ValueError((start, finish, profile, code, body))
            trip = body['trip']
            geometry = trip['legs'][0]['shape']
            if len(geometry) < 30 or trip['summary']['length'] <= 0 or trip['summary']['time'] <= 0:
                raise ValueError((start, finish, profile, 'invalid geometry or summary'))
            rows.append({'from':start, 'to':finish, 'profile':profile,
                         'distance_km':trip['summary']['length'],
                         'duration_s':trip['summary']['time'], 'shape':geometry})
    outside, body = request(args.origin, 'Kyiv', 'Lviv', 'auto')
    if outside != 400 or body.get('error_code') not in (170, 171, 442, 443):
        raise ValueError(('unexpected outside-coverage result', outside, body.get('error_code')))
    center, center_body = request(args.origin, 'Kyiv', 'Bila Tserkva center', 'truck')
    print(json.dumps({'graph_id': graph_id,
                      'engine':status['version'], 'routes': rows,
                      'outside':{'http':outside,'error_code':body['error_code']},
                      'truck_center_check':{'http':center,'error_code':center_body.get('error_code')}},
                     ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
