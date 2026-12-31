"""Offline marking crossings in the ordinary 2 Hz Daily stream.

The Z Flip5 mount has an approximate image axis, no surveyed vehicle centre.
Time refers to crossing that axis at y=234 in the 640 x 360 detector view.
It is neither the start of steering nor a wheel-on-paint timestamp. A split
or a moving camera can look similar. This review uses future observations.
"""

from itertools import combinations

AXIS = 300  # Same mount assumption as interaction.corridor.
NEAR = 234


def _lines(lines):
    """Fit short dashes from [y, start, end, ...] mask runs, one vote per y."""
    points = [(y, (l+r)/2) for y, *edges in lines if 180 <= y <= 256
              for l, r in zip(edges[::2], edges[1::2])
              if 3 <= r-l <= 27 and abs((l+r)/2-AXIS) <= 215]
    choices = []
    for (y, x), (v, w) in combinations(points, 2):
        if abs(v-y) < 31:
            continue
        slope = (w-x)/(v-y)
        near = x+(NEAR-y)*slope
        if abs(slope) > 2.6 or abs(near-AXIS) > 160 or abs(x+(170-y)*slope-AXIS) > 48:
            continue
        errors = {}
        for h, u in points:
            e = abs(near+(h-NEAR)*slope-u)
            if e <= 5:
                errors[h] = min(e, errors.get(h, e))
        if len(errors) >= 4 and min(errors) <= 212 <= max(errors):
            choices.append((-len(errors), sum(errors.values()), near, slope))
    # Different point pairs often describe the very same dash.
    kept = []
    for _, _, near, slope in sorted(choices):
        if all(abs(near-x) > 22 for x, _ in kept):
            kept.append((near, slope))
    return kept


def _track(frames, i, x, slope):
    # A marking sweeping left in the image suggests a rightward ego movement.
    sign = 1 if x > AXIS else -1
    if not 64 <= abs(x-AXIS) <= 132 or sign*slope < .82:
        return None
    start = frames[i][0]
    trail = [[start, x, slope]]
    crossing = None
    for t, lines in frames[i+1:i+13]:
        prev, x, slope = trail[-1]
        dt = t-prev
        if not .25 < dt < .78 or t-start > 6.1:
            break
        # A smooth sweep changes both the near position and the slope.
        # Reject forks and jumps of the projected far end (y=170).
        matches = [(u, m) for u, m in lines
                   if -4 <= sign*(x-u) <= 102*dt and -.2 <= sign*(slope-m) <= 1.9*dt
                   and abs(x-u-(NEAR-170)*(slope-m)) <= 18]
        if len(matches) != 1:
            break
        u, m = matches[0]
        trail.append([t, u, m])
        if (x-AXIS)*sign >= 0 > (u-AXIS)*sign:
            if crossing is not None:
                break
            crossing = prev+dt*(AXIS-x)/(u-x)
        if (u-AXIS)*sign > -64 or m*sign > -.82:
            continue
        # Demand several intermediate positions and support on both sides.
        # Merely touching the axis, or changing the nearest visible marking,
        # is insufficient. Never extrapolate across a missing detection.
        offsets = [(v-AXIS)*sign for _, v, _ in trail]
        far = [v-(NEAR-170)*s for _, v, s in trail]
        if (crossing is not None and t-start >= 2.35 and len(trail) >= 6
                and min(map(abs, offsets)) <= 20 and sum(abs(d) <= 48 for d in offsets) >= 3
                and offsets[1] > 36 and offsets[-2] < -36 and max(far)-min(far) <= 38):
            return dict(start=start, t=round(crossing, 6), end=t, side='R' if sign > 0 else 'L',
                        trail=[[s, round(x, 2), round(m, 3)] for s, x, m in trail])
    return None


def crossings(rows):
    """Review regular_rows output. Empty result means no supported sweep."""
    frames = [(t, _lines(lines)) for t, _, lines in rows]
    hits = []
    for i, (_, lines) in enumerate(frames):
        for x, slope in lines:
            hit = _track(frames, i, x, slope)
            if hit:
                hits.append(hit)
    # Several starts can support one passage. Keep the shortest support
    # ending at the first confirmation and reject simultaneous conflicts.
    out = []
    for hit in sorted(hits, key=lambda h: (h['end'], -h['start'])):
        if not out or hit['start'] >= out[-1]['end']:
            out.append(hit)
    return out
