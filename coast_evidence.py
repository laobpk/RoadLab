"""Screen local ADAS Recorder sessions for sustained deceleration, not pedal state.

Only reads the specified vehicle profile, GPS speed, bearing, horizontal
accuracy, sensor timestamps and inertial channels. The output is anonymous.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd


def interval_means(times, xyz, edges):
    # Do not bridge dropped packets. Refuse intervals with sparse coverage
    # even when the clocks and average sample frequency look reasonable.
    pos = np.searchsorted(times, edges)
    counts = np.diff(pos)
    sums = np.vstack([np.zeros(3), xyz.cumsum(0)])
    gaps = np.r_[0, (np.diff(times) > .14).cumsum()]
    valid = ((counts >= 25) & (pos[:-1] > 0) & (pos[1:] < len(times))
             & (gaps[pos[1:].clip(max=len(times)-1)] == gaps[(pos[:-1]-1).clip(min=0)]))
    return np.diff(sums[pos], axis=0) / counts.clip(min=1)[:, None], valid


def fit_axis(times, xyz, t, gps_a, good):
    # Estimate a *direction*, never scale IMU amplitude to match speed.
    # Use lower-speed intervals, distinct from the windows screened below.
    best = None
    for lag in np.arange(-.5, 1.51, .125):
        means, covered = interval_means(times, xyz, t-lag)
        fit = good & covered & (np.abs(gps_a) < 3)
        if fit.sum() < 60 or gps_a[fit].std() < .18:
            continue
        # Remove the measured forward component before estimating vertical.
        # Training segments can contain more acceleration than braking.
        direction = (gps_a[fit]-gps_a[fit].mean()) @ means[fit]
        norm = np.linalg.norm(direction)
        if norm < 1e-6:
            continue
        gravity = np.median(means[fit]-gps_a[fit,None]*(direction/norm), axis=0)
        length = np.linalg.norm(gravity)
        if not 8 < length < 11:
            continue
        up = gravity / length
        direction -= (direction @ up) * up
        norm = np.linalg.norm(direction)
        if norm < 1e-6:
            continue
        axis = direction / norm
        along = means @ axis
        score = np.corrcoef(along[fit], gps_a[fit])[0, 1]
        if np.isfinite(score) and (best is None or score > best[0]):
            best = score, lag, along, covered
    return best if best and best[0] >= .65 else None


def screen(t, v, heading, accuracy, accel, gyro, seconds=6):
    dt = np.diff(t)
    gps_a = np.diff(v) / np.where(dt > 0, dt, 1)
    turn = np.abs((np.diff(heading)+180) % 360-180)
    point = (np.isfinite(v+heading+accuracy) & (accuracy > 0) & (accuracy <= 10)
             & (v > 0) & (heading >= 0) & (heading <= 360))
    good = point[:-1] & point[1:] & (dt >= .75) & (dt <= 1.25) & (turn <= 3)
    training = good & (v[:-1] > 5) & (np.maximum(v[:-1], v[1:]) < 80/3.6)
    fit = fit_axis(*accel, t, gps_a, training)
    if not fit:
        return None, []
    corr, lag, along, coverage = fit
    rotation, stable = interval_means(*gyro, t-lag)
    high = good & coverage & stable & (np.minimum(v[:-1], v[1:]) >= 80/3.6)
    high &= (turn <= 2) & (np.linalg.norm(rotation, axis=1) < .055)
    check = high & (np.abs(gps_a) < 3)
    if check.sum() < 20 or gps_a[check].std() < .08:
        return None, []
    validation = np.corrcoef(along[check], gps_a[check])[0, 1]
    if not np.isfinite(validation) or validation < .60:
        return None, []
    candidates = []
    last = -1
    for i in np.flatnonzero(high):
        j = i + seconds
        if i < last or j >= len(t) or i < 2 or v[i] < 90/3.6 or not high[i:j].all():
            continue
        if not good[i-2:i].all() or abs(t[j]-t[i]-seconds) > .3:
            continue
        values, inertial = gps_a[i:j], along[i:j]
        # A sustained, near-linear speed decrease with a clear onset.
        # No upper/lower band centred on the simulator's prediction.
        if (values.max() >= 0 or values.std() > .22 or inertial.std() > .22
                or inertial.max() > .05 or abs(values.mean()-inertial.mean()) > .24
                or gps_a[i-2:i].mean() - values.mean() < .22):
            continue
        candidates.append(dict(kmh=float(v[i]*3.6), duration=float(t[j]-t[i]),
                               gps=float((v[i]-v[j])/(t[j]-t[i])), imu=-float(inertial.mean()),
                               drop=float((v[i]-v[j])*3.6)))
        # Never count the same continuous slowdown twice.
        last = j
        while last < len(high) and high[last] and gps_a[last] < 0:
            last += 1
    return dict(training=float(corr), check=float(validation), lag=float(lag)), candidates


def load_session(folder, seconds):
    gps = pd.read_csv(folder/'gps.csv', usecols=['location_elapsed_ns','speed_mps','bearing_deg','accuracy_m'])
    rows = len(gps)
    if not rows or gps.speed_mps.max() < 90/3.6:
        return rows, False, None, []
    data = pd.read_csv(folder/'imu.csv', usecols=['sensor_timestamp_ns','type','x','y','z'])
    sensors = []
    for kind in ('accel','gyro'):
        d = data[data.type == kind]
        if d.empty or not d.sensor_timestamp_ns.is_monotonic_increasing:
            return rows, True, None, []
        sensors.append((d.sensor_timestamp_ns.to_numpy()*1e-9, d[['x','y','z']].to_numpy()))
    fit, events = screen(gps.location_elapsed_ns.to_numpy()*1e-9,
                         gps.speed_mps.to_numpy(), gps.bearing_deg.to_numpy(),
                         gps.accuracy_m.to_numpy(), *sensors, seconds=seconds)
    return rows, True, fit, events


def scan(root, seconds=6):
    summary = dict(sessions=0, gpsSessions=0, points=0, high=0, fits=[], events=[])
    for folder in sorted(root.iterdir()):
        if not all((folder/f).is_file() for f in ('session.json','gps.csv','imu.csv')):
            continue
        meta = json.loads((folder/'session.json').read_text(encoding='utf-8-sig'))
        if (meta.get('vehicleProfile') or {}).get('vehicleId') != 'lynkco_03':
            continue
        rows, high, fit, events = load_session(folder, seconds)
        summary['sessions'] += 1
        summary['gpsSessions'] += int(rows > 0)
        summary['points'] += rows
        summary['high'] += int(high)
        if fit:
            summary['fits'].append(fit)
            for e in events:
                summary['events'].append(dict(run=len(summary['fits']), **e))
    return summary


if __name__ == '__main__':
    from recorder_paths import SESSIONS
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('root', type=Path, nargs='?', default=SESSIONS,
                     help='directory containing ADAS Recorder sessions (defaults to ROADLAB_SESSIONS)')
    cli.add_argument('--seconds', type=int, choices=range(4,11), default=6)
    args = cli.parse_args()
    if not args.root.is_dir():
        cli.error('缺少采集目录，请指定 root 或检查 ROADLAB_SESSIONS')
    data = scan(args.root, args.seconds)
    print({k:v if not isinstance(v,list) else len(v) for k,v in data.items()})
    events = pd.DataFrame(data['events'])
    if not events.empty:
        print(pd.DataFrame(data['fits']).round(3))
        print(events.groupby(pd.cut(events.kmh,[90,100,110,120,130,160],right=False),
                             observed=True).agg({'run':['nunique','count'],'gps':['median','mean'],
                                                 'imu':'median','drop':'median'}).round(3))
    build = Path(__file__).resolve().parent/'build'
    build.mkdir(exist_ok=True)
    (build/f'coast-{args.seconds}s.json').write_text(json.dumps(data,allow_nan=False),encoding='utf-8')
