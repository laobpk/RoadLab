"""Attach measured motion only after making each independent camera decision."""
from bisect import bisect_left
from collections import Counter

from shadow_policy import decide, LABELS


def response(gps, stamp):
    """Seven consecutive ~1 Hz fixes starting at or just after the image.

    Do not invent a speed at stamp. Keep the real measurement delay visible.
    Include up to four preceding fixes so a slowdown in progress stays visible.
    """
    i = bisect_left(gps, stamp, key=lambda row: row[0])
    after = gps[i:i+7]
    if not after or after[0][0] - stamp > 1.25:
        return None
    if len(after) != 7 or any(not .75 <= b[0]-a[0] <= 1.25 for a,b in zip(after, after[1:])):
        return None
    if abs(after[-1][0]-after[0][0]-6) > .35:
        return None
    j = i
    while j > max(0, i-4) and .75 <= gps[j][0]-gps[j-1][0] <= 1.25:
        j -= 1
    return dict(points=[[round(t-stamp, 4), v] for t,v in gps[j:i+7]], start=i-j,
                delta=round(after[-1][1]-after[0][1], 3))


def review(cases, gps):
    """Do not pass case membership, journey length, checks or GPS to decide()."""
    for case in cases:
        case['shadow'] = [decide(frame) for frame in case['steps']]
    for case in cases:
        case['measured'] = [response(gps, frame['time']) for frame in case['steps']]


def counts(cases):
    """Only one decision per group member. Selected and early groups overlap."""
    totals = Counter(case['shadow'][-1]['action'] for case in cases)
    return dict(actions={key: totals[key] for key in LABELS},
                measured=sum(case['measured'][-1] is not None for case in cases))
