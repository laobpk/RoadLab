"""Offline review of steady travel and visible passes in the ordinary Daily stream.

Positions refer to the 640 x 360 detector image. An exit is a hypothesis about
relative motion in the front view, never an assertion about the blind spot.
"""
from bisect import bisect_left, bisect_right
from dataclasses import dataclass
from math import sqrt

from merge_signal import regular_rows

MAX_FIX_GAP = 1.25
FAST = 80
SPAN = 60
STEP = 5


@dataclass(frozen=True)
class Box:
    t: float
    inner: float
    outer: float
    bottom: float
    height: float
    confidence: float

    @property
    def centre(self):
        return (self.inner + self.outer) / 2

    def point(self, side):
        x, r = (self.inner, self.outer) if side == 'R' else (640-self.outer, 640-self.inner)
        return [self.t, x, self.bottom-self.height, r, self.bottom]


def _side(boxes, t, side):
    for x, y, r, b, p in boxes:
        if side == 'L':
            x, r = 640-r, 640-x
        if x+r >= 616 and r-x >= 14 and b-y >= 13 and b >= 166 and p >= .40:
            yield Box(t, x, r, b, b-y, p)


def _previous(a, b):
    """Cost of an unclipped precursor. Mirror both sides to increasing x."""
    dt = b.t-a.t
    if not .09 < dt <= .81 or a.outer >= 630:
        return None
    growth = b.height/a.height
    lateral = (b.inner-a.inner)/b.height
    advance = (b.bottom-a.bottom)/b.height
    if (.84 <= growth <= 1+3*dt and -.2 <= lateral <= .36+1.9*dt
            and -.15 <= advance <= .16+.94*dt and b.centre >= a.centre-7):
        return abs(lateral-.42*dt) + abs(advance-.27*dt) + .48*abs(growth-1-.66*dt)
    return None


def _approach(frames, i, edge):
    # A clipped car may already be present. Never attach its next observation
    # to the approach of an unrelated in-frame car.
    if i and any(a.outer >= 630 and abs(a.inner-edge.inner) <= .5*edge.height
                 and abs(a.bottom-edge.bottom) <= .25*edge.height for a in frames[i-1][1]):
        return []
    trail = [edge]
    for j in range(i-1, max(i-13, -1), -1):
        prev = sorted(((cost, a) for a in frames[j][1]
                       if (cost := _previous(a, trail[-1])) is not None), key=lambda p:p[0])
        if not prev or (len(prev) > 1 and prev[1][0]-prev[0][0] < .13):
            break
        trail.append(prev[0][1])
        if edge.t-trail[-1].t >= 3:
            break
    first = trail[-1]
    # The same precursor may have a better continuation inside this frame.
    # In that case a different car near the border cannot inherit the track.
    if len(trail) >= 2:
        cost = _previous(trail[1],edge)
        if any(b != edge and (alt := _previous(trail[1],b)) is not None and alt <= cost+.13
               for b in frames[i][1]):
            return []
    if (len(trail) >= 4 and edge.t-first.t >= 1.32 and first.outer < 575
            and edge.centre-first.centre >= 68 and edge.inner-first.inner >= 30
            and edge.bottom-first.bottom >= 15 and edge.height >= 1.48*first.height
            and sum(a.centre>b.centre+3 for a,b in zip(trail, trail[1:])) >= 3):
        return trail[::-1]
    return []


def _exit(frames, i, edge):
    """Follow the *inner* edge after clipping. Require two observations of absence."""
    tail = []
    last = edge
    missing = 0
    for t, boxes in frames[i+1:i+12]:
        if t-edge.t > 4.85 or t-last.t > (1.35 if missing else .81):
            break
        nearby = [b for b in boxes if b.outer >= 603 and b.inner >= last.inner-max(55,.8*last.height)
                  and b.bottom >= last.bottom-40]
        if not nearby:
            missing += 1
            if missing == 2:
                # A box still well inside the frame followed by a detector dropout
                # alone is weak evidence. Require substantial progress to the edge.
                if last.inner >= 540 or (last.inner-edge.inner >= 50 and last.inner >= 470):
                    return tail
                break
            continue
        if missing or len(nearby) != 1:
            break
        b = nearby[0]
        if b.inner < last.inner-13 or b.outer < 625 or b.bottom < last.bottom-28:
            break
        tail.append(b)
        last = b
    return None


def exits(rows):
    hits = []
    for side in ('L','R'):
        frames = [(t, list(_side(boxes,t,side))) for t, boxes, *_ in rows]
        used = set()
        for i, (_, boxes) in enumerate(frames):
            for b in boxes:
                if (b.outer < 630 or b.bottom < 202 or b.height < 52 or b.confidence < .50
                        or b.outer-b.inner < 42 or b in used):
                    continue
                path = _approach(frames,i,b)
                if not path or any(a in used for a in path):
                    continue
                tail = _exit(frames,i,b)
                if tail is None or any(a in used for a in tail):
                    continue
                path.extend(tail)
                used.update(path)
                hits.append(dict(t=path[-1].t, side=side, trail=[a.point(side) for a in path]))
    return sorted(hits, key=lambda e:e['t'])


def runs(gps):
    out = []
    for t, speed in gps:
        if not out or not 0 < t-out[-1][-1][0] <= MAX_FIX_GAP:
            out.append([])
        out[-1].append([t,speed])
    return out


def fast_bands(groups):
    # Exact exposure only. No filling in slow traffic or intermittent GPS.
    bands = []
    for group in groups:
        start = None
        for (t, v), (u, w) in zip(group, group[1:]):
            if min(v,w) >= FAST:
                if start is None:
                    start = t
                    bands.append([start,u])
                bands[-1][1] = u
            else:
                start = None
    return bands


def _merge(events):
    ranges = []
    for a,b in sorted((e['start'],e['end']) for e in events):
        if ranges and a <= ranges[-1][1]:
            ranges[-1][1] = max(b,ranges[-1][1])
        else:
            ranges.append([a,b])
    return ranges


def overlap(a,b,ranges):
    return sum(max(0,min(b,y)-max(a,x)) for x,y in ranges)


def _at(group, times, t):
    i = bisect_right(times,t)
    if i == len(group) or times[i-1] == t:
        return group[i-1][1]
    a,v = group[i-1]
    b,w = group[i]
    return v+(w-v)*(t-a)/(b-a)


def motion(values, fraction=0, last=None):
    # Uniform one-second grid, optionally ending with a fractional interval.
    # Used for both a full minute and the corresponding stretch on another day.
    high = fall = drop = 0
    for i,v in enumerate(values):
        high = max(high,v)
        fall = max(fall,high-v)
        if i >= 3:
            drop = max(drop,values[i-3]-v)
    integral = sum((a+b)*.5 for a,b in zip(values,values[1:]))
    seconds = len(values)-1+fraction
    if fraction:
        integral += fraction*(values[-1]+last)*.5
        fall = max(fall,high-last)
        if len(values)>=4:
            drop = max(drop,values[-4]*(1-fraction)+values[-3]*fraction-last)
    mean = integral/seconds
    # Standard deviation describes the equal-time samples. The distance
    # integral above uses half-weight endpoints and any fractional tail.
    sample_mean = sum(values)/len(values)
    std = sqrt(sum((x-sample_mean)**2 for x in values)/len(values))
    return dict(mean=round(mean,1), sd=round(std,1), fall=round(fall,1),
                drop=round(drop,1), metres=round(mean*seconds/3.6),
                steady=std <= 6 and drop <= 6 and fall <= 16)


def covered(times,a,b,lo,hi):
    if hi-lo < .95*2*(b-a) or hi<=lo:
        return False
    return (times[lo]-a<=1.26 and b-times[hi-1]<=1.26
            and all(y-x<=1.26 for x,y in zip(times[lo:hi-1], times[lo+1:hi])))


def passage(trip, a, b):
    """Describe a matched traversal in its own clock, without rounding it to a minute."""
    times = trip['_times']
    if b-a < 3 or not covered(times,a,b,bisect_left(times,a),bisect_left(times,b)):
        return None
    for group in trip['groups']:
        if group[0][0] <= a and group[-1][0] >= b:
            times = [p[0] for p in group]
            values = [_at(group,times,a+i) for i in range(int(b-a)+1)]
            m = motion(values,(b-a)%1,_at(group,times,b))
            hits = [h['t'] for h in trip['hits']]
            first = bisect_left(hits,a)
            return dict(start=a, seconds=round(b-a,3), first=first, count=bisect_left(hits,b)-first,
                        old=overlap(a,b,trip['prior'])>0, **m)
    return None


def windows(groups, rows, hits, prior):
    times = [r[0] for r in rows]
    traffic = [0]
    for _, boxes, *_ in rows:
        traffic.append(traffic[-1]+sum(p >= .5 and b >= 175 and r-x >= 20
                                      for x,y,r,b,p in boxes))
    event_times = [h['t'] for h in hits]
    for group in groups:
        ts = [p[0] for p in group]
        n = int(ts[-1]-ts[0])
        if n < SPAN:
            continue
        values = [_at(group,ts,ts[0]+s) for s in range(n+1)]
        for i in range(0,n-SPAN+1,STEP):
            a = ts[0]+i
            b = a+SPAN
            lo, hi = bisect_left(times,a),bisect_left(times,b)
            if not covered(times,a,b,lo,hi):
                continue
            m = motion(values[i:i+SPAN+1])
            h0, h1 = bisect_left(event_times,a),bisect_left(event_times,b)
            count = h1-h0
            yield dict(start=a, count=count, first=h0, visible=round((traffic[hi]-traffic[lo])/(hi-lo),1),
                       old=overlap(a,b,prior) > 0, **m)


def picks(wins):
    """Select disjoint minutes. Previous Daily annotations don't affect selection."""
    pool = [i for i,w in enumerate(wins) if w['steady'] and w['mean']>=FAST and w['count']>=2]
    chosen = []
    for i in sorted(pool,key=lambda i:(-wins[i]['count'],wins[i]['fall'],wins[i]['sd'],wins[i]['start'])):
        if all(abs(wins[i]['start']-wins[j]['start']) >= SPAN for j in chosen):
            chosen.append(i)
    return chosen


def analyze(data):
    rows = list(regular_rows(data['rows']))
    hits = exits(rows)
    groups = runs([p for p in data['gps'] if 0 <= p[0] <= data['duration']])
    bands = fast_bands(groups)
    prior = _merge(data['events'])
    wins = list(windows(groups,rows,hits,prior))
    fast = sum(b-a for a,b in bands)
    unseen = fast-sum(overlap(a,b,prior) for a,b in bands)
    return dict(duration=data['duration'], groups=groups, bands=bands, prior=prior,
                _times=[r[0] for r in rows],
                hits=hits, wins=wins, picks=picks(wins), frames=len(rows),
                fast=round(fast,2), unseen=round(unseen,2))
