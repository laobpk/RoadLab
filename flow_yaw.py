"""Retrospective yaw-rate check, independent of GPS, pixels and steering.

Android accelerometers at rest point up. A fixed mount and little net
acceleration over the eight-second window are assumptions. Projecting onto
that axis gives positive yaw to the left. The visual crossing sets only the
window centre. Its side is consulted after measuring the two lobes.
"""
from bisect import bisect_left
import csv
import math
from pathlib import Path

import numpy as np


def _read(folder, times):
    with (folder/'camera_timestamps.csv').open(encoding='utf-8-sig', newline='') as f:
        camera = next(csv.DictReader(f))
        zero = int(camera['sensor_timestamp_ns']) - 1000*int(camera['codec_pts_us'])
    # Single scan, parse vectors only in the union of requested intervals.
    windows = sorted(zero + round(t*1e9) for t in times)
    sensors = {'accel': [], 'gyro': []}
    with (folder/'imu.csv').open(encoding='utf-8-sig', newline='') as f:
        records = csv.reader(f)
        header = next(records)
        stamp, kind, x, y, z = map(header.index, ('sensor_timestamp_ns','type','x','y','z'))
        accuracy = header.index('accuracy') if 'accuracy' in header else None
        for r in records:
            if not r or r[kind] not in sensors:
                continue
            ns = int(r[stamp])
            j = bisect_left(windows, ns-4_000_000_000)
            if j == len(windows) or windows[j] > ns+4_000_000_000:
                continue
            if accuracy is not None and int(r[accuracy]) <= 0:
                continue
            sensors[r[kind]].append(((ns-zero)*1e-9, float(r[x]), float(r[y]), float(r[z])))
    for kind, entries in sensors.items():
        samples = np.asarray(entries, dtype=float)
        if not entries or np.any(np.diff(samples[:,0]) <= 0):
            raise ValueError('IMU sample clock missing or reversed')
        sensors[kind] = samples
    return sensors


def _bins(samples, t):
    edges = t + np.linspace(-4,4,33)
    ticks = samples[:,0]
    indices = np.searchsorted(ticks, edges)
    section = samples[indices[0]:indices[-1]]
    if (np.any(np.diff(indices)<5) or not np.isfinite(section).all()
            or np.max(np.diff(np.r_[t-4,section[:,0],t+4])) > .085):
        return None
    return np.stack([samples[a:b,1:].mean(axis=0) for a,b in zip(indices,indices[1:])])


def _check(sensors, t):
    accel = _bins(sensors['accel'],t)
    gyro = _bins(sensors['gyro'],t)
    if accel is None or gyro is None:
        return None
    gravity = accel.mean(axis=0)
    g = np.linalg.norm(gravity)
    if (not 8.5 <= g <= 11.2 or np.max(np.linalg.norm(accel-gravity,axis=1)) > 3.5
            or np.linalg.norm(accel[:4].mean(axis=0)-accel[-4:].mean(axis=0)) > 2
            or np.max(np.linalg.norm(gyro,axis=1)) > .25):
        return None
    raw = np.degrees(gyro @ (gravity/g))
    left, right = np.median(raw[:4]), np.median(raw[-4:])
    if abs(left-right) > 1 or max(abs(left),abs(right)) > 2:
        return None
    # Fixed background estimate. A fitted trend could create a false
    # counter-swing across a one-way bend. Also require raw sign reversal.
    rate = np.convolve(np.pad(raw,1,mode='edge'), [.25,.5,.25], mode='valid')
    residual = rate - (left+right)/2
    i = 5 + int(np.argmax(np.abs(residual[5:16])))
    sign = 1 if residual[i]>0 else -1
    j = 16 + int(np.argmax(-sign*residual[16:27]))
    swing = sign*residual
    if (swing[i] < .50 or -swing[j] < .40 or not 4 <= j-i <= 18
            or sign*rate[i] < .20 or -sign*rate[j] < .20
            or sign*(rate[i]-left) < .30 or sign*(right-rate[j]) < .30):
        return None
    # At least half a second of support in each direction. The first
    # timestamp is the centre of a retrospective bin, never steering onset.
    first = i
    while first > 0 and swing[first-1] >= .35:
        first -= 1
    if (first < 3 or max(swing[i-1],swing[i+1]) < .35
            or min(swing[j-1],swing[j+1]) > -.30):
        return None
    curve = [[round(t-4+(k+.5)*.25,6),round(float(v),3)] for k,v in enumerate(residual)]
    return dict(side='L' if sign>0 else 'R', first=curve[first][0],
                peak=abs(curve[i][1]), returnPeak=abs(curve[j][1]), curve=curve)


def evidence(folder, crossings):
    """One result per input, preserving order. None means insufficient evidence."""
    crossings = list(crossings)
    times = [c['t'] if c and c.get('side') in ('L','R') else None for c in crossings]
    valid = [t for t in times if isinstance(t,(int,float)) and math.isfinite(t) and t>=4]
    if not valid:
        return [None]*len(times)
    try:
        sensors = _read(Path(folder),valid)
    except (OSError, csv.Error, StopIteration, ValueError, KeyError, IndexError):
        return [None]*len(times)
    out = []
    for c,t in zip(crossings,times):
        result = _check(sensors,t) if t in valid else None
        if result:
            result['agree'] = result['side']==c['side']
        out.append(result)
    return out
