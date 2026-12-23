"""Rebuild the offline Nordschleife data. See RaceTrack.md for licences and inputs."""
from pathlib import Path
import json

import numpy as np
from PIL import Image
from pyproj import Transformer
import requests
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d, map_coordinates

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / 'build/racegeo'
OUT = ROOT / 'web/race'
LENGTH = 20832
STRIDE = 4
DATE = '2026-12-23T11:20:00Z'
# OpenStreetMap node 344795876 (Start-Ziel T13), projected to the centreline.
LAT, LON = 50.3378295, 6.9507701
LOCAL = f'+proj=aeqd +datum=WGS84 +lat_0={LAT} +lon_0={LON}'
WGS_TO_LOCAL = Transformer.from_crs(4326, LOCAL, always_xy=True)
LOCAL_TO_UTM = Transformer.from_crs(LOCAL, 25832, always_xy=True)


def fetch(name, url, **params):
    target = CACHE / name
    if not target.exists():
        print('Downloading', name, flush=True)
        r = requests.get(url, params=params, timeout=45,
                         headers={'User-Agent': 'RoadLab-Racing/0.1 (track geometry builder)'})
        r.raise_for_status()
        if name.endswith('.json'):
            r.json()  # Don't cache HTML error pages.
        elif r.content[:2] not in (b'II', b'MM'):
            raise ValueError(f'Expected a GeoTIFF at {url}')
        target.write_bytes(r.content)
    return target


def roads():
    query = (f'[out:json][timeout:25][date:"{DATE}"];'
             'way["highway"="raceway"](50.33,6.90,50.40,7.02);out geom;')
    raw = fetch('over.json', 'https://overpass-api.de/api/interpreter', data=query)
    data = json.loads(raw.read_bytes())
    ways = {e['nodes'][0]: e for e in data['elements']
            if 'width' in e['tags'] and e['tags'].get('oneway') == 'yes'}
    # In this extract the one-way segments with mapped widths form the main
    # circuit. Follow connected endpoints rather than nearby pit/GP roads.
    node = start = 506284053
    xz, widths, names, bridges = [], [], [], []
    while True:
        w = ways.pop(node)
        tags = w['tags']
        name = tags.get('name')
        if name == 'Nürburgring Nordschleife':
            name = 'Döttinger Höhe'  # Short bridge at the start of the straight.
        if name and (not names or names[-1][1] != name):
            names.append((len(xz), name))
        if tags.get('bridge') == 'yes':
            bridges.append((len(xz), len(xz) + len(w['geometry']) - 1))
        for g in w['geometry'][:-1]:
            east, north = WGS_TO_LOCAL.transform(g['lon'], g['lat'])
            xz.append((east, -north))
            widths.append(float(tags['width']))
        node = w['nodes'][-1]
        if node == start:
            break
    if len(xz) != 1067 or len(bridges) != 5:
        raise ValueError('Unexpected circuit extract. Check the source snapshot and way selection.')
    return np.array(xz), np.array(widths), names, bridges


def chain(points):
    segments = np.roll(points, -1, axis=0) - points
    return np.r_[0, np.cumsum(np.linalg.norm(segments, axis=1))]


def smooth(values, sigma):
    return gaussian_filter1d(values, sigma, axis=0, mode='wrap')


def spline(distance, points):
    return CubicSpline(distance, np.vstack([points, points[0]]), bc_type='periodic')


def circuit():
    raw, widths, names, bridges = roads()
    d = chain(raw)
    u = np.linspace(0, d[-1], round(d[-1]), endpoint=False)
    centre = smooth(spline(d, raw)(u), 6)
    # Recompute arc length after smoothing, then use official lap metres on
    # both axes. Retain unscaled geographical coordinates to look up height.
    arc = chain(centre)
    scale = LENGTH / arc[-1]
    start = arc[np.argmin(np.linalg.norm(centre, axis=1))]
    stations = (np.interp(d, np.r_[u, d[-1]], arc) - start) * scale
    target = np.arange(LENGTH)
    path = spline(arc, centre)(target / scale + start)
    indices = np.searchsorted(stations, target, side='right') - 1
    widths = smooth(widths[indices % len(widths)], 14)
    sections = [(max(0, round(stations[i])), name) for i, name in names]
    # Bare-earth DGM1 gives the ground below a bridge. The two abutments
    # extend a few metres beyond the tagged endpoints.
    spans = [(round(stations[i]) - 14, round(stations[j]) + 14) for i, j in bridges]
    return path, scale, widths, sections, spans


def heights(path, spans):
    east, north = LOCAL_TO_UTM.transform(path[:, 0], -path[:, 1])
    values = np.zeros(len(path))
    for x, y in sorted(set(zip((east // 1000).astype(int), (north // 1000).astype(int)))):
        filename = f'dgm1_32_{x}_{y}_1_rp_2025.tif'
        tile = fetch(filename, f'https://geobasis-rlp.de/data/dgm1/current/tif/{filename}')
        mask = (east // 1000 == x) & (north // 1000 == y)
        # GeoTIFF 1 m pixels with tie point at the top-left corner.
        cols = east[mask] - x * 1000 - .5
        rows = (y + 1) * 1000 - north[mask] - .5
        with Image.open(tile) as img:
            values[mask] = map_coordinates(np.asarray(img), [rows, cols], order=1, mode='nearest')
    for a, b in spans:
        values[a:b+1] = np.linspace(values[a], values[b], b-a+1)
    result = smooth(values, 6)
    if np.max(np.abs(np.gradient(result))) > .21:
        raise ValueError('Check the elevation profile and bridge spans before publishing')
    return result


def write(name, lines):
    (OUT / name).write_text('\n'.join(lines) + '\n', encoding='utf-8', newline='\n')


def generate():
    CACHE.mkdir(parents=True, exist_ok=True)
    path, scale, widths, sections, spans = circuit()
    height = heights(path, spans)
    lines = [
        '// Generated by race_track.py. Data © OpenStreetMap contributors, ODbL 1.0.',
        '// https://www.openstreetmap.org/copyright • https://opendatacommons.org/licenses/odbl/1-0/',
        f'export const origin = {{lat:{LAT},lon:{LON},scale:{scale:.12f}}};',
        f'export const stride = {STRIDE};',
        'export const sections = [',
        *(f' [{s},{json.dumps(name, ensure_ascii=False)}],' for s, name in sections),
        '];',
        '// [east mm, south mm, full width cm] at uniform lap stations, excluding repeated end.',
        'export const line = [',
    ]
    for (x, z), w in zip(path[::STRIDE] * scale, widths[::STRIDE]):
        lines.append(f' [{round(x*1000)},{round(z*1000)},{round(w*100)}],')
    write('nordschleife.js', [*lines, '];'])
    lines = [
        '// DGM1 © GeoBasis-DE / LVermGeoRP 2026, dl-de/by-2-0, www.lvermgeo.rlp.de [Daten bearbeitet]',
        '// https://www.govdata.de/dl-de/by-2-0 • https://geoshop.rlp.de/opendata-dgm1.html',
        '// Generated by race_track.py. Height mm at the same lap stations as nordschleife.js.',
        'export const heights = [',
    ]
    mm = np.rint(height[::STRIDE]*1000).astype(int)
    for i in range(0, len(mm), 16):
        lines.append(' ' + ','.join(map(str, mm[i:i+16])) + ',')
    write('elevation.js', [*lines, '];'])
    print(f'{len(mm)} knots, {len(sections)} sections, {height.min():.1f}–{height.max():.1f} m')


if __name__ == '__main__':
    generate()
