"""Conservative, local-only alignment of two drives, in video PTS seconds.

Use GPS fixes at acquisition time. Do not serialize the traces. Close parallel
roads or stacked roads cannot be distinguished reliably without a map.
"""
import csv
import math
from bisect import bisect_left, bisect_right
from dataclasses import dataclass
from pathlib import Path
from statistics import median

_METRES = math.pi * 6_371_000 / 180


@dataclass(frozen=True, repr=False)
class _Fix:
    t: float
    x: float  # longitude, scaled by cos(latitude) only when comparing two traces
    y: float
    speed: float
    bearing: float
    run: int


@dataclass(frozen=True, repr=False)
class _Trace:
    folder: Path
    fixes: list[_Fix]
    times: list[float]


def load(folder: Path) -> _Trace | None:
    """Read only the first video clock pair and the GPS stream. Invalid fixes split runs."""
    folder = Path(folder)
    fixes = []
    run = 0
    try:
        with (folder / "camera_timestamps.csv").open(encoding="utf-8-sig", newline="") as f:
            first = next(csv.DictReader(f))
            zero = int(first["sensor_timestamp_ns"]) - 1000 * int(first["codec_pts_us"])
        with (folder / "gps.csv").open(encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                try:
                    t = (int(row["location_elapsed_ns"]) - zero) / 1e9
                    lat, lon = float(row["lat"]), float(row["lon"])
                    speed, heading = float(row["speed_mps"]), float(row["bearing_deg"])
                    accuracy = float(row["accuracy_m"])
                except (KeyError, ValueError, TypeError, OverflowError):
                    run += 1
                    continue
                if not (t >= 0 and -90 < lat < 90 and -180 <= lon <= 180
                        and 0 <= speed < 97 and 0 <= heading <= 360 and 0 < accuracy <= 10):
                    run += 1
                    continue
                x, y = lon * _METRES, lat * _METRES
                if fixes:
                    prev = fixes[-1]
                    dt = t - prev.t
                    if dt <= 0:
                        run += 1
                        continue
                    step = math.hypot((x - prev.x) * math.cos(math.radians(lat)), y - prev.y)
                    if dt > 1.25 or abs(step - (speed + prev.speed) * dt / 2) > 12:
                        run += 1
                fixes.append(_Fix(t, x, y, speed, heading, run))
    except (OSError, StopIteration, UnicodeError, csv.Error, KeyError, ValueError, TypeError):
        return None
    return _Trace(folder, fixes, [p.t for p in fixes]) if len(fixes) >= 2 else None


def _angle(a, b):
    return (b - a + 180) % 360 - 180


def _lerp(a, b, f):
    return _Fix(a.t + (b.t - a.t) * f,
                a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f,
                a.speed + (b.speed - a.speed) * f,
                a.bearing + _angle(a.bearing, b.bearing) * f, a.run)


def _at(trace, t):
    i = bisect_left(trace.times, t)
    if i < len(trace.times) and trace.times[i] == t:
        return trace.fixes[i]
    if i == 0 or i == len(trace.times):
        return None
    a, b = trace.fixes[i - 1:i + 1]
    if a.run == b.run:
        return _lerp(a, b, (t - a.t) / (b.t - a.t))
    return None


def _crossings(trace, anchor, scale, min_crossing_speed):
    """Interpolate forward crossings of the line perpendicular to the anchor's heading."""
    theta = math.radians(anchor.bearing)
    ux, uy = math.sin(theta), math.cos(theta)
    hits = []
    for a, b in zip(trace.fixes, trace.fixes[1:]):
        if a.run != b.run or abs(b.y - anchor.y) > 150 or abs((b.x - anchor.x) * scale) > 150:
            continue
        da = (a.x - anchor.x) * scale * ux + (a.y - anchor.y) * uy
        db = (b.x - anchor.x) * scale * ux + (b.y - anchor.y) * uy
        if not (da <= 0 <= db and db > da):
            continue
        p = _lerp(a, b, -da / (db - da))
        # At crawling speeds also require measured forward progress, not just a GPS heading.
        if p.speed < 8 and db - da < b.t - a.t:
            continue
        if (p.speed >= min_crossing_speed and abs(_angle(anchor.bearing, p.bearing)) <= 20
                and math.hypot((p.x - anchor.x) * scale, p.y - anchor.y) <= 10
                and (not hits or p.t != hits[-1].t)):
            hits.append(p)
    return hits


def _path(trace, a, b, scale):
    """Attach cumulative distance to every fix between interpolated endpoints."""
    middle = trace.fixes[bisect_right(trace.times, a.t):bisect_left(trace.times, b.t)]
    pts = [a, *middle, b]
    distances = [0.]
    for p, q in zip(pts, pts[1:]):
        distances.append(distances[-1] + math.hypot((p.x - q.x) * scale, p.y - q.y))
    return pts, distances


def _sample(path, n):
    pts, distances = path
    yield pts[0]
    for i in range(1, n):
        target = distances[-1] * i / n
        j = bisect_left(distances, target)
        f = (target - distances[j - 1]) / (distances[j] - distances[j - 1])
        yield _lerp(pts[j - 1], pts[j], f)
    yield pts[-1]


def _aligned(source, target, scale, n):
    # Sample by travel distance, not elapsed time. A different pace is the signal.
    if abs(target[1][-1] / source[1][-1] - 1) > 0.025:
        return False
    errors = []
    for a, b in zip(_sample(source, n), _sample(target, n)):
        if min(a.speed, b.speed) >= 5 and abs(_angle(a.bearing, b.bearing)) > 20:
            return False
        error = math.hypot((a.x - b.x) * scale, a.y - b.y)
        if error > 14:
            return False
        errors.append(error)
    # Allow brief drift and lane changes but reject persistent parallel offsets.
    return median(errors) <= 5 and sum(d > 9 for d in errors) <= 0.1 * len(errors)


def _profile(source, target):
    """[source metres, source elapsed seconds, target elapsed seconds] at equal progress."""
    metres = source[1][-1]
    n = math.ceil(metres / 75)
    start, other_start = source[0][0].t, target[0][0].t
    return [[round(metres * i / n), round(a.t - start, 2), round(b.t - other_start, 2)]
            for i, (a, b) in enumerate(zip(_sample(source, n), _sample(target, n)))]


def source_path(origin, start, end, *, min_crossing_speed=8):
    """Validate a reference segment even when no comparison trip is available."""
    if (not origin
            or not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end)):
        return None
    a, b = _at(origin, start), _at(origin, end)
    if not a or not b or a.run != b.run or min(a.speed, b.speed) < min_crossing_speed:
        return None
    scale = math.cos(math.radians(a.y / _METRES))
    source = _path(origin, a, b, scale)
    return (scale, source) if source[1][-1] >= 500 else None


def match(origin: _Trace | None, start: float, end: float, other: _Trace | None,
          *, min_crossing_speed=8) -> dict | None:
    """Return a unique traversal or None. Only the two crossing speeds are gated (m/s)."""
    if not origin or not other or origin.folder == other.folder:
        return None
    reference = source_path(origin, start, end, min_crossing_speed=min_crossing_speed)
    if not reference:
        return None
    scale, source = reference
    metres = source[1][-1]
    n = math.ceil(metres / 20)
    starts = _crossings(other, source[0][0], scale, min_crossing_speed)
    ends = _crossings(other, source[0][-1], scale, min_crossing_speed)
    result = None
    for left in starts:
        for right in ends:
            if left.run != right.run or right.t <= left.t:
                continue
            target = _path(other, left, right, scale)
            if not _aligned(source, target, scale, n):
                continue
            if result is not None:
                return None  # More than one plausible traversal. Never cherry-pick.
            result = dict(start=round(left.t, 3), end=round(right.t, 3),
                          seconds=round(right.t - left.t, 2), metres=round(metres), samples=n + 1,
                          profile=_profile(source, target))
    return result
