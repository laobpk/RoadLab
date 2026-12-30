"""Offline visual hypotheses for a single frozen interaction.predict result.

The thresholds are review heuristics for this 640 x 360 view. There is no
estimate of physical stopping distance, pedal position or commanded motion.
"""
from statistics import median

from interaction import cx, lane_range, line_at, trend, width

LABELS = {'hold': '保持观察', 'coast': '收油观察', 'brake': '制动候选', 'unknown': '证据不足'}


def _track(f, key):
    """Use only a continuous prefix ending on the actual current detection."""
    t = f['time']
    track = [(s, b) for s, *b in f[key+'Trail'] if t-1.3 <= s <= t]
    if not track or track[-1] != (t, f[key]):
        return []
    if any(not 0 < b[0]-a[0] <= .14 for a, b in zip(track, track[1:])):
        return []
    return track


def _blocks(track):
    # The median in each of three successive windows must support the trend.
    if not track:
        return []
    now = track[-1][0]
    blocks = [[box for t, box in track if start <= now-t < end]
              for start, end in ((.8, 1.2), (.4, .8), (0, .4))]
    return blocks if all(len(block) >= 3 for block in blocks) else []


def _steps(blocks, feature):
    first, middle, last = (median(map(feature, block)) for block in blocks)
    return middle-first, last-middle


def _centered(box, lines):
    span = lane_range(lines, box[3])
    if not span:
        return False
    l, r = span
    return abs(cx(box)-(l+r)*.5) <= .22*(r-l)


def decide(forecast):
    """Return one virtual response. No later checks, GPS, event type or other steps."""
    f = forecast
    lines = f['lines']
    target, lead = f['target'], f['lead']
    side, center = _track(f, 'target'), _track(f, 'lead')
    side_blocks, center_blocks = _blocks(side), _blocks(center)
    next_second = next(item for item in f['forecasts'] if item['seconds'] == 1)
    projected = next_second['gap']

    def gap_at(b):
        return (cx(b)-line_at(lines[1], b[3]))/width(b)

    def bottom(b):
        return b[3]

    def duration(tr):
        return round(tr[-1][0]-tr[0][0], 3) if tr else None

    gap = gap_rate = growth = drop = None
    if side and lane_range(lines, target[3]):
        gap = gap_at(target)
        if side_blocks and all(lane_range(lines, b[3]) for block in side_blocks for b in block):
            gap_rate = trend(side, gap_at)
    if center_blocks:
        # Normalized by the CURRENT box width. Growth and drop are image cues only.
        growth = 100*trend(center, width)/width(lead)
        drop = trend(center, bottom)

    def result(action, why, source=None):
        def rounded(x):
            return round(x, 3) if x is not None else None
        return dict(action=action, label=LABELS[action], reason=why, source=source,
                    gap=rounded(gap), projectedGap=projected, gapRate=rounded(gap_rate),
                    leadGrowth=rounded(growth), leadDrop=rounded(drop),
                    leadSeconds=duration(center), targetSeconds=duration(side))

    if not lines or not side or not center:
        return result('unknown', f['reason'] or '车辆关联中断或车道线不稳定')
    if not center_blocks or not side_blocks:
        return result('unknown', '连续观测不足，暂不判断两车趋势')

    # Never raise a brake candidate on lateral motion alone. The original lead
    # must be centrally tracked, getting wider and moving down in the image.
    w = width(lead)
    width_gain = min(_steps(center_blocks, width))/w
    dy = _steps(center_blocks, bottom)
    # For a coast alone, tolerate subpixel bottom jitter as long as the overall
    # downward shift is clear and the box is consistently widening.
    closing = growth >= 10 and drop >= 2 and width_gain >= .01 and min(dy) >= -.5 and sum(dy) >= 1.5
    if closing:
        strong = (growth >= 30 and drop >= 12 and width_gain >= .06 and min(dy) >= 2
                  and w >= 64 and bottom(lead) >= 205 and f['time']-center[0][0] >= 1
                  and all(_centered(b, lines) for block in center_blocks for b in block)
                  and lead[2] < target[0] and f['order'] != 'unknown')
        if strong:
            return result('brake', '本车道前车持续居中，车框快速放大且底边持续下移，列入制动复核', 'lead')
        why = '右车看起来更远，' if f['order'] == 'beyond' else ''
        return result('coast', why+'本车道前车框持续变宽，底边整体下移，先收油观察', 'lead')

    if f['order'] == 'unknown' or next_second['slot'] != f['order']:
        return result('unknown', f['reason'] or '两车当前与一秒外推的前后顺序尚不一致')
    if f['order'] == 'beyond':
        return result('hold', '右车若并入可能排在原前车前方，原前车未呈现持续逼近趋势')
    if gap_rate is None or projected is None:
        return result('unknown', '右车与车道线的相对位置或一秒外推不稳定')

    # A center offset of 0.5 box widths puts the box edge on the frozen line.
    # Require actual inward center motion as well, to reject pure scale changes.
    steps = _steps(side_blocks, gap_at)
    inward = (gap <= .75 and projected <= .65 and gap_rate < 0
              and max(steps) < 0 and sum(steps) <= -.04
              and sum(_steps(side_blocks, cx)) <= -.05*width(target))
    if inward:
        return result('coast', '右车持续向车道线靠近，若并入可能位于本车与原前车之间', 'side')
    return result('hold', '右车尚未持续向内贴近界线，原前车未呈现持续逼近趋势')
